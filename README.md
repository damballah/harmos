# Harmos

![Harmos](images/Harmos_miniature%20_horizontale.png)

Harmos (du grec ancien ἁρμός, « jointure » ou « assemblage ») désigne le point où les éléments s'emboîtent et s'articulent harmonieusement. Un nom qui reflète l'objectif de l'outil : relier vos notes, vos tâches et vos connaissances en un espace unique et cohérent. 

**local et open-source** (licence MIT), il tourne sur votre ordinateur, s'utilise dans le navigateur, et range toutes les données dans des dossiers lisibles. Rien n'est envoyé sur Internet.

Conceptualisé par **Damballah** — [github.com/damballah](https://github.com/damballah), réalisé avec **Claude Opus 5.5**
Site web : [damballah.github.io/harmos](https://damballah.github.io/harmos)

Le titre affiché en haut du logiciel (« Mes tâches », par exemple) se choisit au premier lancement.

## Lancer

1. Installer **Python 3.12 ou plus récent** (https://www.python.org/downloads/). Sous Windows, cochez « Add python.exe to PATH ».
2. Double-cliquer sur **`lancer.bat`** (Windows), ou lancer `./lancer.sh` (macOS / Linux). En ligne de commande, depuis le dossier d'Harmos : **`python harmos.py`** (Windows : `py harmos.py` ; Linux : `python3 harmos.py`).
3. Le navigateur s'ouvre sur `http://127.0.0.1:8765`. Fermer la fenêtre noire (ou Ctrl+C) arrête le logiciel.

### Harmos.exe (Windows, sans Python ni fenêtre noire)

- **`construire-exe.bat`** fabrique `dist\Harmos\Harmos.exe` avec PyInstaller (il faut Internet la première fois, pour installer PyInstaller). Le dossier `dist\Harmos` se copie ensuite tel quel sur un PC sans Python ; les données sont créées à côté de `Harmos.exe`.
- `Harmos.exe` (ou `Harmos.pyw`, son point d'entrée) fait comme `lancer.bat` — serveur local + navigateur par défaut — mais sans fenêtre noire. Il s'arrête tout seul une dizaine de secondes après la fermeture du dernier onglet d'Harmos (le chrono en cours est mis en pause). Le relancer pendant qu'il tourne rouvre simplement un onglet.
- **`construire-installateur.bat`** (après `construire-exe.bat`) : fabrique `dist\Harmos-windows.zip` (le dossier Harmos.exe à décompresser) et, si [Inno Setup 6](https://jrsoftware.org/isdl.php) est installé, `dist\Harmos-setup.exe`, un installateur en 6 langues. Il installe Harmos pour l'utilisateur dans `%LOCALAPPDATA%\Programs\Harmos` (sans droits administrateur, dans un dossier où Harmos peut écrire ses données), crée les raccourcis du menu Démarrer et, au choix, du Bureau ; la désinstallation laisse les données.
- **`creer-raccourci.bat`** : raccourci « Harmos » avec son icône sur le Bureau et dans le menu Démarrer (vers `Harmos.exe` s'il est là, sinon `Harmos.pyw`).

Aucune bibliothèque à installer : le serveur n'utilise que la bibliothèque standard de Python.

Options : `python harmos.py --port 9000 --no-browser` (`--port` passe avant le port choisi dans Paramètres › Port).

### Fenêtre de commande (Windows)

Paramètres › Général › « Afficher la fenêtre de commande » (activé par défaut). Désactivé, Harmos se relance aussitôt sans la fenêtre noire (avec `pythonw`), et fera de même aux lancements suivants par `lancer.bat` ou `harmos.py`. Sans fenêtre, il n'y a plus de Ctrl+C : Harmos s'arrête tout seul une dizaine de secondes après la fermeture du dernier onglet (le chrono en cours est mis en pause). L'option n'apparaît pas sous macOS / Linux, ni avec `Harmos.pyw` / `Harmos.exe`, qui n'ont jamais de fenêtre.

### Port

Harmos fonctionne uniquement sur ce PC (adresse 127.0.0.1). Paramètres › Port permet de changer le port (8765 par défaut) : le changement est immédiat, sans relancer, et conservé pour les lancements suivants. L'option `--port` du lancement passe avant ce réglage.

## Arborescence

```
Harmos/
├── harmos.py          point d'entrée : python harmos.py
├── server.py          serveur local
├── backup.py          sauvegarde et restauration
├── testdata.py        générateur de données de test (provisoire)
├── preview.py         aperçu des documents Word, Excel, PowerPoint, texte (sans dépendance)
├── docexport.py       export PDF / Word / texte, livre du wiki
├── docimages.py       lecture des images PNG, JPEG, GIF pour les exports
├── app/               interface (HTML, CSS, JavaScript)
├── Tasks/             un dossier par tâche : Tasks/T-0001/task.json
├── Archives/          tâches archivées (même format, déplacées ici)
├── Notes/             une fiche par note : Notes/N-0001.json
├── Files/             fichiers joints, un sous-dossier par catégorie : Files/Specs/plan.pdf
├── MyKBase/           le wiki : un sous-dossier par onglet (K-001/), une fiche par article
├── Languages/         fichiers de langue (fr, en, es, de, it, pt…)
├── Backups/           copies de sécurité créées automatiquement avant chaque restauration
├── config.json        réglages (créé au premier lancement)
└── pipelines.json     vos pipelines personnalisés
```

## Ajouter une langue

Copier `Languages/en.json`, le renommer avec le code de la langue (`nl.json`, `ja.json`…), traduire les valeurs et changer `_meta.name`. La langue apparaît aussitôt dans les paramètres. Les clés absentes retombent sur l'anglais.

## Étape 1

- Tâches : titre et description courte obligatoires, description longue, difficulté sur 5 (icône au choix), référence avec lien optionnel qui s'ouvre dans un nouvel onglet.
- Dupliquer, archiver, désarchiver, supprimer, copier le texte dans le presse-papier.
- Chrono par tâche (lecture / pause), temps cumulé et sessions enregistrées pour les futurs rapports.
- Liste avec recherche, filtres (pipeline, étape, difficulté) et tris.
- Pipelines : pipeline de base non supprimable (Analyse, En cours, Tests, Livraison), création, duplication, renommage, étapes colorées réordonnables, pipeline par défaut.
- Kanban animé par glisser-déposer.
- 20 thèmes : 10 palettes aux couleurs du logo, chacune en version sombre et claire ; 6 langues, détection automatique de la langue, écran de premier lancement.
- Raccourcis : `N` nouvelle tâche · `Ctrl+Entrée` enregistrer · `Échap` fermer.

## Étape 2

- **Notes** : libres ou liées à une ou plusieurs tâches, enregistrement automatique, filtre par tâche.
- **MyKBase** : onglets colorés façon OneNote (nom, couleur, ordre), articles, onglets et articles privés (ils seront exclus des exports et du partage). Un article peut être lié à des tâches, des notes et des fichiers, et déplacé d'un onglet à l'autre.
- **Fichiers** : ajout de plusieurs fichiers à la fois (bouton ou glisser-déposer), catégorie obligatoire = sous-dossier de `Files`, renommage et suppression des catégories, changement de catégorie, nombre d'éléments qui utilisent chaque fichier.
- **Liens partout** : fichiers joints aux tâches, notes et articles ; lien cliquable vers un fichier inséré dans le texte (trombone de la barre d'outils). Renommer une catégorie ou déplacer un fichier met tous les liens à jour.
- **Éditeur Markdown** pour les descriptions longues, les notes et les articles : gras, italique, titres, listes, listes à cocher, code, citations, liens, aperçu. Écrire `T-0001`, `N-0001` ou `A-0001` crée un lien vers la tâche, la note ou l'article.
- **Compteurs** sur chaque tâche : notes, articles et fichiers liés. Section « Éléments liés » dans la fiche de la tâche.
- Bouton **copier** sur les notes et les articles ; Notes, MyKBase et Fichiers peuvent être l'onglet d'ouverture.
- Raccourcis : `1` à `6` pour les onglets, `Ctrl+B` / `Ctrl+I` dans l'éditeur.

Sécurité : les fichiers HTML ou SVG ajoutés s'ouvrent dans un bac à sable, sans pouvoir exécuter de script ni dialoguer avec le logiciel.

## Version 0.3 (retours sur l'étape 2)

- Date et heure de création affichées sur chaque tâche (déjà enregistrées, comme chaque changement d'étape et chaque session de chrono).
- Kanban : la carte déplacée part bien de sa position.
- Compteurs des tâches cliquables : liste avec recherche, onglets du wiki et catégories de fichiers en arborescence, liaison/déliaison en un clic.
- Insertion d'un fichier dans un texte : image affichée (taille réglable à la souris dans l'aperçu) ou étiquette. Un clic ouvre la fenêtre d'aperçu interne :
  images (copier l'image), PDF, Word, Excel, PowerPoint (fermer seulement), texte et CSV (copier le texte). Les autres fichiers s'ouvrent avec le programme du système (confirmation pour les programmes exécutables).
- Contrôle des liens au lancement : un fichier supprimé ou déplacé à la main dans `Files` est signalé (fenêtre au démarrage, indicateur rouge en haut, étiquette rouge dans les textes).
- Les anciens formats binaires (.doc, .xls, .ppt) et OpenDocument s'ouvrent avec le programme du système.

## Version 0.4

- Visionneuse d'image : un clic agrandit à l'endroit visé, on glisse ensuite l'image dans tous les sens ; boutons « Nouvel onglet » et « Télécharger ». Bouton « Télécharger » pour tous les fichiers (visionneuse et onglet Fichiers).
- Insertion de plusieurs fichiers à la fois dans les tâches, notes et articles (une étiquette par fichier, affichage ou étiquette pour chaque image).
- Historique des étapes en bas de chaque tâche : date de chaque passage, durée passée dans chaque étape, archivages.
- Catégories et onglets fermés par défaut dans les listes de choix ; croix d'effacement dans toutes les barres de recherche.
- Paramètres → Sauvegarde : archive .zip des données et/ou des fichiers, restauration (avec copie de sécurité automatique dans `Backups`).
- Paramètres → Apparence : bords arrondis ou carrés.

## Version 0.5

- Contrôle des liens vers les fichiers en continu, sans coût : le serveur calcule une empreinte du dossier `Files` (dates des dossiers, moins d'une milliseconde) ; le contrôle complet ne se refait que si elle change. Vérification au retour sur la fenêtre et toutes les 45 secondes quand l'onglet est visible ; nouveaux liens corrompus signalés par une notification et l'indicateur rouge, sans interrompre le travail.
- MyKBase : recherche globale dans tous les onglets (sans tenir compte des accents ni des majuscules), résultats avec leur onglet et un extrait surligné.
- Pipelines : étapes déplaçables par glisser-déposer (poignée à gauche), en plus des flèches.

## Version 0.5.2

- Cadre des compteurs : titre « Articles » ; la case lie ou délie, le reste de la ligne ouvre la note, l'article ou le fichier.
- Paramètres → Apparence : 11 motifs de fond (aucun, points, pois décalés, quadrillage, plan d'architecte, lignes, diagonales, croisillons, damier, écailles, ondes, zigzag) en trois intensités, aux couleurs du thème.

## Version 0.6

- Sauvegarde : le détail des données incluses est affiché (tâches, archives, notes, MyKBase avec onglets et articles, privés compris, pipelines, paramètres).

## Version 0.7 — Rapports et résumés

- **Rapports → Tableau de bord** : indicateurs clés avec évolution par rapport à la période précédente, faits marquants rédigés automatiquement, et 9 graphiques (temps passé, tâches créées et terminées, répartition par étape, durée moyenne par étape, tâches les plus prenantes, grands thèmes tirés des descriptions courtes « Thème : détail », difficulté, notes et articles, calendrier d'activité). Plages prédéfinies ou dates personnalisées, regroupement par jour, semaine, mois, trimestre ou année, filtre par pipeline.
- **Exports** : PDF (via l'impression), rapport HTML autonome, image PNG de chaque graphique, données CSV regroupées dans un .zip (périodes, tâches, étapes, thèmes, sessions de chrono), et **mode présentation** plein écran.
- **Rapports → Résumés** : rédaction automatique d'un résumé du jour, de la semaine, du mois, du trimestre ou de l'année (vue d'ensemble, avancement, temps passé, points d'attention, documentation, conclusion et priorité suggérée), avec « Autre formulation », copie, export Markdown, texte, HTML et PDF. Le moteur de rédaction est local (aucune IA externe) et écrit dans les 6 langues du logiciel ; les modèles de phrases sont dans `app/nlg-langs.js`.
- **DONNÉES DE TEST** (bouton provisoire en haut à droite) : génère tâches, notes, articles, images et documents réalistes, les supprime d'un clic, ou remplace toutes les données (copie de sécurité automatique dans `Backups`).

## Version 0.7.x

- Export **PowerPoint** (.pptx) du tableau de bord et des résumés, textes modifiables (`pptxgen.py`, sans dépendance).
- **Clôture des tâches** : bouton ■ sur la dernière étape ; la fin d'une tâche (rapports, résumés) est le moment de sa clôture. Bouton « Rouvrir ».
- Fenêtre des tâches centrée, liste des tâches ouverte sur le pipeline par défaut, corrections diverses.

## Version 0.8 — Productivité

- **Échéances** et vue **Calendrier** (mois, glisser-déposer pour changer une échéance, double-clic pour créer une tâche à une date, colonne « Sans échéance »).
- **Estimations et calibrage** : estimation de durée sur chaque tâche, avancement temps passé / estimé, correction proposée d'après l'historique (par difficulté et par thème), graphique « Estimations » et fait marquant dans les rapports.
- **Stand-up automatique** (Rapports → Stand-up) : Hier / Aujourd'hui / Points bloquants, copie, Markdown, texte.
- **Chrono intelligent** (Paramètres → Chrono) : détection des absences (inactivité du système : Windows et macOS ; Linux avec `xprintidle`) et de la mise en veille, avec proposition de retirer ce temps ; rappel quand aucun chrono ne tourne ; **mode Pomodoro** réglable (durées, pause auto du chrono, son, notifications).
- **Recherche dans le contenu des fichiers** : Word, Excel, PowerPoint, OpenDocument, PDF simples, texte, CSV, Markdown, HTML (`textindex.py`, cache `.fileindex.json` mis à jour seulement pour les fichiers modifiés).
- **Palette de commandes** (Ctrl+K) : tout trouver (tâches, archives, notes, articles, fichiers et leur contenu) et tout faire au clavier ; Ctrl+Entrée lance ou arrête le chrono d'une tâche.
- **Carte des connaissances** : graphe des liens déclarés et des références citées (T-0001, N-0002, A-0003, liens vers les fichiers), filtres, recherche, détails et voisins ; section **« Cité dans »** dans les articles du wiki.

## Version 0.8.1 — Carte en 3D

- La carte des connaissances s'affiche en **3D** (moteur maison sur canvas, sans bibliothèque) : rotation, déplacement, zoom vers le pointeur, vol vers un élément au clic, rotation automatique ; grille polaire, halos, particules le long des liens, HUD (cap, inclinaison, zoom, cible). Le mode **2D** reste disponible.

## Version 0.8.2 / 0.8.3

- Échéance dépassée signalée dans la fiche de la tâche (bandeau et indication sous le champ).
- Calendrier : un clic sur « N en retard » liste les tâches en retard.
- Carte 3D épurée (sans étoiles ni ligne de balayage).
- **Export PDF, Word (.docx) ou texte** d'une tâche (fiche, liste des tâches, archives), d'une note et d'un article du wiki (`docexport.py`, sans dépendance). Les articles privés ne sont jamais exportés.

## Version 0.8.4 → 0.8.7

- Carte lisible sur les thèmes clairs ; icône d'export dans la fiche des tâches.
- Rapports : barre d'export identique en Tableau de bord, Résumés et Stand-up (Copier, PDF, DOCX, PPTX, HTML, MD, TXT ; + CSV).
- Articles privés exclus des rapports.
- Stand-up daté ; « hier » = dernier jour où il s'est passé quelque chose.
- Fiche de tâche : « Temps travaillé » (sessions de chrono par jour) et « Dernière activité ».
- Carte : bouton plein écran, rotation continue, Échap pour revenir.

## Version 0.8.8 — Paramètres › Tâches (lot 1)

- Création : difficulté, échéance (dans N jours) et estimation par défaut, estimation pré-remplie avec la durée habituelle, champs obligatoires (échéance, estimation, référence), modèle de description longue.
- Échéances et suivi : seuil « bientôt », tolérance avant « en retard », seuils de stagnation (stand-up et rapports), jours travaillés.
- Liste : tri par défaut, tâches clôturées affichées ou masquées (liste et Kanban), affichage compact.
- Confirmations : suppression, archivage, clôture.
- Valeurs par défaut = comportement d'origine.

## Version 0.9.0 — Paramètres › Tâches (lot 2)

- Un seul chrono à la fois (inchangé, par choix).
- Le chrono s'arrête quand une tâche change d'étape, et un bandeau propose aussitôt de le relancer (réglable).
- Clôture automatique en arrivant sur la dernière étape (désactivée par défaut).
- Archivage automatique des tâches clôturées depuis N jours (0 = jamais).

## Version 0.9.5

- Carte 3D : à chaque arrivée d'une particule sur un élément, son contenu apparaît brièvement en texte flottant (sans cadre), plusieurs à la fois, puis s'efface. Case « Aperçus » pour les désactiver ; rien de privé n'est montré.

## Version 0.9.8 — Effets de la carte 3D

- Bloc « Effets » dépliable sous CIBLE, une case par effet (mémorisée) : chrono en direct (battement de cœur), halos d'échéance, étincelles de dépassement, supernovas à la clôture, ondes au clic, constellations de recherche, traînées, galaxies (amas par pipeline / onglet / dossier), profondeur de champ, son.
- « Visite guidée » : la caméra vole d'élément en élément ; tout geste de l'utilisateur l'arrête.
- « Remonter le temps » : frise en bas de l'écran (glisser ou lecture) qui fait apparaître les éléments dans l'ordre de leur création.
- MyKBase : le bouton « + » d'ajout d'onglet est séparé du bouton d'options de l'onglet actif.

## Version 0.9.9

- Calendrier : jusqu'à 10 tâches affichées par jour, puis un lien « + x autres » qui ouvre la liste complète du jour.

## Version 0.9.10

- Carte 3D : cocher « Galaxies » ne fait plus sortir du plein écran ; les éléments glissent en douceur vers leur nouvelle place.

## Version 0.10.0 — Livre du wiki et dossier d'une tâche

- MyKBase : bouton « livre » (à gauche de la recherche) → tout le wiki en un seul livre, PDF ou Word. Couverture, table des matières paginée (cliquable dans le PDF, signets du lecteur PDF), un chapitre par onglet, articles par ordre alphabétique. Onglets et articles privés exclus (vérifié par le serveur, qui relit lui-même le texte des articles).
- Tâche : menu d'export → « Dossier complet (.zip) » : fiche de la tâche en PDF, notes et articles liés en PDF (privé exclu), copies des fichiers liés ou cités dans les textes, et un Sommaire.html cliquable. Ce n'est pas une sauvegarde : rien ne se restaure à partir de ce dossier.
- Les exports PDF et Word affichent maintenant les images insérées dans les textes (PNG, JPEG ; GIF dans Word seulement).
- Nouveau module `docimages.py` (lecture des images, bibliothèque standard seule).

## Version 0.10.1

- L'onglet « Carte » passe en dernière position (touche 9).

## Version 0.10.2

- MyKBase : dans la fenêtre d'onglet, les boutons « Annuler » et « Valider » sont décalés de 5 px vers le bas.

## Version 0.10.3

- Carte : la case « Aperçus » est décochée par défaut.

## Version 0.10.4

- MyKBase : bouton « Tout exporter » avec libellé. Nouvelle option « Tous les articles (.zip) » : un PDF par article, un dossier par onglet (numérotés dans l'ordre des onglets), les fichiers cités et un Sommaire.html. Privé exclu (vérifié par le serveur).
- Carte 3D : « Réorganiser » propose une nouvelle disposition à chaque clic, animée, aussi en mode Galaxies, sans recharger la vue.

## Version 0.10.5

- MyKBase : le bouton d'export du wiki s'appelle « Tout exporter ».

## Version 0.10.6

- Notes et articles : l'état « Modifié… / Enregistré » n'apparaît que pendant un enregistrement ; « Enregistré » s'efface 2,5 s après, s'il n'y a pas d'autre modification.

## Version 0.10.7

- Carte 3D : l'option « Son » est retirée.

## Version 0.10.8

- Carte 3D : « Remonter le temps » ramène la vue d'ensemble de départ (centrée, dézoomée) à l'ouverture et à chaque lecture depuis le début ; la visite guidée en cours s'arrête.

## Version 0.10.9

- Carte 3D : en ouvrant « Remonter le temps » (et à chaque lecture depuis le début), la fiche de droite se ferme, la cible est relâchée, les aperçus et ondes en cours sont effacés : l'animation repart de zéro.

## Version 0.10.10

- MyKBase : dans la fenêtre d'onglet, « Annuler » et « Valider » sont maintenant à 10 px du cadre « Onglet privé ».

## Version 0.11.0 — Nouveaux thèmes

- Les 12 anciens thèmes sont remplacés par 10 palettes tirées du logo (Bleu et or, Nuit et cuivre, Sapin et laiton, Terre cuite, Violet et menthe, Ardoise et corail, Lagon et soleil, Bordeaux et poudre, Noir et or, Inversé), chacune en version sombre et claire : 20 thèmes. Contrastes vérifiés (texte, texte secondaire, boutons).
- Chaque carte de thème montre le sceau du logo aux couleurs de la palette.
- La carte 3D prend les couleurs du thème : fond, quadrillage, liens, liens « cité dans », sélection, HUD, fiche latérale, frise du temps.
- Un ancien thème enregistré est remplacé automatiquement par le plus proche des nouveaux.
- Nouvelles variables CSS par thème : `--accent2`, `--logo-disc`, `--logo-line`, `--logo-joint`, `--map-*`.

## Version 0.11.1

- Carte 3D, « Remonter le temps » : bouton de lecture en boucle (pause d'1,4 s sur l'image finale, puis on recommence ; choix mémorisé).
- Bouton d'export vidéo MP4 : enregistre une lecture complète (vue d'ensemble, date en grand, barre de progression), jusqu'à 1920 px de large. Chrome et Edge enregistrent directement en MP4 ; sinon la vidéo WebM est convertie en MP4 par le serveur si ffmpeg est installé, ou gardée en WebM. Un second clic annule l'enregistrement.

## Version 0.12.0 — Le logo

- Nouveau logo : un h minuscule tracé comme une piste de circuit imprimé, dans un sceau. Pastilles « Tropiques » : article (jaune), note (fuchsia), tâche au centre (menthe), fichiers (cyan), jambe gauche (mangue).
- Le sceau prend l'une de dix couleurs (bleu roi, bleu électrique, anthracite, aubergine, émeraude, pétrole, bordeaux, chocolat, bleu-gris, minuit violet) selon le thème choisi ; un fin anneau clair apparaît quand le sceau se fondrait dans le fond.
- Le logo apparaît en haut à gauche de l'écran (à gauche du bouton +), dans Paramètres → À propos, sur les cartes de thème, et en haut à gauche des vidéos de « Remonter le temps » (à la place du texte).
- En dessous de 32 px, dessin simplifié (pistes plus épaisses, sans la dérivation de la note).

## Version 0.13.0 — Harmos

- Le programme s'appelle désormais **Harmos** : titre de la fenêtre, À propos, noms des fichiers exportés, documents Word, PDF et PowerPoint, sauvegardes (les sauvegardes faites sous l'ancien nom restent restaurables).
- Paramètres → À propos : le logo, le nom, le concepteur (Damballah, avec le lien github.com/damballah) et le site web damballah.github.io/harmos.
- Un clic sur le logo en haut à gauche ouvre le site web dans un nouvel onglet.
- Le logo apparaît dans les rapports exportés : en haut à droite en HTML et PDF, en haut de la première page en Word, en grand sur la diapositive de titre et en petit sur les autres en PowerPoint.

## Version 0.13.2

- À propos : les termes de la licence MIT, résumés en petit (12 px) dans la langue de l'interface, suivis du texte officiel complet (en anglais, le seul qui fait foi) dans un encadré compact de 11,5 px qui défile, lu dans le fichier LICENSE.
- À propos : le raccourci des onglets indique « 1 à 9 » (il y a neuf onglets).
- À propos : « Conceptualisé par Damballah » et « Réalisé avec Claude Opus 5.5 ».

## Version 0.14.0

- Préparation d'Harmos.exe : `construire-exe.bat` (PyInstaller), point d'entrée `Harmos.pyw` sans console, `creer-raccourci.bat`, icône `harmos.ico` ; favicon au logo d'Harmos.
- Calendrier : affiche par défaut le pipeline marqué « par défaut » (« Tous les pipelines » reste au choix).
- Menu au clavier : les chiffres 1 à 9 et les flèches ← → passent d'un onglet à l'autre et le cadre de sélection suit ; plus de curseur de texte dans les libellés du menu.

## Version 0.14.1

- Écran de bienvenue (premier lancement) : le logo d'Harmos remplace l'ancien logo de TaskDesk.

## Version 0.14.2

- Retour au lancement dans le navigateur : plus de fenêtre d'application Edge/Chrome. `Harmos.pyw` / `Harmos.exe` ouvrent le navigateur par défaut, sans console, et s'arrêtent à la fermeture du dernier onglet.

## Version 0.15.1 — Port

- Paramètres › Port : choix du port (1024 à 65535), appliqué à chaud ; la page suit Harmos sur son nouveau port. Harmos reste uniquement local (127.0.0.1).

## Version 0.15.2

- Nouveau point d'entrée `harmos.py` : on lance Harmos avec `python harmos.py` (lancer.bat et lancer.sh l'utilisent).

## Version 0.15.3 → 0.15.5

- À propos : essais d'ordre et de disposition ; retour à l'ordre d'origine (« Conceptualisé par », « Réalisé avec », « Site web », chacun sur sa ligne).

## Version 0.16.0 — Fenêtre de commande

- Paramètres › Général : afficher ou masquer la fenêtre de commande (Windows ; visible par défaut). Le changement est immédiat : Harmos se relance dans l'autre mode sur le même port et la page se recharge. Masqué, il s'arrête à la fermeture du dernier onglet.

## Version 0.16.1

- Paramètres › Général : cadre de l'option « fenêtre de commande » avec la même marge en haut et en bas.

## Version 0.16.2

- Logo des documents exportés en haut à gauche, sur sa propre ligne au-dessus du titre (HTML, PDF, Word) ; dans les diapositives PowerPoint, à gauche du titre, qui se décale pour lui laisser la place. Il ne chevauche plus rien.

## Version 0.17.0

- Tableau de bord : bouton « Agrandir » sur chaque graphique. Le graphique s'envole de sa place et se centre, agrandi, sur un fond flouté ; il revient à sa place avec la croix, Échap ou un clic à côté. L'export PNG reste disponible en grand.

## Version 0.17.1

- Graphique agrandi : il prend presque tout l'écran (jusqu'à 94 % de la largeur, limité par la hauteur), et le logiciel derrière est nettement flouté et assombri.

## Version 0.17.2 — bêta

- Harmos passe officiellement en bêta : mention « bêta » à côté du numéro de version dans Paramètres › À propos.

## Version 0.17.3

- Harmos.exe porte ses informations de version (Propriétés › Détails) : version avec la mention « bêta » (et le drapeau « préliminaire » de Windows), copyright « © Damballah Oueddo · Licence MIT », site damballah.github.io/harmos en société. Générées par `outils/version_exe.py` à partir de la version de `server.py` ; vider `STATUT` dans ce fichier pour la version 1.0.

## Version 0.17.4

- Copyright de Harmos.exe : « © Damballah Oueddo ».

## Version 0.17.5

- Installateur Windows : `construire-installateur.bat` + `outils/installateur.iss` (Inno Setup 6) produisent `Harmos-setup.exe` et `Harmos-windows.zip`, sans jamais y inclure de données personnelles.

## Version 0.17.6

- `construire-exe.bat` construit Harmos.exe dans un environnement Python isolé (`.venv-build`, créé au premier lancement) où seul PyInstaller est installé : aucun paquet installé par ailleurs sur le PC ne peut apparaître dans le journal de compilation ni se retrouver dans l'exécutable.

## Version 0.17.7

- `construire-installateur.bat` trouve Inno Setup quelle que soit sa version ou son dossier (registre Windows, dossiers « Inno Setup * », PATH) via `outils/trouver-iscc.ps1` ; on peut aussi indiquer le chemin avec `set ISCC=…\ISCC.exe`.

## Version 0.17.8

- Sans fenêtre de commande (Harmos.exe, Harmos.pyw, option masquée), Harmos s'arrête environ 10 secondes après la fermeture du dernier onglet, au lieu de 30. Les onglets se signalent toutes les 4 secondes, pour qu'un onglet encore ouvert empêche l'arrêt.

## Version 0.17.9

- Version minimale de Python indiquée partout : 3.12 (celle avec laquelle Harmos est développé et testé).

## Étapes suivantes

3. Exports `.zip` (tâche avec ses notes, fichiers et articles liés ; notes, articles, onglets, wiki entier ; contenu privé exclu).
4. Finitions : plus de langues, accessibilité, tests multi-plateformes.
