"use strict";

require("dotenv").config();

const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const openid = require("openid");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = String(process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const ADMIN_STEAM_ID = String(process.env.ADMIN_STEAM_ID || "").trim();
const STEAM_API_KEY = String(process.env.STEAM_API_KEY || "").trim();
const CLOUD_AGENT_TOKEN = String(process.env.CLOUD_AGENT_TOKEN || "").trim();
const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "access.json");
const PRESENCE_FILE = path.join(DATA_DIR, "presence.json");
const SESSIONS_FILE = path.join(DATA_DIR, "game-sessions.json");
const NEWS_FILE = path.join(DATA_DIR, "news.json");
const LOGS_FILE = path.join(DATA_DIR, "admin-logs.json");
const UNTURNED_APP_ID = 304930;
const steamProfileCache = new Map();

fs.mkdirSync(DATA_DIR, { recursive: true });

if (IS_PRODUCTION && SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET doit contenir au moins 32 caractères en production.");
}
if (ADMIN_STEAM_ID && !/^\d{17}$/.test(ADMIN_STEAM_ID)) throw new Error("ADMIN_STEAM_ID invalide.");
if (IS_PRODUCTION && !BASE_URL.startsWith("https://")) {
  throw new Error("BASE_URL doit utiliser HTTPS en production.");
}

// Le site peut être placé derrière le proxy HTTPS de l'hébergeur.
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "20kb" }));
app.use(session({
  name: "arkadium.sid",
  secret: SESSION_SECRET || "development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: "lax",
    maxAge: 1000 * 60 * 60 * 12
  }
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false
});
const gameCheckLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false
});

const relyingParty = new openid.RelyingParty(
  BASE_URL + "/auth/steam/callback",
  BASE_URL + "/",
  true,
  false,
  []
);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Lecture impossible (" + path.basename(file) + "):", error);
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempFile = file + ".tmp";
  fs.writeFileSync(tempFile, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tempFile, file);
}

function readUsers() {
  const data = readJson(USERS_FILE, { users: [] });
  return Array.isArray(data.users) ? data.users : [];
}
function writeUsers(users) {
  writeJson(USERS_FILE, { users: users });
}
function readPresence() {
  const data = readJson(PRESENCE_FILE, { players: {} });
  return data.players && typeof data.players === "object" ? data.players : {};
}
function writePresence(players) {
  writeJson(PRESENCE_FILE, { players: players });
}
function readGameSessions() {
  const data = readJson(SESSIONS_FILE, { sessions: {} });
  return data.sessions && typeof data.sessions === "object" ? data.sessions : {};
}
function writeGameSessions(sessions) {
  writeJson(SESSIONS_FILE, { sessions: sessions });
}
function readNews() {
  const data = readJson(NEWS_FILE, { items: [] });
  return Array.isArray(data.items) ? data.items : [];
}
function writeNews(items) {
  writeJson(NEWS_FILE, { items: items.slice(0, 100) });
}
function readLogs() {
  const data = readJson(LOGS_FILE, { entries: [] });
  return Array.isArray(data.entries) ? data.entries : [];
}

function addLog(action, actorSteamId, targetSteamId, details) {
  const entries = readLogs();
  entries.unshift({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    action: String(action).slice(0, 80),
    actorSteamId: actorSteamId || null,
    targetSteamId: targetSteamId || null,
    details: String(details || "").slice(0, 300)
  });
  writeJson(LOGS_FILE, { entries: entries.slice(0, 300) });
}

function addNews(title, body, authorSteamId) {
  const items = readNews();
  const item = {
    id: crypto.randomUUID(),
    title: title,
    body: body,
    authorSteamId: authorSteamId,
    at: new Date().toISOString()
  };
  items.unshift(item);
  writeNews(items);
  addLog("actualite_publiee", authorSteamId, null, title);
  return item;
}

function initializeUsers() {
  const users = readUsers();
  if (users.length === 0) {
    const ids = String(process.env.STEAM_ALLOWLIST || "").split(",")
      .map(value => value.trim()).filter(value => /^\d{17}$/.test(value));
    if (ADMIN_STEAM_ID) ids.push(ADMIN_STEAM_ID);
    writeUsers([...new Set(ids)].map(steamId => ({
      steamId: steamId, status: "active", addedAt: new Date().toISOString()
    })));
  } else if (ADMIN_STEAM_ID && !users.some(user => user.steamId === ADMIN_STEAM_ID)) {
    users.push({ steamId: ADMIN_STEAM_ID, status: "active", addedAt: new Date().toISOString() });
    writeUsers(users);
  }
}
initializeUsers();

