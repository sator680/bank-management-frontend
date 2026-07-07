# Lancer le projet manuellement

Ce projet a deux parties indépendantes à lancer séparément :
- **Backend** (`/`) — API Express + PostgreSQL, port `3000`
- **Frontend** (`/frontend`) — React + Vite, port `5173`

## Prérequis

- Node.js ≥ 18 (`node -v` pour vérifier)
- Une base PostgreSQL accessible (Neon, ou une instance locale/Docker avec SSL activé)
- npm

## 1. Backend

### 1.1 Installer les dépendances

```bash
cd bank-management
npm install
```

### 1.2 Variables d'environnement

Un fichier `.env` existe déjà à la racine du projet et est **déjà configuré avec la vraie base Neon** (`DATABASE_URL`) et un `JWT_SECRET` valide — rien à faire ici pour relancer le projet tel quel.

⚠️ **Ne pas faire `cp .env.example .env`** : ça écraserait ce fichier déjà fonctionnel avec des valeurs vides. `.env` est ignoré par git (`.gitignore`), c'est normal qu'il n'apparaisse pas dans le dépôt — c'est justement pour ça qu'il faut le configurer une seule fois par machine et ne plus y toucher.

Si vous deviez recréer ce fichier de zéro sur une autre machine, voici les variables à renseigner (`.env.example` sert de modèle) :

| Variable | Obligatoire | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | Chaîne de connexion PostgreSQL (ex: Neon). Le driver force toujours SSL. |
| `JWT_SECRET` | ✅ | Secret pour signer les tokens JWT. **Le serveur refuse de démarrer sans ça** (hors `NODE_ENV=test`). Générer avec `openssl rand -hex 32`. |
| `PORT` | non | Port du serveur (défaut `3000`). |
| `NODE_ENV` | non | `development` en local. |
| `API_BASE_URL` | non | URL publique de l'API (défaut `http://localhost:3000`), utilisée dans les callbacks CamerPay et la doc Swagger. |
| `CORS_ORIGIN` | non | Origine autorisée en CORS (`*` par défaut). |
| `CAMERPAY_BASE_URL`, `CAMERPAY_TOKEN`, `CAMERPAY_WEBHOOK_SECRET` | non (sauf si vous testez les paiements mobile money) | Identifiants de la passerelle CamerPay. |
| `REDIS_URL` | non | Si absent, le rate-limiting fonctionne en mémoire locale (suffisant en dev). |

### 1.3 (Optionnel) Peupler la base avec des données de test

⚠️ Cette commande écrit dans la base pointée par `DATABASE_URL` dans `.env` — actuellement votre **vraie base Neon**. À ne lancer que si vous voulez vraiment y ajouter ces comptes de démo.

```bash
npm run seed
```

Crée 3 comptes de démonstration :
- Admin : `admin@bms.com` / `Admin123`
- Utilisateur : `john.doe@email.com` / `User123`
- Utilisateur : `alice.smith@email.com` / `User123`

(`npm run seed:rich` charge un jeu de données plus fourni via `mock-data.js`.)

Sinon, pour tester sans toucher à des données existantes, utilisez simplement le bouton **"Créer un compte"** depuis la page de connexion du frontend.

### 1.4 Lancer le serveur

```bash
npm run dev     # avec rechargement automatique (nodemon)
# ou
npm start       # sans rechargement automatique
```

Au démarrage, les migrations SQL s'exécutent automatiquement (tables créées si absentes, idempotent).

Vérifier que ça tourne :
- Health check : http://localhost:3000/health
- Documentation Swagger : http://localhost:3000/api-docs

### 1.5 Lancer les tests

```bash
npm test
```

## 2. Frontend

### 2.1 Installer les dépendances

```bash
cd frontend
npm install
```

### 2.2 Variables d'environnement

Un fichier `frontend/.env` existe déjà (`VITE_API_BASE_URL=/api`) — rien à configurer. En développement, le serveur Vite fait automatiquement le proxy de `/api` vers `http://localhost:3000` (voir `vite.config.ts`), donc **le backend doit déjà tourner** sur le port 3000 pour que le frontend fonctionne.

(À recréer uniquement sur une nouvelle machine : `cp .env.example .env` dans `frontend/`.)

### 2.3 Lancer le serveur de développement

```bash
npm run dev
```

Ouvrir http://localhost:5173

### 2.4 Autres commandes utiles

```bash
npm run build      # build de production dans dist/
npm run preview    # prévisualiser le build de production
npm run lint        # vérifier le code avec oxlint
```

## 3. Alternative : Docker (backend uniquement)

```bash
cd bank-management
docker-compose up --build
```

Nécessite un fichier `.env` à la racine avec au minimum `DATABASE_URL` et `JWT_SECRET` déjà renseignés. Ceci démarre l'API (port 3000) + un conteneur Redis. Le frontend n'est pas inclus dans le `docker-compose.yml` et se lance toujours séparément avec `npm run dev` dans `frontend/`.

## Ordre de démarrage recommandé

1. Backend d'abord (`npm run dev` à la racine) — attendre le message `✅ Database ready`
2. Frontend ensuite (`npm run dev` dans `frontend/`)
3. Ouvrir http://localhost:5173, se connecter avec un compte seedé ou créer un compte via "Créer un compte"
