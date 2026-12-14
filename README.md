# Arkadium Cloud Gaming

Portail web Arkadium pour préparer l'accès à Unturned depuis un navigateur.

## Fonctionnalités actuelles

- Page d'accueil responsive en français.
- Authentification Steam OpenID (aucun mot de passe Steam n'est demandé ou stocké).
- Liste des comptes autorisés par SteamID64.
- Espace administrateur pour ajouter, suspendre, réactiver et retirer des comptes.
- Session web avec cookie HTTP-only.
- Route de santé `GET /health`.
- Image Docker et déploiement Docker Compose.
- Volume Docker persistant pour la liste des accès (`data/access.json`).

**Le streaming du jeu n'est pas encore implémenté.** Le portail web ne lance pas encore Unturned et ne diffuse pas de vidéo. Cette partie nécessitera une machine de jeu distincte, un GPU adapté à l'encodage vidéo, un service de streaming WebRTC et une gestion séparée des sessions de jeu.

## Déploiement avec Docker Compose

Prérequis :
- Docker Engine ou Docker Desktop avec le plugin Docker Compose.
- Une URL publique HTTPS pour utiliser Steam OpenID en production.

1. Récupérer le dépôt sur le serveur :
   ```bash
   git clone https://github.com/lesaxolotls/arkadium-cloud-gaming.git
   cd arkadium-cloud-gaming
   ```

2. Créer le fichier de configuration :
   ```bash
   cp .env.example .env
   ```

3. Modifier `.env` et définir les valeurs réelles :
   ```env
   BASE_URL=https://votre-domaine.fr
   SESSION_SECRET=remplacer-par-une-cle-aleatoire-longue-et-secrete
   STEAM_ALLOWLIST=76561199684754580
   ADMIN_STEAM_ID=76561199684754580
   NODE_ENV=production
   PORT=3000
   ```

   - `BASE_URL` doit être l'URL HTTPS publique exacte du site, sans slash final. Elle doit correspondre au domaine utilisé pour le retour Steam OpenID.
   - `SESSION_SECRET` doit être une valeur aléatoire privée d'au moins 32 caractères. Ne pas utiliser la valeur d'exemple.
   - `ADMIN_STEAM_ID` doit contenir le SteamID64 de l'administrateur principal.
   - Ne jamais publier ni committer le fichier `.env`.

4. Construire et démarrer le site :
   ```bash
   docker compose up -d --build
   ```

5. Vérifier l'état du conteneur :
   ```bash
   docker compose ps
   docker compose logs -f arkadium
   ```

6. Vérifier le point de santé depuis le serveur :
   ```bash
   curl http://localhost:3000/health
   ```

   La réponse attendue contient `"ok":true`. Le site écoute dans le conteneur sur le port 3000. Il faut configurer le proxy inverse (Nginx, Traefik ou celui de l'hébergeur) pour exposer le domaine en HTTPS et transmettre les requêtes vers le port 3000.

Commandes utiles :
- Arrêter : `docker compose down`
- Redémarrer : `docker compose restart`
- Reconstruire après une mise à jour : `docker compose up -d --build`
- Voir les journaux : `docker compose logs -f arkadium`

Le volume nommé `arkadium_data` conserve `data/access.json` lorsque le conteneur est arrêté, recréé ou mis à jour. Ne pas exécuter `docker compose down -v` sauf si l'on souhaite aussi supprimer ce volume et la liste des comptes stockée dedans. Faire des sauvegardes régulières du volume.

## Déploiement avec Docker seul

Le fichier `Dockerfile` permet également de construire directement l'image :

```bash
docker build -t arkadium-cloud-gaming .
docker run -d \
  --name arkadium-cloud-gaming \
  --env-file .env \
  -e NODE_ENV=production \
  -p 3000:3000 \
  -v arkadium_data:/app/data \
  --restart unless-stopped \
  arkadium-cloud-gaming
```

Le nom standard attendu par Docker est `Dockerfile` (sans point initial). Le fichier `.dockerignore` exclut notamment les secrets `.env`, les dépendances locales et les données de l'hôte du contexte de construction.

## Lancement local sans Docker

Prérequis : Node.js 20 ou plus récent et npm.

1. Copier `.env.example` vers `.env`.
2. Renseigner les variables nécessaires. Pour un essai local, `BASE_URL=http://localhost:3000` et `NODE_ENV=development` conviennent.
3. Installer les dépendances :
   ```bash
   npm install
   ```
4. Démarrer :
   ```bash
   npm start
   ```
5. Ouvrir `http://localhost:3000`.

## Routes

- `GET /health` : état de santé du serveur.
- `GET /api/status` : état du projet.
- `GET /api/me` : état de la session Steam.
- `GET /api/admin/users` : liste des comptes (administrateur uniquement).
- `POST /api/admin/users` : ajouter un compte (administrateur uniquement).
- `PATCH /api/admin/users/:steamId` : suspendre ou réactiver un compte (administrateur uniquement).
- `DELETE /api/admin/users/:steamId` : retirer un compte (administrateur uniquement).
- `GET /auth/steam` : démarrer la connexion Steam.
- `GET /auth/steam/callback` : retour OpenID.
- `POST /auth/logout` : fermer la session.

## Sécurité et limites à connaître

- Utiliser exclusivement HTTPS en production.
- Garder `.env` privé et choisir un `SESSION_SECRET` aléatoire et long.
- Ne jamais demander ni stocker les mots de passe Steam.
- Le volume Docker conserve la liste des accès, mais la session Express utilise encore le stockage mémoire par défaut : les utilisateurs devront se reconnecter après un redémarrage du conteneur.
- Avant une mise en production publique, prévoir un stockage de sessions durable, une base de données durable, une protection CSRF et une revue de sécurité.
- Le conteneur web n'a pas besoin de GPU. Le GPU sera utilisé par une machine de jeu/streaming distincte.
- Ne pas annoncer une capacité de 2 à 5 joueurs simultanés avant d'avoir mesuré et validé les performances sur la machine GPU réelle.