function isAuthorized(steamId) {
  const user = readUsers().find(item => item.steamId === steamId);
  return Boolean(user && user.status === "active");
}

function requireUser(req, res, next) {
  const steamId = req.session && req.session.steamId;
  if (!steamId || !isAuthorized(steamId)) {
    return res.status(401).json({ error: "Connecte-toi avec un compte Steam autorisé." });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!ADMIN_STEAM_ID || !req.session || req.session.steamId !== ADMIN_STEAM_ID || !isAuthorized(ADMIN_STEAM_ID)) {
    return res.status(403).json({ error: "Accès administrateur refusé." });
  }
  next();
}

function tokenMatches(supplied, expected) {
  if (!supplied || !expected) return false;
  const left = Buffer.from(String(supplied));
  const right = Buffer.from(String(expected));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

async function getSteamProfiles(steamIds) {
  const ids = [...new Set(steamIds.filter(id => /^\d{17}$/.test(id)))];
  if (!STEAM_API_KEY || ids.length === 0) return {};
  const missing = ids.filter(id => {
    const cached = steamProfileCache.get(id);
    return !cached || cached.expiresAt < Date.now();
  });
  if (missing.length) {
    try {
      const params = new URLSearchParams({
        key: STEAM_API_KEY,
        steamids: missing.slice(0, 100).join(",")
      });
      const response = await fetch("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?" + params, {
        signal: AbortSignal.timeout(7000)
      });
      if (!response.ok) throw new Error("Steam profile API HTTP " + response.status);
      const data = await response.json();
      const players = data && data.response && Array.isArray(data.response.players) ? data.response.players : [];
      for (const player of players) {
        steamProfileCache.set(player.steamid, {
          expiresAt: Date.now() + 15 * 60 * 1000,
          profile: {
            name: String(player.personaname || ""),
            avatar: String(player.avatarmedium || ""),
            profileUrl: String(player.profileurl || ("https://steamcommunity.com/profiles/" + player.steamid + "/"))
          }
        });
      }
      for (const id of missing) {
        if (!steamProfileCache.has(id)) steamProfileCache.set(id, { expiresAt: Date.now() + 5 * 60 * 1000, profile: null });
      }
    } catch (error) {
      console.error("Steam profile lookup failed:", error.message);
    }
  }
  const output = {};
  for (const id of ids) {
    const cached = steamProfileCache.get(id);
    output[id] = cached && cached.profile ? cached.profile : null;
  }
  return output;
}

async function buildAdminUsers() {
  const users = readUsers();
  const presence = readPresence();
  const sessions = readGameSessions();
  const profiles = await getSteamProfiles(users.map(user => user.steamId));
  const now = Date.now();

  return users.map(user => {
    const seen = presence[user.steamId];
    const gameSession = sessions[user.steamId];
    const gameFresh = Boolean(gameSession && gameSession.status === "in_game" &&
      now - Date.parse(gameSession.lastSeen || gameSession.startedAt) < 90000);
    const siteFresh = Boolean(seen && now - Date.parse(seen.lastSeen) < 70000);
    let onlineStatus = "offline";
    if (user.status !== "active") onlineStatus = "suspended";
    else if (gameFresh) onlineStatus = "in_game";
    else if (siteFresh) onlineStatus = "on_site";
    return {
      steamId: user.steamId,
      status: user.status,
      addedAt: user.addedAt || null,
      profile: profiles[user.steamId],
      onlineStatus: onlineStatus,
      lastSeen: seen ? seen.lastSeen : null,
      presence: siteFresh ? seen : null,
      gameSession: gameFresh ? {
        sessionId: gameSession.sessionId,
        startedAt: gameSession.startedAt,
        joinUrl: gameSession.joinUrl || null
      } : null
    };
  });
}

app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "Arkadium Cloud Gaming", stage: "portal" });
});

app.get("/api/status", (_req, res) => {
  res.json({
    service: "Arkadium Cloud Gaming",
    gameStreaming: false,
    steamProfileLookup: Boolean(STEAM_API_KEY),
    steamGameCheck: Boolean(STEAM_API_KEY),
    maxPlayers: 5,
    stage: "website-and-steam-access"
  });
});

app.get("/api/me", async (req, res) => {
  if (!req.session.steamId) {
    return res.json({
      authenticated: false,
      authorized: false,
      steamApiConfigured: Boolean(STEAM_API_KEY)
    });
  }
  const steamId = req.session.steamId;
  const profiles = await getSteamProfiles([steamId]);
  res.json({
    authenticated: true,
    authorized: isAuthorized(steamId),
    isAdmin: Boolean(ADMIN_STEAM_ID && steamId === ADMIN_STEAM_ID),
    steamId: steamId,
    profile: profiles[steamId] || null,
    steamApiConfigured: Boolean(STEAM_API_KEY)
  });
});

