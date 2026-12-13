# Coaching – Les Gaulois MMA

Appli web (PWA) de Saïkou, coach de MMA, pour préparer ses cours : banque de techniques avec vidéos Google Drive, exercices, échauffements, thèmes, planning de la semaine par discipline, générateur de séances, séances libres, historique. Nom de l'appli : « Coaching » (modifiable dans les Réglages). Pour lui d'abord ; partage aux élèves prévu plus tard.

## Comment travailler avec Saïkou

- **Publier sans qu'il ait à le demander.** Il parle normalement, sans jamais parler de branches ni de GitHub. Une modif terminée et testée va directement sur `main` (en ligne tout de suite). Seule exception : un changement qui bouleverse beaucoup de choses (refonte d'un écran, suppression de données) : poser d'abord une question courte.
- **Apprendre ses règles tout seul.** Quand il donne une préférence qui vaut pour la suite (« toujours », « jamais », ou une correction répétée), l'ajouter aussitôt ici, dans la bonne section, et le mentionner en une ligne. Il ne doit jamais répéter une règle.
- Débutant en code (5/10, quasi jamais de Terminal). Toujours en français, simple, franc, direct, sans jargon. Ne jamais dire qu'une chose marche sans l'avoir testée ; dire ce qui n'a pas été vérifié.
- Il veut que Claude prenne des initiatives et le guide (« tu as parfois plus la vision que moi ») : décider et recommander plutôt que lui faire choisir. Son niveau d'exigence : « super pro ».
- Fichiers à lui donner (script `Code.gs`, etc.) : toujours les envoyer directement dans la conversation (SendUserFile), jamais un lien GitHub ou raw : les liens s'ouvrent dans son navigateur, les fichiers dans Claude.
- Pas de fin de message en « dis-moi si… » sauf décision vraiment nécessaire de sa part.
- Propositions de design : de vraies mises en page différentes, pas le même écran recoloré.
- Quand il demande d'autres propositions (logo, design) : chaque nouvelle série explore des idées qui n'ont rien à voir avec les précédentes, pour qu'il puisse juste dire « on garde cette tendance » ou « autre chose ». Pistes de logo : https://claude.ai/artifact/NBUx3qnyuwDeKyHTMAWgzr. Logo validé : « La cage et le seau » (série 8) : grillage, boudin, serviette à rayures, seau, sur fond bleu nuit #062E6F ; fichiers `icon-cage-180/192/512.png`.

## Règles produit

