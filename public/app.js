"use strict";

const message = document.getElementById("account-message");
const accountProfile = document.getElementById("account-profile");
const loginButton = document.getElementById("login-button");
const logoutButton = document.getElementById("logout-button");
const steamServiceState = document.getElementById("steam-service-state");
const steamServiceDot = document.getElementById("steam-service-dot");
const adminPanel = document.getElementById("admin-panel");
const adminUsers = document.getElementById("admin-users");
const adminPresence = document.getElementById("admin-presence");
const adminMessage = document.getElementById("admin-message");
const addPlayerForm = document.getElementById("add-player-form");
const gameCheckButton = document.getElementById("game-check-button");
const gameCheckResult = document.getElementById("game-check-result");
const joinSessionButton = document.getElementById("join-session-button");
const ADMIN_ID = "76561199684754580";

let currentSteamId = null;
let isAdmin = false;
let adminRefreshTimer = null;

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Accept: "application/json", ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || "La requête a échoué.");
  return data;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function displayName(user) {
  return user.profile && user.profile.name ? user.profile.name : "Pseudo Steam indisponible";
}

function formatDate(value) {
  if (!value) return "Jamais";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Inconnu";
  return date.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "medium" });
}

function adminNotice(text, error = false) {
  adminMessage.textContent = text;
  adminMessage.classList.toggle("error", error);
}

function commandNotice(text, error = false) {
  const node = document.getElementById("admin-command-result");
  node.textContent = text;
  node.classList.toggle("error", error);
}

function statusLabel(status) {
  if (status === "in_game") return "En jeu";
  if (status === "on_site") return "Sur le site";
  if (status === "suspended") return "Suspendu";
  return "Hors ligne";
}

function makeProfile(user) {
  const wrap = el("div", "player-identity");
  if (user.profile && user.profile.avatar) {
    const avatar = el("img", "steam-avatar");
    avatar.src = user.profile.avatar;
    avatar.alt = "";
    avatar.loading = "lazy";
    wrap.append(avatar);
  }
  const names = el("div", "player-names");
  const name = el("strong", "", displayName(user));
  const id = el("span", "", user.steamId);
  names.append(name, id);
  const profileLink = el("a", "steam-profile-link", "Ouvrir le profil Steam");
  profileLink.href = user.profile && user.profile.profileUrl
    ? user.profile.profileUrl
    : "https://steamcommunity.com/profiles/" + user.steamId + "/";
  profileLink.target = "_blank";
  profileLink.rel = "noopener noreferrer";
  names.append(profileLink);
  wrap.append(names);
  return wrap;
}

function makeStatus(status) {
  const chip = el("span", "presence-chip presence-" + status, statusLabel(status));
  return chip;
}

function renderPlayerRows(users, container, withAccessActions) {
  container.replaceChildren();
  if (!users.length) {
    container.append(el("p", "empty-feed", "Aucun joueur enregistré."));
    return;
  }

  for (const user of users) {
    const row = el("div", "admin-user");
    const info = el("div", "admin-player-main");
    info.append(makeProfile(user));
    info.append(makeStatus(user.onlineStatus || "offline"));

    const meta = el("div", "admin-player-meta");
    if (user.onlineStatus === "in_game" && user.gameSession) {
      meta.textContent = "Session démarrée : " + formatDate(user.gameSession.startedAt);
    } else if (user.onlineStatus === "on_site") {
      meta.textContent = "Dernière activité : " + formatDate(user.lastSeen);
    } else if (user.status === "suspended") {
      meta.textContent = "Accès suspendu";
    } else {
      meta.textContent = "Dernière présence : " + formatDate(user.lastSeen);
    }
    info.append(meta);

    const actions = el("div", "admin-user-actions");
    if (user.gameSession && user.gameSession.joinUrl) {
      const join = el("a", "small-button join-admin-button", "Rejoindre la session");
      join.href = user.gameSession.joinUrl;
      join.target = "_blank";
      join.rel = "noopener noreferrer";
      actions.append(join);
    } else if (user.onlineStatus === "in_game") {
      actions.append(el("span", "admin-label", "Lien de session indisponible"));
    }

    if (withAccessActions) {
      if (user.steamId === ADMIN_ID) {
        actions.append(el("span", "admin-label", "Administrateur principal"));
      } else {
        const toggle = el("button", "small-button", user.status === "active" ? "Suspendre" : "Réactiver");
        toggle.type = "button";
        toggle.addEventListener("click", async () => {
          try {
            await api("/api/admin/users/" + user.steamId, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: user.status === "active" ? "suspended" : "active" })
            });
            adminNotice("Statut du compte mis à jour.");
            await loadAdmin();
          } catch (error) { adminNotice(error.message, true); }
        });
        const remove = el("button", "small-button danger", "Retirer");
        remove.type = "button";
        remove.addEventListener("click", async () => {
          if (!window.confirm("Retirer " + displayName(user) + " de la liste des accès ?")) return;
          try {
            await api("/api/admin/users/" + user.steamId, { method: "DELETE" });
            adminNotice("Compte retiré.");
            await loadAdmin();
          } catch (error) { adminNotice(error.message, true); }
        });
        actions.append(toggle, remove);
      }
    }

    row.append(info, actions);
    container.append(row);
  }
}