app.post("/api/presence/heartbeat", requireUser, (req, res) => {
  const steamId = req.session.steamId;
  const page = ["site", "play"].includes(String(req.body && req.body.page)) ? String(req.body.page) : "site";
  const players = readPresence();
  players[steamId] = {
    lastSeen: new Date().toISOString(),
    page: page,
    visible: Boolean(req.body && req.body.visible)
  };
  writePresence(players);
  res.json({ ok: true });
});

app.get("/api/my-session", requireUser, (req, res) => {
  const sessionInfo = readGameSessions()[req.session.steamId];
  if (!sessionInfo || sessionInfo.status !== "in_game" ||
      Date.now() - Date.parse(sessionInfo.lastSeen || sessionInfo.startedAt) >= 90000) {
    return res.json({ active: false });
  }
  res.json({
    active: true,
    startedAt: sessionInfo.startedAt,
    joinUrl: sessionInfo.joinUrl || null
  });
});

app.get("/api/steam/game-check", requireUser, gameCheckLimiter, async (req, res) => {
  if (!STEAM_API_KEY) {
    return res.json({
      status: "not_configured",
      message: "La vérification automatique d'Unturned est facultative et n'est pas configurée. Tu peux utiliser Arkadium normalement sans cette fonction."
    });
  }

  try {
    const params = new URLSearchParams({
      key: STEAM_API_KEY,
      steamid: req.session.steamId,
      include_appinfo: "false",
      include_played_free_games: "true"
    });
    const response = await fetch("https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?" + params, {
      signal: AbortSignal.timeout(9000)
    });
    if (!response.ok) throw new Error("Steam API HTTP " + response.status);
    const data = await response.json();
    const result = data && data.response;
    if (!result || !Array.isArray(result.games)) {
      return res.json({
        status: "unknown",
        message: "Steam ne communique pas la liste des jeux de ce compte. Mets les détails de jeux du profil Steam en public, puis réessaie."
      });
    }
    const found = result.games.some(game => Number(game.appid) === UNTURNED_APP_ID);
    addLog("verification_jeu", req.session.steamId, null, found ? "Unturned détecté" : "Unturned non détecté dans les jeux visibles");
    if (found) {
      return res.json({
        status: "found",
        message: "Unturned a été détecté dans les jeux visibles de ton compte Steam."
      });
    }
    return res.json({
      status: "not_found",
      message: "Unturned n'a pas été détecté dans les jeux visibles. Steam ne liste ici que les jeux gratuits déjà lancés ; vérifie aussi la confidentialité de tes détails de jeux."
    });
  } catch (error) {
    console.error("Steam game check failed:", error.message);
    return res.status(502).json({
      status: "unavailable",
      message: "Steam ne répond pas pour le moment. Réessaie un peu plus tard."
    });
  }
});

app.get("/api/news", (_req, res) => {
  res.json({ items: readNews().slice(0, 20) });
});

app.get("/api/admin/users", requireAdmin, async (_req, res) => {
  res.json({ users: await buildAdminUsers() });
});

app.get("/api/admin/logs", requireAdmin, (_req, res) => {
  res.json({ entries: readLogs().slice(0, 100) });
});

app.post("/api/admin/news", requireAdmin, (req, res) => {
  const title = String(req.body && req.body.title || "").trim();
  const body = String(req.body && req.body.body || "").trim();
  if (!title || title.length > 100 || !body || body.length > 800) {
    return res.status(400).json({ error: "Titre obligatoire (100 caractères max) et message obligatoire (800 caractères max)." });
  }
  const item = addNews(title, body, req.session.steamId);
  res.status(201).json({ ok: true, item: item });
});

app.delete("/api/admin/news/:id", requireAdmin, (req, res) => {
  const items = readNews();
  const filtered = items.filter(item => item.id !== req.params.id);
  if (filtered.length === items.length) return res.status(404).json({ error: "Actualité introuvable." });
  writeNews(filtered);
  addLog("actualite_supprimee", req.session.steamId, null, req.params.id);
  res.json({ ok: true });
});