- Style : applis Google (Material), sombre par défaut, clair automatiquement selon le réglage de l'iPhone. Accent bleu (#A8C7FA en sombre, #0B57D0 en clair), police Roboto. Épuré, uniforme, premium. Pas de jaune (règle propre à Prépa Physique). Jamais d'emojis. Pas de texte d'explication dans l'appli. Orthographe et majuscules parfaites.
- Cette appli sert de modèle pour le futur style commun à toutes ses applis.
- Gestes iPhone partout : appui long = vibration + menu (Renommer / Modifier / Déplacer / Supprimer) ; glisser vers la gauche = supprimer (avec Annuler) ; poignée = glisser pour réordonner. Tous les noms (onglets compris) sont modifiables dans l'appli.
- La mise en page ne doit jamais sauter.
- Navigation : quatre onglets en bas, Semaine, Banque, Historique, Réglages (la roue est tout à droite, après Historique ; pas de roue en haut de l'écran). « À classer » n'est pas un onglet : on y va par la puce « À classer » en haut de Banque › Techniques (page avec retour).
- Arbre des techniques : Domaine › Intention › Type › Technique. Domaines : Striking MMA, Lutte MMA, Grappling MMA (ground and pound et scramble compris), Shootboxing. Intentions : Attaque, Défense, Contre, Principes (théorie et séquences de combat, avec ses propres types). Types de départ choisis par Claude (`TREE` dans `index.html`), il les modifiera. Grappling : chaque variante a une Position (Debout, Garde, 100 kg, Tortue…) et un Côté (Au-dessus / En dessous), avec un écran par position. Le 4e niveau est le nom de la technique (ex. Anaconda choke) ; les vidéos dedans sont des variantes. Même nom de technique dans plusieurs intentions = page « Famille » automatique.
- Au classement, la liste « Technique » propose les noms connus du type (catalogue `AUTO.known` : toutes les soumissions, les gestes de lutte… plus les techniques déjà créées sous ce type, toutes intentions), puis « Nouvelle technique… ». Un nom créé une fois est proposé ensuite partout.
- Noms de techniques : toujours « Triangle » (jamais Sankaku-jime) et « Bras-tête » (jamais Kata-gatame).
- Ses vidéos ont 2 ans : il revoit et reclasse tout lui-même. Rien n'est classé à sa place ; l'appli propose (formulaire pré-rempli), il valide, corrige ou supprime, vidéo par vidéo (revue enchaînée : Supprimer / Passer / Classer).
- Une vidéo qui sert à deux endroits est rangée une seule fois dans le Drive et affichée ailleurs avec « Aussi dans » (c'est ce qu'il faisait avec des alias Mac).
- Technique ≠ exercice : la technique est le geste ; l'exercice la met en application. Échauffements et thèmes : écrits, sans vidéo, reliés ou non (échauffement → techniques, thème → exercices).
- Liens entre techniques : Défense, Contre, Plan B, visibles des deux côtés.
- Armes (Striking) : Poings → Boxe anglaise, Kick, Striking MMA ; Pieds-poings → Kick, Striking MMA ; Spécifique MMA → Striking MMA.
- Catégories de séance : MMA (pioche uniquement dans Shootboxing), Striking MMA, Lutte MMA, Grappling MMA. Planning : lundi Striking, mardi Lutte, jeudi MMA, vendredi Grappling, samedi Sparring (déroulé fixe, pas de séance générée).
- **C'est lui qui décide** : une technique reste en cours dans sa discipline jusqu'à ce qu'il appuie sur « Nouvelle technique » (affichage « Semaine N », sans total). La séance affiche toutes les variantes et tous les exercices reliés ; il choisit lui-même chaque semaine. Le générateur propose seulement : une technique (d'abord celles pas vues depuis longtemps), un échauffement, un thème.
- Séances libres (cours privé, autre club) : générées au hasard, ne touchent jamais le planning ni les techniques en cours, rangées à part dans l'Historique.
- Pas de niveaux (débutant, etc.) pour l'instant, ni de groupes d'élèves.
- Toujours connecté : à l'ouverture, l'appli affiche tout de suite la dernière liste de vidéos gardée sur le téléphone (`ac-drive`) et se met à jour en arrière-plan, sans écran de chargement.
- Gratuit uniquement.
- **Le Drive doit toujours être propre** : pas de dossiers inutiles ni en double, pas de fichiers système, pas de doublons, pas de gigas pour rien. Tout ce qu'il change dans l'appli se répercute dans le Drive. Le dossier « Coaching/À classer » est le dossier d'arrivée de ses vidéos brutes ; il n'est jamais supprimé.

## Technique

