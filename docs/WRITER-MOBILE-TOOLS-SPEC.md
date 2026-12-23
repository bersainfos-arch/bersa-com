# BERSA Writer — spécification des outils mobiles indépendants

Statut : conception et validation isolées avant intégration.
Branche cible : `icon-512.png`.
Périmètre : BERSA Writer uniquement.

## Principes non négociables

- Construire les interactions dans des modules isolés, sans modifier le document actif tant que le prototype n'a pas passé ses tests.
- Garder le document ProseMirror/Tiptap comme source de vérité ; les poignées et commandes sont des couches d'interface, jamais des éléments enregistrés dans le document.
- Toutes les coordonnées d'interface sont mesurées dans le même repère visuel (viewport), puis converties si une transaction documentaire l'exige.
- Les commandes tactiles ont une cible suffisamment grande, mais leurs traits visuels restent fins.
- Aucun calcul de position ne doit supposer une largeur de page fixe ou un zoom égal à 100 %.
- Chaque action doit être annulable par Undo/Redo et ne doit ni perdre ni dupliquer le contenu.
- Les essais doivent couvrir écran étroit, zoom, défilement, clavier ouvert, sélection/désélection et rotation portrait/paysage.

## Références de comportement consultées

- Microsoft Word mobile : sélection des colonnes par une poignée au-dessus de la colonne, des lignes par une poignée à gauche ; le signe plus sur ces poignées ajoute rapidement une colonne ou une ligne. Les commandes de tableau permettent aussi insertion avant/après et suppression de ligne/colonne/tableau.
- Microsoft Word mobile : les poignées tactiles servent au redimensionnement des lignes, colonnes et du tableau.
- WPS Writer Android : les outils image couvrent rognage, rotation, remplacement, suppression, habillage du texte, édition et enregistrement.
- WPS Writer : insertion de tableau par grille ou dimensions précises ; réglages de mise en page pour la distance des en-têtes et pieds de page.
- Ces références décrivent les comportements attendus ; aucune source de code propriétaire WPS/Word n'est copiée.

## Module A — BERSA Image (prototype indépendant)

### États
- idle : aucune image sélectionnée.
- selected : image sélectionnée, cadre de sélection et poignées de taille visibles.
- crop : cadre intérieur de rognage actif ; poignées de rognage distinctes des poignées de redimensionnement.
- transform : rotation et redimensionnement.
- committing : application atomique du changement.
- error : source non décodable, canvas interdit par CORS ou dimensions invalides ; l'original reste intact.

### Interactions attendues
- Le cadre de sélection utilise un contour discret, sans grandes bandes blanches.
- Le rognage affiche un cadre intérieur avec 8 poignées (4 coins + 4 milieux) et un masque léger sur les zones retirées.
- Le redimensionnement utilise des poignées distinctes ; il conserve le ratio par défaut et propose une modification libre si explicitement choisie.
- Rotation par incréments de 90° et rotation libre si l'interface le permet.
- Le rognage doit être réversible : conserver l'original et les paramètres de rognage dans les attributs, ne pas remplacer irréversiblement la source au premier pointerup.
- Le résultat visuel doit rester fidèle après sauvegarde, rechargement, export DOCX/PDF et impression.
- Les gestes utilisent Pointer Events, pointer capture, touch-action adapté et gestion pointercancel.

### Tests obligatoires
- Les 8 poignées restent alignées au cadre après scroll et zoom.
- Les zones tactiles ne débordent pas des limites de l'image ou du viewport.
- Rognage horizontal/vertical, limites minimales, annulation et Undo/Redo.
- Image distante avec CORS refusé : aucune perte de l'original.
- Rotation suivie de rognage, rognage suivi de rotation.
- Export et rechargement conservent crop/rotation.

## Module B — BERSA Tableau (prototype indépendant)

