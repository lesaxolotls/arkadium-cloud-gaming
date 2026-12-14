"use strict";

const message = document.getElementById("account-message");
const loginButton = document.getElementById("login-button");
const logoutButton = document.getElementById("logout-button");

async function refreshAccount() {
  try {
    const response = await fetch("/api/me", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("API indisponible");
    const account = await response.json();

    if (account.authenticated && account.authorized) {
      message.textContent = "Compte Steam vérifié et autorisé. Le streaming sera disponible lorsqu'une machine de jeu sera connectée.";
      loginButton.hidden = true;
      logoutButton.hidden = false;
    } else {
      message.textContent = "Connecte-toi avec Steam. Seuls les comptes présents dans la liste blanche pourront accéder au service.";
      loginButton.hidden = false;
      logoutButton.hidden = true;
    }
  } catch (_error) {
    message.textContent = "Le serveur Arkadium n'est pas encore démarré.";
  }
}

logoutButton.addEventListener("click", async () => {
  try { await fetch("/auth/logout", { method: "POST" }); }
  finally { await refreshAccount(); }
});

refreshAccount();
