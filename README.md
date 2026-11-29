# CHAUBET ULTIMATE

Jeu de cartes à collectionner entre amis : boosters, 23 cartes, raretés, collections persistantes.

- **Serveur** : Node.js, aucune dépendance externe (`server.js`, dossier `lib/`).
- **Base de données** : PostgreSQL gratuite chez **Neon**. Elle est persistante : rien n'est effacé lors des redémarrages ou des mises à jour.
- **Hébergement** : **Render** (offre gratuite).

---

## Mise en ligne (≈ 15 minutes, sans rien installer)

### 1. Créer la base de données (Neon, gratuit)
1. Va sur **https://neon.com**, puis « Sign up ». Tu peux te connecter avec ton compte GitHub.
2. Crée un projet nommé `chaubet-ultimate` et choisis la région **Europe (Frankfurt)**.
3. Sur le tableau de bord, clique sur **Connect**.
4. Désactive l'option « Connection pooling ».
5. Copie l'adresse qui commence par `postgresql://…` et se termine par `?sslmode=require`. C'est ta **DATABASE_URL**. Garde-la secrète.

### 2. Remplacer l'ancien projet sur GitHub
1. Ouvre ton dépôt GitHub **Chaubet Ultimate**.
2. Supprime les anciens fichiers. Le plus simple est de créer un nouveau dépôt vide `chaubet-ultimate`, plutôt que de supprimer les fichiers un par un.
3. Sur la page du dépôt, clique sur **Add file → Upload files**.
4. Glisse **tout le contenu** du dossier `chaubet-ultimate` décompressé : les dossiers `public`, `lib`, `data`, `tests` et les fichiers `server.js`, `package.json`, `render.yaml`, etc.
5. Clique sur **Commit changes**.

### 3. Déployer sur Render
1. Sur **https://dashboard.render.com**, supprime ou suspends l'ancien service *Chaubet Ultimate* : Settings → Delete.
2. Clique sur **New + → Web Service** et choisis le dépôt GitHub.
3. Remplis les réglages :
   - Runtime : **Node**
   - Build Command : `npm install`
   - Start Command : `npm start`
   - Instance type : **Free**
4. Dans **Environment Variables**, ajoute :
   - `DATABASE_URL` = l'adresse copiée chez Neon
   - `NODE_ENV` = `production`
   - `ADMIN_USERS` = `Nidi`
5. Clique sur **Create Web Service**. Au bout de 2 à 3 minutes, l'adresse `https://chaubet-ultimate-xxxx.onrender.com` est prête. Envoie-la à tes amis.

> Sur l'offre gratuite, le site se met en veille après 15 minutes sans visite. Le premier visiteur attend alors 30 à 60 secondes, puis tout est normal. Aucune donnée n'est perdue.

### Mettre à jour le jeu plus tard
Modifie ou téléverse les fichiers sur GitHub. Render redéploie automatiquement. Les comptes et les collections sont conservés.

---

## Page Admin (ajouter et modifier des cartes)
Connecte-toi avec le pseudo administrateur (variable `ADMIN_USERS` sur Render, ici `Nidi`). L'onglet **Admin** apparaît alors dans le menu (sur téléphone : Profil → Page Admin).

- **Ajouter une carte** : choisis l'image (portrait 2:3), puis remplis le nom, la note, le poste, le pays, la rareté (automatique ou forcée) et les 6 statistiques. L'image est réduite automatiquement et enregistrée dans la base : rien à envoyer sur GitHub.
- **Modifier une carte** : toutes les informations, l'image comprise, ou la retirer des boosters. Une carte retirée reste dans les collections de ceux qui l'ont.
- **Probabilités** : règle le poids de chaque rareté et vois tout de suite les pourcentages obtenus.

Pour donner l'accès Admin à plusieurs personnes : `ADMIN_USERS=Nidi,AutrePseudo`.

`data/cards.json` ne sert qu'au premier démarrage, pour créer les 23 cartes d'origine. Il n'écrase jamais les modifications faites depuis la page Admin.

## Règles en place
- 5 cartes par booster.
- 3 boosters offerts à l'inscription, une seule fois par compte.
- +1 booster toutes les 3 h, avec un maximum de 5. Le calcul se fait en temps réel, même hors connexion.
- Toutes les cartes sont tirées par le serveur, à l'intérieur d'une transaction.
- Un double clic ne consomme jamais deux boosters.

## Tests (pour un développeur)
```
TEST_DATABASE_URL=postgres://utilisateur:motdepasse@hote:5432/postgres npm test
```