### Sélection et commandes
- Une poignée de sélection du tableau se place à l'intersection supérieure gauche.
- Une poignée de sélection par colonne se place au-dessus de chaque colonne ; une poignée par ligne se place à gauche de chaque ligne.
- Un bouton + attaché à la poignée de colonne insère une colonne adjacente ; un bouton + attaché à la poignée de ligne insère une ligne adjacente.
- Les commandes de suppression sont accessibles après sélection de ligne/colonne, sans encombrer chaque bord en permanence.
- Les actions d'insertion proposent avant/après ; les actions de suppression distinguent ligne, colonne et tableau.
- Les poignées de redimensionnement des colonnes/lignes sont séparées des commandes d'insertion/suppression.
- Les overlays suivent les cellules réelles et non le wrapper extensible de la table.
- Sur écran étroit, les commandes se repositionnent pour rester dans le viewport sans recouvrir les cellules actives.

### Tests obligatoires
- Tables 1x1, 2x2, 5 colonnes, nombreuses lignes, cellules fusionnées si supportées.
- Insertion/suppression avant et après la cellule active.
- Focus conservé dans une cellule cohérente après modification.
- Undo/Redo, contenu des cellules préservé.
- Zoom, scroll horizontal du wrapper, clavier ouvert, rotation écran.
- Export/rechargement et impression sans poignée ni overlay imprimé.

## Module C — BERSA Notes et pied de page

- Le marqueur de note est un vrai exposant typographique ; le texte de note suit sur la même ligne, sans baseline artificiellement commune.
- Présentation cible : `¹Dieudonné Djoma…` (le numéro est un exposant, le texte reste à sa hauteur normale).
- Le numéro de page est un champ distinct du texte libre de pied de page, avec alignement gauche/centre/droite indépendant.
- Les notes restent dans la zone de bas de page et ne chevauchent jamais le corps, l'en-tête ou le pied.
- Les mesures tiennent compte des retours à la ligne, du zoom et des polices réellement rendues.
- Tests : note courte/longue, deux notes, plusieurs pages, première page différente, changement de police, export/print.

## Module D — BERSA Papier et pagination

- Distinguer hauteur physique de la feuille, zoom visuel, marges imprimables et espace de séparation entre feuilles.
- Le corps du texte ne doit pas laisser un vide arbitraire avant le pied de page : il utilise la zone disponible réelle, tout en respectant la marge inférieure configurée.
- Les pages restent au format choisi (A4/A5/paysage) ; ne pas réduire la hauteur de la feuille pour masquer un défaut de pagination.
- En-tête, corps, notes et pied ont des bandes mesurées séparément.
- Aucun texte ne peut être masqué sous les bandes d'en-tête/pied ou sortir du papier.
- Tests : document court/long, paragraphe continu, image, tableau, note, zoom mobile, impression/PDF.

## Audit du code existant — risques à traiter dans les prototypes

- Le composant actuel `WriterPaperControls` ne dessine que quatre poignées d'image, confond cadre de sélection et rognage, et applique le rognage via `clip-path` puis tente de remplacer la source par Canvas au relâchement. Un refus CORS laisse un état visuel différent du résultat exporté : ce chemin doit être remplacé par un modèle réversible.
- Les commandes de tableau actuelles sont deux paires de boutons génériques, pas des poignées attachées à chaque ligne/colonne. Leur géométrie est calculée autour du rectangle global ; cela ne reproduit pas le comportement Word mobile.
- `WriterPaper` mesure déjà les hauteurs des bandes de marge, mais le placement des notes et le calcul des pages reposent encore sur des hypothèses de pas de page et doivent être validés contre les dimensions réellement rendues.
- `styles.css` contient plusieurs règles successives de géométrie et de pagination. Ne pas ajouter de nouvelle règle générale avant d'avoir identifié la règle gagnante dans la cascade et testé ses effets sur A4/A5/paysage.

## Portes de validation avant intégration

1. Prototype isolé et tests unitaires verts.
2. Tests d'interaction tactile automatisés (Playwright ou environnement navigateur du projet).
3. Vérification visuelle aux largeurs mobiles, zooms et orientations.
4. Tests de conservation du document, Undo/Redo et export.
5. Intégration derrière une activation contrôlée, sans migration destructive.
6. Comparaison avant/après sur un document témoin contenant texte, image, tableau, note, en-tête et pied de page.

Aucun module n'est déclaré prêt sur la seule base de son apparence. Le feu vert final exige toutes les portes ci-dessus.
