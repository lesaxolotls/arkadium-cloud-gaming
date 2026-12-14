"use strict";

require("dotenv").config();

const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const openid = require("openid");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = String(process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const ADMIN_STEAM_ID = String(process.env.ADMIN_STEAM_ID || "").trim();
const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "access.json");

if (IS_PRODUCTION && SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET doit contenir au moins 32 caractères en production.");
}
if (ADMIN_STEAM_ID && !/^\d{17}$/.test(ADMIN_STEAM_ID)) throw new Error("ADMIN_STEAM_ID invalide.");
if (IS_PRODUCTION && !BASE_URL.startsWith("https://")) {
  throw new Error("BASE_URL doit utiliser HTTPS en production.");
}

// Codespaces et les hébergeurs passent par un proxy HTTPS.
// On fait confiance au premier proxy pour lire correctement X-Forwarded-For.
app.set("trust proxy", 1);

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "10kb" }));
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

const relyingParty = new openid.RelyingParty(
  BASE_URL + "/auth/steam/callback",
  BASE_URL + "/",
  true,
  false,
  []
);

function readUsers() {
  try {
    const data = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
    return Array.isArray(data.users) ? data.users : [];
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Lecture access.json impossible:", error);
    return [];
  }
}

function writeUsers(users) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempFile = USERS_FILE + ".tmp";
  fs.writeFileSync(tempFile, JSON.stringify({ users }, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tempFile, USERS_FILE);
}

function initializeUsers() {
  const users = readUsers();
  if (users.length === 0) {
    const ids = String(process.env.STEAM_ALLOWLIST || "").split(",")
      .map(value => value.trim()).filter(value => /^\d{17}$/.test(value));
    if (ADMIN_STEAM_ID) ids.push(ADMIN_STEAM_ID);
    writeUsers([...new Set(ids)].map(steamId => ({
      steamId, status: "active", addedAt: new Date().toISOString()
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
function requireAdmin(req, res, next) {
  if (!ADMIN_STEAM_ID || req.session.steamId !== ADMIN_STEAM_ID) {
    return res.status(403).json({ error: "Accès administrateur refusé." });
  }
  next();
}

app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "Arkadium Cloud Gaming", stage: "portal" });
});

app.get("/api/status", (_req, res) => {
  res.json({
    service: "Arkadium Cloud Gaming",
    gameStreaming: false,
    maxPlayers: 5,
    stage: "website-and-steam-access"
  });
});

app.get("/api/me", (req, res) => {
  if (!req.session.steamId) {
    return res.json({ authenticated: false, authorized: false });
  }
  res.json({
    authenticated: true,
    authorized: isAuthorized(req.session.steamId),
    isAdmin: Boolean(ADMIN_STEAM_ID && req.session.steamId === ADMIN_STEAM_ID),
    steamId: req.session.steamId
  });
});

app.get("/api/admin/users", requireAdmin, (_req, res) => {
  res.json({ users: readUsers() });
});

app.post("/api/admin/users", requireAdmin, (req, res) => {
  const steamId = String(req.body && req.body.steamId || "").trim();
  if (!/^\d{17}$/.test(steamId)) return res.status(400).json({ error: "SteamID64 invalide : 17 chiffres requis." });
  const users = readUsers();
  if (users.some(user => user.steamId === steamId)) return res.status(409).json({ error: "Ce compte existe déjà." });
  users.push({ steamId, status: "active", addedAt: new Date().toISOString() });
  writeUsers(users);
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
  res.json({ ok: true });
});

app.delete("/api/admin/users/:steamId", requireAdmin, (req, res) => {
  const steamId = String(req.params.steamId || "");
  if (!/^\d{17}$/.test(steamId) || steamId === ADMIN_STEAM_ID) return res.status(400).json({ error: "Suppression impossible." });
  const users = readUsers();
  const filtered = users.filter(user => user.steamId !== steamId);
  if (filtered.length === users.length) return res.status(404).json({ error: "Compte introuvable." });
  writeUsers(filtered);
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
    if (!match) {
      return res.status(401).send("Identifiant Steam invalide.");
    }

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
      res.redirect("/");
    });
  });
});

app.post("/auth/logout", (req, res) => {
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
