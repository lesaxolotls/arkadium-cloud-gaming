# Arkadium Cloud Gaming

Portail web Arkadium pour préparer l'accès à Unturned depuis un navigateur.

## Fonctionnalités actuelles

- Page d'accueil responsive en français.
- Authentification Steam OpenID (aucun mot de passe Steam n'est demandé ou stocké).
- Liste des comptes autorisés par SteamID64.
- Espace administrateur pour ajouter, suspendre, réactiver et retirer des comptes.
- Présence en direct : joueurs sur le site et sessions de jeu déclarées par l'agent cloud.
- Profils Steam (pseudo et avatar) via Steam Web API, si une clé API est configurée.
- Vérification de la présence d'Unturned dans les jeux visibles du compte Steam, si une clé API est configurée.
- Console de commandes administrateur, fil d'actualités et journal d'activité.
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
   STEAM_API_KEY=ta-cle-steam-web-api
   CLOUD_AGENT_TOKEN=un-secret-aleatoire-long-pour-la-future-machine-de-jeu
   NODE_ENV=production
   PORT=3000
   ```

   - `BASE_URL` doit être l'URL HTTPS publique exacte du site, sans slash final. Elle doit correspondre au domaine utilisé pour le retour Steam OpenID.
   - `SESSION_SECRET` doit être une valeur aléatoire privée d'au moins 32 caractères. Ne pas utiliser la valeur d'exemple.
   - `ADMIN_STEAM_ID` doit contenir le SteamID64 de l'administrateur principal.
   - `STEAM_API_KEY` est facultative. Sans cette clé, les connexions Steam, les autorisations, la présence, l'administration, les actualités et les journaux continuent de fonctionner. Seuls les pseudonymes/avatars automatiques et le contrôle de jeu sont désactivés ; les comptes restent identifiables avec leur SteamID64 et leur lien de profil Steam. Si une clé est utilisée, elle reste privée côté serveur et ne doit jamais être placée dans le navigateur ou sur GitHub.
   - `CLOUD_AGENT_TOKEN` est un secret partagé avec le futur agent de la machine de jeu, qui pourra signaler les démarrages/arrêts de sessions. Tant que cet agent n'est pas installé, l'état « En jeu » n'est pas alimenté automatiquement.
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

## Présence, actualités et sessions de jeu

Le navigateur autorisé envoie un battement de présence toutes les 20 secondes. Un joueur est affiché « Sur le site » si un battement a été reçu récemment. Le statut « En jeu » n'est pas deviné depuis la connexion web : il doit être envoyé par le futur agent cloud gaming via l'API interne.

Exemple de démarrage de session (à appeler depuis le serveur/agent de jeu, jamais depuis le navigateur) :

```bash
curl -X POST https://votre-domaine.fr/api/internal/game-session \
  -H "Authorization: Bearer VOTRE_CLOUD_AGENT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "event": "started",
    "steamId": "76561198000000000",
    "sessionId": "session-demo-001",
    "joinUrl": "https://lecteur-de-streaming.example/session-demo-001"
  }'
```

L'agent doit ensuite envoyer `event: "heartbeat"` pour cette session environ toutes les 20 à 30 secondes, puis `event: "stopped"` à sa fermeture. Le lien de session n'est montré que lorsque l'agent a fourni une URL HTTPS. Remplacer le domaine fictif de l'exemple par l'URL du lecteur réellement autorisé.

La vérification Unturned est une fonction facultative. Elle utilise l'AppID Steam 304930 et `IPlayerService/GetOwnedGames`, et nécessite `STEAM_API_KEY`. Sans la clé, le bouton de vérification reste masqué et l'utilisateur peut tout de même se connecter et accéder au site. Le profil Steam doit exposer ses détails de jeux. Steam ne renvoie les jeux gratuits que si le joueur les a lancés : un résultat « non détecté » n'est donc pas une preuve absolue que le jeu n'est pas dans sa bibliothèque. Voir la documentation Steam : https://partner.steamgames.com/doc/webapi/iplayerservice

## Commandes administrateur

- `/help` : afficher l'aide.
- `/status` : afficher les compteurs.
- `/announce <message>` : publier une annonce.
- `/suspend <SteamID64>` : suspendre un compte.
- `/activate <SteamID64>` : réactiver un compte.
- `/remove <SteamID64>` : retirer un compte.

Les actualités publiées apparaissent dans le fil public du site. Les actions importantes sont inscrites dans le journal d'activité.

## Routes

- `GET /health` : état de santé du serveur.
- `GET /api/status` : état du projet.
- `GET /api/me` : état de la session Steam et profil public.
- `POST /api/presence/heartbeat` : présence du joueur connecté.
- `GET /api/my-session` : session de jeu du joueur connecté.
- `GET /api/steam/game-check` : vérifier les jeux visibles du compte Steam.
- `GET /api/news` : actualités publiques.
- `GET /api/admin/logs` : journal d'activité (administrateur uniquement).
- `POST /api/admin/news` et `DELETE /api/admin/news/:id` : gérer les actualités.
- `POST /api/admin/command` : exécuter une commande administrateur.
- `POST /api/internal/game-session` : événements du futur agent cloud gaming (jeton Bearer requis).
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