- `index.html` : toute l'appli, JS vanilla sans build. Routage par hash (`#/semaine`, `#/seance/<catId>`, `#/libre`, `#/banque/<onglet>/…`, `#/tech/<id>`, `#/historique/<onglet>`, `#/reglages`, `#/recherche`). `render()` appelle les fonctions `v*`. Actions dans `ACT`, déclenchées par `data-act`. Appui long : `data-lp="kind:id"`. Balayage : `data-sw`. Réordonner : `data-sort` + `data-drag`. Feuilles du bas : `openSheet()`.
- Données : objet `D` dans `localStorage` (`ac-data`) et sur le serveur. Connexion (adresse + clé) dans `ac-conn`, propre à chaque appareil.
- `APP_V` : à changer à chaque mise en ligne (les téléphones se rechargent quand il change). Remplacement de texte exact, jamais de `sed` à base de regex.
- `Code.gs` : serveur Apps Script autonome (script.google.com). Dossier Drive « Coaching », fichier `donnees-coaching.json`, clé dans les propriétés du script. Actions `load` (données + liste des vidéos avec leur chemin) et `save` (données + vidéos à ranger). Les vidéos sont partagées « toute personne disposant du lien » pour être lues dans l'appli installée (sinon l'iPhone ne les lit pas) : au rangement, et à la première ouverture d'une vidéo dans l'appli (action `share`, serveur v3). Lecteur : par défaut le lecteur Drive en iframe (le lien direct drive.usercontent ne se lit pas sur iPhone). Avec une « Clé de lecture vidéo » (clé API Google, `CONN.vkey`, Réglages), balise vidéo native lue via l'API Drive (`googleapis.com/drive/v3/files/ID?alt=media&key=`), et retour au lecteur Drive si Google refuse le fichier (`vidFail`). Sous chaque lecteur : « Plein écran » (plein écran natif de l'iPhone, sinon fenêtre noire plein écran `#fs` avec fermeture en haut à gauche) et « Ouvrir dans Drive ». Les feuilles du bas se ferment en glissant vers le bas (`dragToClose`).
- Drive en miroir : l'appli envoie les déplacements et les mises à la corbeille (`pendingMoves`, `D.trashQ`) ; une vidéo déplacée à la main dans le Drive est reprise au chargement suivant (`applyDriveFiles`). À chaque chargement, le serveur supprime les fichiers système du Mac et les dossiers vides. Les vidéos non classées vont dans « À classer » (`D.parked`, ancien chemin gardé dans `D.hints`).
- Propositions : `AUTO.guess` devine la place d'une vidéo d'après son nom et son ancien dossier ; sert seulement à pré-remplir le formulaire Classer. L'écran `#/banque/auto` (« Nettoyer le Drive ») regroupe tout dans « À classer » et met doublons et raccourcis Mac à la corbeille, sans rien classer. Tester avec la vraie liste de fichiers avant de changer les règles.
- Lecture en petites demandes (l'iPhone abandonne les demandes longues : « Load failed ») : `data` (données + id du dossier), puis `list` un dossier à la fois, 4 en parallèle (`walkDrive`), puis `prune` pour les dossiers vides. Rangement par lots de 25 vidéos, 40 s maximum par envoi. Jamais une demande qui parcourt tout le Drive d'un coup.
- Modifier une vidéo : sous chaque lecteur, « Photos » (téléchargement via l'API Drive puis feuille de partage iOS › Enregistrer la vidéo) et « Remplacer » (choix dans la photothèque, envoi direct dans le bon dossier du Drive, l'ancienne part à la corbeille, la nouvelle prend sa place partout). Jeton temporaire donné par le serveur (action `token`, `ScriptApp.getOAuthToken()`), jamais gardé sur le téléphone. Il retouche dans Photos (couper, recadrer) : pas de montage dans l'appli.
- « À classer » : recherche par nom et tri Récents (par défaut, groupé Aujourd'hui / Hier / Cette semaine / Ce mois-ci / par mois), Anciens, Nom, Dossier (`ac-insort`). La revue enchaînée suit le tri choisi. Date = date d'ajout dans le Drive (`at`, serveur v6).
- `Code.gs` répond `v: 6` (v3 = action `share`, v4 = `data`/`list`/`prune`, v5 = `token`, v6 = date `at` des vidéos) ; avec un ancien serveur, l'appli retombe sur `load`. L'appli n'envoie corbeille et « À classer » qu'à un serveur v2 (un ancien serveur renommerait les fichiers).
- Vérifier la syntaxe avant chaque push (extraire le script, `node --check`) et tester les parcours dans Playwright.

## Mise en ligne

- Dépôt `saikoubrisse/coaching`, branche `main`, publié par GitHub Pages : https://saikoubrisse.github.io/Coaching/ (avec un C majuscule : le dépôt s’appelle « Coaching » et l’adresse respecte les majuscules)
- Après une modif de `Code.gs`, c'est Saïkou qui redéploie (Gérer les déploiements, crayon, Nouvelle version ; jamais Nouveau déploiement).