async function loadAdminUsers() {
  const data = await api("/api/admin/users");
  const users = data.users || [];
  const authorized = users.filter(user => user.status === "active");
  const online = users.filter(user => user.onlineStatus === "on_site");
  const inGame = users.filter(user => user.onlineStatus === "in_game");
  document.getElementById("stat-users").textContent = String(authorized.length);
  document.getElementById("stat-online").textContent = String(online.length);
  document.getElementById("stat-ingame").textContent = String(inGame.length);

  const active = users.filter(user => user.onlineStatus === "on_site" || user.onlineStatus === "in_game");
  renderPlayerRows(active, adminPresence, false);
  if (!active.length) adminPresence.replaceChildren(el("p", "empty-feed", "Aucun joueur actuellement présent sur le site ou en jeu."));
  renderPlayerRows(users, adminUsers, true);
}

async function loadAdminNews() {
  const data = await api("/api/news");
  const container = document.getElementById("admin-news-list");
  container.replaceChildren();
  const items = data.items || [];
  if (!items.length) {
    container.append(el("p", "empty-feed", "Aucune actualité publiée."));
    return;
  }
  for (const item of items) {
    const card = el("article", "admin-feed-item");
    const heading = el("div", "feed-item-heading");
    heading.append(el("strong", "", item.title), el("time", "", formatDate(item.at)));
    card.append(heading, el("p", "", item.body));
    const remove = el("button", "small-button danger", "Supprimer");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      if (!window.confirm("Supprimer cette actualité ?")) return;
      try {
        await api("/api/admin/news/" + encodeURIComponent(item.id), { method: "DELETE" });
        document.getElementById("admin-news-message").textContent = "Actualité supprimée.";
        await Promise.all([loadAdminNews(), loadPublicNews()]);
      } catch (error) {
        document.getElementById("admin-news-message").textContent = error.message;
      }
    });
    card.append(remove);
    container.append(card);
  }
}

async function loadAdminLogs() {
  const data = await api("/api/admin/logs");
  const container = document.getElementById("admin-logs");
  container.replaceChildren();
  const entries = data.entries || [];
  if (!entries.length) {
    container.append(el("p", "empty-feed", "Aucune activité enregistrée pour le moment."));
    return;
  }
  for (const entry of entries) {
    const item = el("article", "log-item");
    const heading = el("div", "feed-item-heading");
    heading.append(el("strong", "", String(entry.action || "activité").replaceAll("_", " ")), el("time", "", formatDate(entry.at)));
    item.append(heading);
    const actors = [];
    if (entry.actorSteamId) actors.push("Par " + entry.actorSteamId);
    if (entry.targetSteamId) actors.push("Cible " + entry.targetSteamId);
    if (actors.length) item.append(el("p", "log-meta", actors.join(" • ")));
    if (entry.details) item.append(el("p", "", entry.details));
    container.append(item);
  }
}

async function loadAdmin() {
  if (!isAdmin) return;
  try {
    await Promise.all([loadAdminUsers(), loadAdminNews(), loadAdminLogs()]);
  } catch (error) {
    adminPresence.textContent = error.message;
  }
}

async function loadPublicNews() {
  try {
    const data = await api("/api/news");
    const container = document.getElementById("public-news-feed");
    container.replaceChildren();
    const items = data.items || [];
    if (!items.length) {
      container.append(el("p", "empty-feed", "Aucune actualité pour le moment. Les annonces Arkadium apparaîtront ici."));
      return;
    }
    for (const item of items) {
      const card = el("article", "public-news-card");
      const heading = el("div", "feed-item-heading");
      heading.append(el("h3", "", item.title), el("time", "", formatDate(item.at)));
      card.append(heading, el("p", "", item.body));
      container.append(card);
    }
  } catch (_error) {
    document.getElementById("public-news-feed").textContent = "Les actualités ne sont pas disponibles pour le moment.";
  }
}

async function sendPresence() {
  if (!currentSteamId) return;
  try {
    await api("/api/presence/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        page: location.pathname === "/play" ? "play" : "site",
        visible: document.visibilityState === "visible"
      })
    });
  } catch (_error) {
    // Une session suspendue ou expirée ne doit pas produire de boucle d'erreurs visible.
  }
}

async function refreshMySession() {
  if (!currentSteamId) {
    joinSessionButton.hidden = true;
    return;
  }
  try {
    const data = await api("/api/my-session");
    if (data.active && data.joinUrl) {
      joinSessionButton.href = data.joinUrl;
      joinSessionButton.hidden = false;
    } else {
      joinSessionButton.hidden = true;
    }
  } catch (_error) {
    joinSessionButton.hidden = true;
  }
}