app.post("/api/admin/command", requireAdmin, (req, res) => {
  const commandLine = String(req.body && req.body.command || "").trim();
  if (!commandLine || commandLine.length > 500) {
    return res.status(400).json({ error: "Commande vide ou trop longue." });
  }
  const firstSpace = commandLine.indexOf(" ");
  const command = (firstSpace < 0 ? commandLine : commandLine.slice(0, firstSpace)).toLowerCase();
  const argument = firstSpace < 0 ? "" : commandLine.slice(firstSpace + 1).trim();
  const actor = req.session.steamId;

  if (command === "/help") {
    return res.json({ ok: true, message: "Commandes : /help, /status, /announce <message>, /suspend <SteamID64>, /activate <SteamID64>, /remove <SteamID64>." });
  }
  if (command === "/status") {
    const users = readUsers();
    const online = Object.values(readPresence()).filter(item => Date.now() - Date.parse(item.lastSeen) < 70000).length;
    const inGame = Object.values(readGameSessions()).filter(item => item.status === "in_game" && Date.now() - Date.parse(item.lastSeen || item.startedAt) < 90000).length;
    return res.json({ ok: true, message: "Comptes : " + users.length + " • Sur le site : " + online + " • En jeu : " + inGame });
  }
  if (command === "/announce") {
    if (!argument) return res.status(400).json({ error: "Utilisation : /announce <message>" });
    addNews("Annonce Arkadium", argument, actor);
    return res.json({ ok: true, message: "Annonce publiée dans le fil d'actualités." });
  }

  if (!["/suspend", "/activate", "/remove"].includes(command)) {
    return res.status(400).json({ error: "Commande inconnue. Utilise /help." });
  }
  if (!/^\d{17}$/.test(argument)) return res.status(400).json({ error: "Utilisation : " + command + " <SteamID64>" });
  if (argument === ADMIN_STEAM_ID) return res.status(400).json({ error: "Cette action est interdite sur l'administrateur principal." });

  const users = readUsers();
  const index = users.findIndex(user => user.steamId === argument);
  if (index < 0) return res.status(404).json({ error: "Compte introuvable." });

  if (command === "/remove") {
    users.splice(index, 1);
    writeUsers(users);
    const presence = readPresence();
    delete presence[argument];
    writePresence(presence);
    addLog("compte_retire", actor, argument, "Commande administrateur");
    return res.json({ ok: true, message: "Compte " + argument + " retiré." });
  }

  users[index].status = command === "/suspend" ? "suspended" : "active";
  writeUsers(users);
  if (command === "/suspend") {
    const presence = readPresence();
    delete presence[argument];
    writePresence(presence);
  }
  addLog(command === "/suspend" ? "compte_suspendu" : "compte_reactive", actor, argument, "Commande administrateur");
  return res.json({ ok: true, message: "Compte " + argument + (command === "/suspend" ? " suspendu." : " réactivé.") });
});

app.post("/api/admin/users", requireAdmin, (req, res) => {
  const steamId = String(req.body && req.body.steamId || "").trim();
  if (!/^\d{17}$/.test(steamId)) return res.status(400).json({ error: "SteamID64 invalide : 17 chiffres requis." });
  const users = readUsers();
  if (users.some(user => user.steamId === steamId)) return res.status(409).json({ error: "Ce compte existe déjà." });
  users.push({ steamId: steamId, status: "active", addedAt: new Date().toISOString() });
  writeUsers(users);
  addLog("compte_ajoute", req.session.steamId, steamId, "Ajout à la liste blanche");
  res.status(201).json({ ok: true });
});

app.patch("/api/admin/users/:steamId", requireAdmin, (req, res) => {
  const steamId = String(req.params.steamId || "");
  const status = String(req.body && req.body.status || "");
  if (!/^\d{17}$/.test(steamId) || !["active", "suspended"].includes(status)) return res.status(400).json({ error: "Demande invalide." });
  if (steamId === ADMIN_STEAM_ID) return res.status(400).json({ error: "Impossible de suspendre l'administrateur principal." });
  const users = readUsers();
  const user = users.find(item => item.steamId === steamId);
  if (!user) return res.status(404).json({ error: "Compte introuvable." });
  user.status = status;
  writeUsers(users);
  if (status === "suspended") {
    const presence = readPresence();
    delete presence[steamId];
    writePresence(presence);
  }
  addLog(status === "active" ? "compte_reactive" : "compte_suspendu", req.session.steamId, steamId, "Modification du statut");
  res.json({ ok: true });
});

app.delete("/api/admin/users/:steamId", requireAdmin, (req, res) => {
  const steamId = String(req.params.steamId || "");
  if (!/^\d{17}$/.test(steamId) || steamId === ADMIN_STEAM_ID) return res.status(400).json({ error: "Suppression impossible." });
  const users = readUsers();
  const filtered = users.filter(user => user.steamId !== steamId);
  if (filtered.length === users.length) return res.status(404).json({ error: "Compte introuvable." });
  writeUsers(filtered);
  const presence = readPresence();
  delete presence[steamId];
  writePresence(presence);
  addLog("compte_retire", req.session.steamId, steamId, "Retrait de la liste blanche");
  res.json({ ok: true });
});

