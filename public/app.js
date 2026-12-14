"use strict";

const message = document.getElementById("account-message");
const loginButton = document.getElementById("login-button");
const logoutButton = document.getElementById("logout-button");
const steamServiceState = document.getElementById("steam-service-state");
const steamServiceDot = document.getElementById("steam-service-dot");
const adminPanel = document.getElementById("admin-panel");
const adminUsers = document.getElementById("admin-users");
const adminMessage = document.getElementById("admin-message");
const addPlayerForm = document.getElementById("add-player-form");
const ADMIN_ID = "76561199684754580";

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Accept: "application/json", ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "La requête a échoué.");
  return data;
}

function adminNotice(text, error = false) {
  adminMessage.textContent = text;
  adminMessage.classList.toggle("error", error);
}

async function loadUsers() {
  try {
    const data = await api("/api/admin/users");
    adminUsers.replaceChildren();
    if (!data.users.length) {
      adminUsers.textContent = "Aucun compte enregistré.";
      return;
    }
    for (const user of data.users) {
      const row = document.createElement("div");
      row.className = "admin-user";
      const info = document.createElement("div");
      info.className = "admin-user-info";
      const id = document.createElement("strong");
      id.textContent = user.steamId;
      const status = document.createElement("span");
      status.className = user.status === "active" ? "user-active" : "user-suspended";
      status.textContent = user.status === "active" ? "Autorisé" : "Suspendu";
      info.append(id, status);
      const actions = document.createElement("div");
      actions.className = "admin-user-actions";
      if (user.steamId === ADMIN_ID) {
        const tag = document.createElement("span");
        tag.className = "admin-label";
        tag.textContent = "Administrateur principal";
        actions.append(tag);
      } else {
        const toggle = document.createElement("button");
        toggle.className = "small-button";
        toggle.type = "button";
        toggle.textContent = user.status === "active" ? "Suspendre" : "Réactiver";
        toggle.addEventListener("click", async () => {
          try {
            await api("/api/admin/users/" + user.steamId, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: user.status === "active" ? "suspended" : "active" })
            });
            adminNotice("Statut mis à jour.");
            await loadUsers();
          } catch (error) { adminNotice(error.message, true); }
        });
        const remove = document.createElement("button");
        remove.className = "small-button danger";
        remove.type = "button";
        remove.textContent = "Retirer";
        remove.addEventListener("click", async () => {
          if (!window.confirm("Retirer ce compte de la liste blanche ?")) return;
          try {
            await api("/api/admin/users/" + user.steamId, { method: "DELETE" });
            adminNotice("Compte retiré.");
            await loadUsers();
          } catch (error) { adminNotice(error.message, true); }
        });
        actions.append(toggle, remove);
      }
      row.append(info, actions);
      adminUsers.append(row);
    }
  } catch (error) { adminUsers.textContent = error.message; }
}

async function refreshAccount() {
  try {
    const response = await api("/api/me");
    if (response.authenticated && response.authorized) {
      message.textContent = "Compte Steam vérifié et autorisé. Le streaming sera disponible lorsqu'une machine de jeu sera connectée.";
      loginButton.hidden = true;
      logoutButton.hidden = false;
      steamServiceState.textContent = "Compte vérifié et autorisé";
      steamServiceDot.className = "status-dot online";
      adminPanel.hidden = !response.isAdmin;
      if (response.isAdmin) await loadUsers();
    } else {
      message.textContent = "Connecte-toi avec Steam. Seuls les comptes présents dans la liste blanche pourront accéder au service.";
      loginButton.hidden = false;
      logoutButton.hidden = true;
      steamServiceState.textContent = "Connexion requise";
      steamServiceDot.className = "status-dot pending";
      adminPanel.hidden = true;
    }
  } catch (_error) { message.textContent = "Le serveur Arkadium n'est pas encore démarré."; }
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
    adminNotice("Joueur ajouté à la liste blanche.");
    await loadUsers();
  } catch (error) { adminNotice(error.message, true); }
});

document.getElementById("refresh-users").addEventListener("click", loadUsers);
logoutButton.addEventListener("click", async () => {
  try { await fetch("/auth/logout", { method: "POST" }); }
  finally { await refreshAccount(); }
});
refreshAccount();
