# Arkadium Cloud Gaming

Portail web Arkadium pour préparer l'accès à Unturned depuis un navigateur.

## État actuel

Cette première version fournit :
- une page d'accueil responsive ;
- une authentification Steam OpenID côté serveur ;
- une liste blanche basée sur les SteamID64 ;
- une session web sécurisée par cookie HTTP-only ;
- des routes de statut et de santé.

**Le streaming du jeu n'est pas encore implémenté.** Il faudra une machine Linux avec GPU, une solution de streaming WebRTC et des sessions de jeu séparées. Le site seul ne peut pas exécuter Unturned.

## Prérequis

- Node.js 20 ou plus récent
- npm
- Une URL HTTPS publique pour la production

## Installation

1. Copier le fichier .env.example vers .env.
2. Renseigner BASE_URL, SESSION_SECRET et STEAM_ALLOWLIST.
3. Installer les dépendances avec npm install.
4. Démarrer avec npm start.
5. Ouvrir http://localhost:3000.

Ne jamais publier le fichier .env.

## Liste blanche

Dans STEAM_ALLOWLIST, ajouter les SteamID64 autorisés, séparés par des virgules. Un SteamID64 est un identifiant numérique de 17 chiffres.

Exemple :
    STEAM_ALLOWLIST=76561198000000000,76561198000000001

Cette première version utilise une liste définie dans la configuration serveur. Le panneau d'administration pour ajouter ou retirer des comptes sera ajouté dans une étape suivante.

## Sécurité et production

- Utiliser exclusivement HTTPS en production.
- Définir un SESSION_SECRET long et aléatoire.
- Ne jamais demander ni stocker les mots de passe Steam.
- Remplacer le stockage de session mémoire Express par un stockage persistant adapté avant une mise en production.
- Ajouter une protection CSRF et une authentification administrateur avant d'exposer des fonctions d'administration.
- Ne pas considérer le prototype comme prêt pour un service public.

## Routes

- GET /health : état de santé du serveur.
- GET /api/status : état du projet.
- GET /api/me : état de la session Steam.
- GET /auth/steam : démarrer la connexion Steam.
- GET /auth/steam/callback : retour OpenID.
- POST /auth/logout : fermer la session.

## Prochaines étapes

1. Déployer le portail sur un hébergement Node.js.
2. Configurer une URL HTTPS et tester Steam OpenID.
3. Ajouter un vrai panneau administrateur et une base de données.
4. Trouver une machine GPU gratuite ou disponible pour les tests.
5. Intégrer le streaming et mesurer les performances avant de promettre 2 à 5 joueurs simultanés.
