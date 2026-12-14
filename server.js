"use strict";

require("dotenv").config();

const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const openid = require("openid");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = String(process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const SESSION_SECRET = process.env.SESSION_SECRET || "";

if (IS_PRODUCTION && SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET doit contenir au moins 32 caractères en production.");
}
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

function getAllowlist() {
  return new Set(
    String(process.env.STEAM_ALLOWLIST || "")
      .split(",")
      .map(value => value.trim())
      .filter(value => /^\d{17}$/.test(value))
  );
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
    authorized: getAllowlist().has(req.session.steamId),
    steamId: req.session.steamId
  });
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
    if (!getAllowlist().has(steamId)) {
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

app.listen(PORT, () => {
  console.log("Arkadium Cloud Gaming écoute sur le port " + PORT);
  console.log("Adresse configurée : " + BASE_URL);
});