// API réservée au futur agent cloud gaming. Il signale les démarrages,
// arrêts et battements de cœur réels des sessions de jeu.
app.post("/api/internal/game-session", (req, res) => {
  const authorization = String(req.headers.authorization || "");
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!tokenMatches(supplied, CLOUD_AGENT_TOKEN)) return res.status(401).json({ error: "Agent non autorisé." });

  const event = String(req.body && req.body.event || "");
  const steamId = String(req.body && req.body.steamId || "");
  const sessionId = String(req.body && req.body.sessionId || "");
  if (!/^\d{17}$/.test(steamId) || !["started", "heartbeat", "stopped"].includes(event)) {
    return res.status(400).json({ error: "Événement ou SteamID64 invalide." });
  }
  if (!isAuthorized(steamId)) return res.status(403).json({ error: "Ce joueur n'est pas autorisé." });

  const sessions = readGameSessions();
  if (event === "stopped") {
    if (sessions[steamId] && (!sessionId || sessions[steamId].sessionId === sessionId)) {
      delete sessions[steamId];
      writeGameSessions(sessions);
      addLog("session_jeu_arretee", null, steamId, "Session " + (sessionId || "inconnue"));
    }
    return res.json({ ok: true });
  }

  if (!sessionId || sessionId.length > 120) return res.status(400).json({ error: "sessionId obligatoire (120 caractères max)." });
  if (event === "started") {
    const joinUrl = String(req.body && req.body.joinUrl || "");
    if (joinUrl) {
      let parsed;
      try { parsed = new URL(joinUrl); } catch (_error) { return res.status(400).json({ error: "joinUrl invalide." }); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
        return res.status(400).json({ error: "joinUrl doit être une URL HTTPS valide." });
      }
    }
    sessions[steamId] = {
      sessionId: sessionId,
      status: "in_game",
      startedAt: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
      joinUrl: joinUrl || null
    };
    writeGameSessions(sessions);
    addLog("session_jeu_demarree", null, steamId, "Session " + sessionId + " démarrée");
  } else {
    const current = sessions[steamId];
    if (!current || current.sessionId !== sessionId) return res.status(404).json({ error: "Session introuvable." });
    current.lastSeen = new Date().toISOString();
    writeGameSessions(sessions);
  }
  res.json({ ok: true });
});

app.get("/auth/steam", authLimiter, (_req, res) => {
  relyingParty.authenticate(
    "https://steamcommunity.com/openid",
    false,
    (error, authUrl) => {
      if (error || !authUrl) {
        console.error("Steam OpenID error:", error || "URL manquante");
        return res.status(502).send("Impossible de contacter Steam. Réessaie plus tard.");
      }
      res.redirect(authUrl);
    }
  );
});

app.get("/auth/steam/callback", authLimiter, (req, res) => {
  relyingParty.verifyAssertion(req, (error, result) => {
    if (error || !result || !result.authenticated || !result.claimedIdentifier) {
      return res.status(401).send("La connexion Steam n'a pas pu être vérifiée.");
    }

    const match = String(result.claimedIdentifier).match(
      /^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})\/?$/
    );
    if (!match) return res.status(401).send("Identifiant Steam invalide.");

    const steamId = match[1];
    if (!isAuthorized(steamId)) {
      return res.status(403).send("Ce compte Steam ne figure pas dans la liste des comptes autorisés.");
    }

    req.session.regenerate(sessionError => {
      if (sessionError) {
        console.error("Session error:", sessionError);
        return res.status(500).send("Impossible de créer la session.");
      }
      req.session.steamId = steamId;
      addLog("connexion_steam", steamId, steamId, "Connexion réussie");
      res.redirect("/");
    });
  });
});

app.post("/auth/logout", (req, res) => {
  const steamId = req.session && req.session.steamId;
  if (steamId) {
    const presence = readPresence();
    delete presence[steamId];
    writePresence(presence);
    addLog("deconnexion_steam", steamId, steamId, "Déconnexion");
  }
  req.session.destroy(error => {
    if (error) return res.status(500).json({ error: "Déconnexion impossible." });
    res.clearCookie("arkadium.sid", {
      httpOnly: true,
      secure: IS_PRODUCTION,
      sameSite: "lax"
    });
    res.json({ ok: true });
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("Arkadium Cloud Gaming écoute sur le port " + PORT);
  console.log("Adresse configurée : " + BASE_URL);
});