async function refreshAccount() {
  try {
    const response = await api("/api/me");
    if (response.authenticated && response.authorized) {
      currentSteamId = response.steamId;
      isAdmin = Boolean(response.isAdmin);
      const name = response.profile && response.profile.name ? response.profile.name : "SteamID64 " + response.steamId;
      message.textContent = "Compte Steam vérifié et autorisé. Tu peux utiliser Arkadium.";
      accountProfile.textContent = "Connecté en tant que " + name;
      accountProfile.hidden = false;
      loginButton.hidden = true;
      logoutButton.hidden = false;
      gameCheckButton.hidden = !response.steamApiConfigured;
      gameCheckResult.hidden = Boolean(response.steamApiConfigured);
      if (!response.steamApiConfigured) {
        gameCheckResult.textContent = "Vérification automatique d'Unturned indisponible (option facultative). Cela ne bloque pas ton accès à Arkadium.";
        gameCheckResult.className = "game-check-result";
      }
      steamServiceState.textContent = "Compte vérifié et autorisé";
      steamServiceDot.className = "status-dot online";
      adminPanel.hidden = !isAdmin;
      await sendPresence();
      await refreshMySession();
      if (isAdmin) {
        await loadAdmin();
        if (!adminRefreshTimer) adminRefreshTimer = window.setInterval(loadAdmin, 15000);
      }
    } else {
      currentSteamId = null;
      isAdmin = false;
      accountProfile.hidden = true;
      message.textContent = response.authenticated
        ? "Ton compte Steam est actuellement suspendu. Contacte l'administrateur."
        : "Connecte-toi avec Steam. Seuls les comptes présents dans la liste blanche pourront accéder au service.";
      loginButton.hidden = Boolean(response.authenticated);
      logoutButton.hidden = !response.authenticated;
      gameCheckButton.hidden = true;
      gameCheckResult.hidden = true;
      joinSessionButton.hidden = true;
      steamServiceState.textContent = response.authenticated ? "Compte suspendu" : "Connexion requise";
      steamServiceDot.className = "status-dot pending";
      adminPanel.hidden = true;
      if (adminRefreshTimer) {
        window.clearInterval(adminRefreshTimer);
        adminRefreshTimer = null;
      }
    }
  } catch (_error) {
    message.textContent = "Le serveur Arkadium n'est pas encore démarré.";
  }
}

addPlayerForm.addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.getElementById("steam-id-input");
  try {
    await api("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ steamId: input.value.trim() })
    });
    input.value = "";
    adminNotice("Joueur ajouté à la liste des accès.");
    await loadAdmin();
  } catch (error) { adminNotice(error.message, true); }
});

document.getElementById("refresh-users").addEventListener("click", loadAdmin);
document.getElementById("refresh-logs").addEventListener("click", loadAdminLogs);

document.getElementById("admin-command-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.getElementById("admin-command-input");
  try {
    const result = await api("/api/admin/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: input.value.trim() })
    });
    commandNotice(result.message || "Commande exécutée.");
    input.value = "";
    await loadAdmin();
  } catch (error) {
    commandNotice(error.message, true);
  }
});

document.getElementById("admin-news-form").addEventListener("submit", async event => {
  event.preventDefault();
  const title = document.getElementById("news-title-input");
  const body = document.getElementById("news-body-input");
  const result = document.getElementById("admin-news-message");
  try {
    await api("/api/admin/news", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.value.trim(), body: body.value.trim() })
    });
    title.value = "";
    body.value = "";
    result.textContent = "Actualité publiée sur le site.";
    await Promise.all([loadAdminNews(), loadPublicNews(), loadAdminLogs()]);
  } catch (error) {
    result.textContent = error.message;
  }
});

gameCheckButton.addEventListener("click", async () => {
  gameCheckButton.disabled = true;
  gameCheckResult.hidden = false;
  gameCheckResult.className = "game-check-result";
  gameCheckResult.textContent = "Vérification auprès de Steam…";
  try {
    const data = await api("/api/steam/game-check");
    gameCheckResult.textContent = data.message;
    gameCheckResult.classList.add(
      data.status === "found" ? "success" :
      data.status === "not_found" ? "warning" :
      data.status === "not_configured" ? "" : "error"
    );
  } catch (error) {
    gameCheckResult.textContent = error.message;
    gameCheckResult.classList.add("error");
  } finally {
    gameCheckButton.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  try { await fetch("/auth/logout", { method: "POST" }); }
  finally { await refreshAccount(); }
});

window.setInterval(sendPresence, 20000);
window.setInterval(refreshMySession, 20000);
document.addEventListener("visibilitychange", sendPresence);
refreshAccount();
loadPublicNews();
