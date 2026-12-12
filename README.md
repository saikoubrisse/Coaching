# Coaching

Appli web (PWA) pour préparer les cours de MMA : banque de techniques avec vidéos Google Drive, exercices, échauffements, thèmes, planning de la semaine, générateur de séances et séances libres.

- `index.html` : toute l'appli (HTML, CSS, JS, sans étape de build)
- `Code.gs` : le serveur Google Apps Script (données et rangement des vidéos dans le Drive)
- `manifest.webmanifest`, `icon-*.png`, `sw.js` : installation sur l'écran d'accueil

## Brancher le Google Drive (une seule fois)

1. Va sur https://script.google.com, puis **Nouveau projet**. Renomme-le « Coaching ».
2. Efface tout le contenu de `Code.gs`, colle celui de ce dépôt, puis **Enregistrer**.
3. En haut, choisis la fonction `setup`, puis **Exécuter**. Accepte les autorisations (« Paramètres avancés », puis « Accéder au projet »).
4. Dans le **Journal d'exécution**, copie la ligne « CLÉ À COLLER DANS L'APPLI ». Le dossier « Coaching » est créé dans ton Drive, avec quatre dossiers : Striking MMA, Lutte MMA, Grappling MMA, Shootboxing.
5. **Déployer**, puis **Nouveau déploiement**, type **Application Web** : Exécuter en tant que **Moi**, Accès **Tout le monde**. Copie l'URL.
6. Dans l'appli : Réglages (roue dentée), section Google Drive : colle l'adresse et la clé, puis **Connecter**.

Ensuite, dépose tes vidéos dans les quatre dossiers du Drive : elles apparaissent dans Banque, onglet À classer.

Après une modification de `Code.gs` : **Déployer**, puis **Gérer les déploiements**, crayon, Version : **Nouvelle version**. Jamais « Nouveau déploiement » (l'adresse changerait).

## Bon à savoir

- Quand une vidéo est classée, elle est rangée dans `Coaching / Domaine / Intention / Type / Technique`, renommée « Technique – Variante », et partagée en lecture « toute personne disposant du lien » pour pouvoir être lue dans l'appli (et plus tard par les élèves).
- Les données sont gardées sur le téléphone et dans le fichier `donnees-coaching.json` du dossier Drive.
