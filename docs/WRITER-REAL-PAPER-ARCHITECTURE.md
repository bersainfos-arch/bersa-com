# BERSA Writer — architecture du papier réel mobile

Statut : conception technique de référence pour la refonte du rendu paginé.  
Cible : BERSA Writer Android, avec comportement observable de WPS Office Android récent.  
Périmètre : BERSA Writer uniquement.

## 1. Références vérifiables et limite de la recherche WPS

La documentation officielle WPS décrit la vue Page comme une représentation du résultat imprimé, avec la taille de page, les marges, les en-têtes et pieds, les images et les colonnes. Elle documente séparément le réglage du format papier et celui des marges sur Android.

- WPS — Page View : https://help.wps.com/c/wps-docs-page-layout/2104742047877025794-wps-docs-page-view-feature-usage-guide
- WPS — Format papier Android : https://www.wps.ai/en-us/docs/wps-docs/page-layout/paper-size/android/faq/
- WPS — Marges Android : https://www.wps.ai/en-us/docs/wps-docs/document-collaboration/collaboration-page-margins/android/introduction/
- WPS — Licence : https://www.wps.com/eula/
- WPS — inventaire public des composants open source Android : https://privacy.wps.cn/policies/licenses/wps-office-android

La recherche n'a pas identifié de dépôt officiel publiant le moteur de composition des pages de WPS Android. L'inventaire des composants open source ne constitue pas le code source du moteur Writer. La licence WPS indique que le code source et la structure de certains modules sont des informations propriétaires. Il est donc interdit de prétendre copier un « code WPS officiel » qui n'est pas publiquement fourni.

Référence de code ouverte utilisable légalement comme étude d'architecture, sans la présenter comme du code WPS :
- LibreOffice Writer, moteur de mise en page : https://github.com/LibreOffice/core/tree/master/sw
- Documentation de son arbre de layout et des chaînes de frames master/follow : https://github.com/LibreOffice/core/blob/master/sw/README.md
- Exemple de gestion du document et des styles de page : https://github.com/LibreOffice/core/blob/master/sw/source/core/doc/doc.cxx

Le principe réutilisable de cette référence est la séparation entre le document logique et l'arbre de frames de mise en page, avec des frames de continuation lorsqu'un contenu traverse une page. Les sources doivent être étudiées et adaptées selon leur licence ; elles ne doivent pas être copiées aveuglément dans BERSA.

## 2. Anatomie obligatoire d'une feuille

Une feuille n'est validée que si toutes les couches suivantes sont présentes et coordonnées.

### A. Support physique
- format exact (A4, A5, Letter, Legal et formats déjà pris en charge) ;
- orientation portrait ou paysage ;
- largeur et hauteur physiques indépendantes du zoom du téléphone ;
- couleur de page, bordure éventuelle et quatre bords continus ;
- quatre coins visibles quand la feuille tient dans l'écran ;
- séparation entre feuilles et ombre d'affichage, qui appartiennent au bureau et non au document imprimé.

### B. Zone de composition
- marges haut, bas, gauche et droite ;
- reliure/gouttière et son côté ;
- zone imprimable calculée à partir du format et des marges ;
- colonnes, gouttière de colonnes et séparateur ;
- règles de section qui peuvent modifier format, orientation, marges ou colonnes à partir d'un point précis.

### C. Corps éditorial
- paragraphes, titres, styles, listes, tableaux et cellules ;
- images en ligne ou ancrées, formes, zones de texte et objets ;
- sauts de page et sauts de section manuels ;
- règles « conserver avec le suivant », « conserver les lignes ensemble », veuves et orphelines ;
- contenu qui continue sur la feuille suivante sans perte, duplication ou retour à la ligne artificiel.

### D. Zones de marge
- en-tête et pied de page réellement éditables ;
- distances depuis les bords haut et bas ;
- première page différente ;
- pages paires et impaires différentes ;
- alignement, champs et numérotation de page ;
- filigrane et éléments d'arrière-plan ;
- notes de bas de page ancrées à leur appel, dans la zone inférieure de la feuille concernée, avec séparateur, numérotation et réserve de hauteur avant la composition du corps.

Ces éléments ne doivent pas être dessinés comme une simple décoration superposée à un long document continu. Ils appartiennent au modèle de page et à son arbre de layout.

## 3. Source de vérité unique

La cible comporte quatre niveaux séparés, mais un seul plan de pagination partagé.

1. **Document logique** : contenu ProseMirror, marques, attributs, liens, signets, commentaires, révisions, notes, images, tableaux et ordre exact.
2. **Géométrie de section/page** : format, orientation, marges, gouttière, colonnes, en-tête/pied, couleur et règles de section.
3. **Plan de pagination déterministe** : fragments ordonnés, page d'affectation, coordonnées, hauteur consommée, réserves des notes, coupures manuelles et contraintes de conservation.
4. **Arbre de frames de rendu** : une frame physique par page ; chaque frame contient les fragments éditables affectés à cette page, plus ses propres zones d'en-tête, pied et notes.

Le zoom, l'échelle d'affichage, le centrage et la largeur du bureau sont des préférences de vue. Ils ne modifient jamais la géométrie documentaire.

Le même plan doit alimenter l'écran, l'aperçu multi-pages, l'impression et l'export PDF. Aucun de ces chemins ne doit recalculer indépendamment les numéros ou les coupures.

## 4. Règles de composition

- Mesurer les lignes réelles d'un paragraphe, pas seulement la hauteur totale de sa boîte.
- Un paragraphe peut être rendu en fragments de continuation sur plusieurs feuilles. Chaque fragment doit garder l'ordre, les marques et les attributs ; l'export doit reconstituer le paragraphe logique sans ajouter de paragraphe visible.
- Une rangée de tableau est indivisible par défaut ; les tableaux longs se poursuivent entre pages en répétant éventuellement l'en-tête selon les réglages.
- Une image, une forme ou une zone de texte indivisible est déplacée si elle ne tient pas ; elle n'est jamais tronquée silencieusement.
- Les notes de bas de page sont affectées après résolution de la position de leur appel ; leur hauteur est réservée à la page correspondante avant de finaliser la coupure.
- Les sauts manuels, sections continues et changements de page sont prioritaires sur les coupures automatiques.
- Une page vide n'est conservée que si une règle documentaire l'exige (saut forcé, section ou page intentionnellement vide).
- La composition est recalculée après modification du texte, des polices, des images, des tableaux, des marges, du format, des notes ou de la taille de la fenêtre.
- Le zoom et le redimensionnement de l'écran ne changent pas les coupures logiques ; ils ne font que transformer les coordonnées de rendu.

## 5. Constat sur l'implémentation actuelle

La branche de production possède déjà le nœud structurel `writerPage` et le document racine `doc(writerPage+)`. Elle possède aussi `AutoPages`, qui calcule les hauteurs et insère des widgets de décoration pour les coupures automatiques à l'intérieur d'une page structurelle. `WriterPaper` ajoute une couche de surfaces de page, et une autre couche pour les en-têtes, pieds et notes.

Cela signifie que les pages structurelles existent, mais que les continuations automatiques du corps ne sont pas encore des fragments de contenu placés dans une nouvelle frame éditable : le flux principal reste dans le même conteneur ProseMirror et les widgets matérialisent les coupures. La couche de surface DOM seule ne résout pas ce problème.

Il ne faut donc ni supprimer `AutoPages`, ni prétendre que les surfaces DOM ont achevé le papier réel. Une migration directe risquerait de casser le curseur, les sélections, les documents importés, les tableaux, les notes et l'historique.

## 6. Stratégie d'implémentation sans perte

### Phase 1 — modèle de fragments
- compléter les types de fragments pour paragraphes, lignes, rangées de tableau, images, formes, notes et sauts ;
- ajouter un identifiant stable de bloc source et des plages de positions ProseMirror ;
- vérifier que chaque caractère et chaque nœud source est couvert exactement une fois ;
- conserver marques, attributs, styles, liens, signets et identifiants d'objets ;
- définir la fusion inverse des continuations pour sauvegarde HTML/JSON et export DOCX.

### Phase 2 — moteur de layout et frames
- calculer un arbre de frames page/section à partir des mesures réelles ;
- placer les fragments dans la frame exacte ;
- donner à chaque frame ses zones de corps, en-tête, pied, notes et arrière-plan ;
- ne jamais créer un faux bloc blanc pour simuler une page ;
- garder une seule sélection logique et mapper chaque position ProseMirror à son fragment visuel.

### Phase 3 — prototype éditable isolé
- tester deux puis plusieurs pages dans un seul document ProseMirror ;
- tester frappe, retour arrière, suppression à cheval sur deux pages, collage multi-page, undo/redo, sélection et navigation du curseur ;
- tester un paragraphe traversant une page, un tableau multi-page, une image ancrée et une note ;
- tester l'ouverture puis la sauvegarde/réouverture d'anciens documents DOCX/HTML ;
- comparer le même document sur écrans 360, 390 et 430 px et à zooms différents.

### Phase 4 — unifier l'affichage et l'export
- faire consommer le même plan à l'écran, à l'aperçu, à l'impression et au PDF ;
- vérifier les pages blanches intentionnelles, sections, en-têtes/pieds alternés et numéros ;
- supprimer les anciens widgets de coupure uniquement après preuve d'équivalence et migration validée ;
- conserver une voie de repli non destructive tant que tous les documents historiques ne sont pas validés.

## 7. Tests de réception obligatoires

Aucun feu vert avant réussite de tous les cas :
- page unique vide et page avec contenu ;
- document de 2, 10, 45 et plusieurs centaines de pages ;
- paragraphe court, long et coupé au milieu d'une ligne ;
- titre avec conservation, listes et notes ;
- tableau qui traverse plusieurs pages et ligne plus haute que la zone disponible ;
- image en ligne, image flottante, forme et zone de texte ;
- en-tête/pied, première page différente, pages paires/impaires ;
- sauts manuels, section continue, changement d'orientation et de format ;
- document DOCX importé avec ses éléments d'origine ;
- sélection, curseur, saisie tactile, copier/coller et undo/redo ;
- export DOCX et PDF comparés à la même pagination ;
- test réel sur Android, pas seulement JSDOM.

## 8. Interdictions de validation

- Une surface blanche DOM seule n'est pas une page éditoriale complète.
- Un dégradé, pseudo-élément, widget ou grand espace blanc ne doit pas être présenté comme une feuille réelle.
- Un nombre de pages calculé sans fragments de contenu ne suffit pas.
- Une capture de test JSDOM ne prouve pas le rendu sur Android.
- Une ressemblance visuelle ne prouve pas la compatibilité WPS.
- Aucune fonctionnalité BERSA IA ou BERSA Micro ne fait partie de cette refonte.

## 9. Code source officiels examinés — 28 décembre 2026

Cette section consigne les fichiers réellement consultés, et non de simples liens vers des pages de présentation.

### ONLYOFFICE SDKJS — modèle de document paginé

Dépôt officiel : https://github.com/ONLYOFFICE/sdkjs

Fichiers examinés dans la branche `master` :

- `word/Editor/document/document-page.js` : objet page distinct avec largeur, hauteur, marges, limites, positions de début/fin, sections, colonnes, cadres et tables de flux.
- `word/Editor/document/document-page-section.js` : sections et colonnes propres à une page, bornes verticales et recalcul itératif de la limite inférieure.
- `word/Editor/sections/section-page.js` : dimensions de page, orientation, marges, gouttière, distances d'en-tête/pied et bordures physiques.
- `word/Editor/sections/document-sections.js` : association du contenu aux propriétés de section et aux en-têtes/pieds.
- `word/Editor/Layout/PrintView.js` : calcul de la zone éditable à partir du cadre de section, puis réduction de cette zone lorsque les lignes d'en-tête et de pied l'exigent.
- `word/Editor/Paragraph_Recalculate.js` : recalcul des paragraphes et gestion des paragraphes répartis sur plusieurs pages.

Constat technique : ONLYOFFICE ne représente pas une page par un simple rectangle blanc placé derrière un long flux. Il maintient un modèle de pages et de sections, des bornes de contenu et des informations de position, puis recalcule les paragraphes dans ce cadre. C'est la référence de code la plus proche du besoin d'un véritable éditeur de documents parmi les sources consultées.

Licence : les fichiers examinés portent l'en-tête AGPL-3.0. Cette licence doit être étudiée intégralement avant toute réutilisation de code. Pour BERSA, cette étude sert d'abord à reproduire les principes d'architecture dans une implémentation indépendante ; aucune copie de fichier ONLYOFFICE n'est ajoutée au dépôt.

Liens directs :
- https://github.com/ONLYOFFICE/sdkjs/blob/master/word/Editor/document/document-page.js
- https://github.com/ONLYOFFICE/sdkjs/blob/master/word/Editor/document/document-page-section.js
- https://github.com/ONLYOFFICE/sdkjs/blob/master/word/Editor/sections/section-page.js
- https://github.com/ONLYOFFICE/sdkjs/blob/master/word/Editor/sections/document-sections.js
- https://github.com/ONLYOFFICE/sdkjs/blob/master/word/Editor/Layout/PrintView.js
- https://github.com/ONLYOFFICE/sdkjs/blob/master/word/Editor/Paragraph_Recalculate.js

### Paged.js / Fragmentainers — algorithme de continuation

Dépôts officiels :
- https://github.com/pagedjs/pagedjs
- https://github.com/pagedjs/paged-layout
- https://github.com/pagedjs/fragmentainers

Les sources et documentations examinées décrivent une composition page par page : un jeton de coupure mémorise la position de reprise et le débordement ; la page suivante reprend à partir de ce jeton. Fragmentainers expose aussi des fragments de nœuds et des jetons de reprise pour poursuivre ou déplacer un nœud.

Cette mécanique est utile pour concevoir la continuité des paragraphes et les fragments de contenu. Elle ne constitue cependant pas à elle seule un éditeur tactile ProseMirror : sélection, transactions, curseur, fusion des fragments et undo/redo doivent rester sous le contrôle du modèle éditorial BERSA.

Références :
- https://github.com/pagedjs/paged-layout
- https://github.com/pagedjs/fragmentainers
- https://github.com/pagedjs/pagedjs/blob/main/README.md

### Décision d'architecture pour BERSA Writer

1. Conserver un document logique ProseMirror unique pour préserver les transactions et la sélection.
2. Faire évoluer le plan expérimental existant vers des tranches de contenu persistantes en mémoire, liées à des positions source exactes et à des identifiants stables.
3. Définir les frames physiques à partir des propriétés de page et de section, sur le modèle conceptuel observé dans ONLYOFFICE.
4. Utiliser un mécanisme explicite de jeton de continuation pour les paragraphes et les nœuds fractionnables ; les tableaux restent découpés par rangées, les objets atomiques sont déplacés ou signalés.
5. Ne remplacer les widgets `AutoPages` qu'après validation des correspondances position source/fragment, des sélections inter-pages, de la fusion inverse, des notes et de l'import/export.

Aucune de ces références ne prouve une équivalence WPS. Le moteur WPS Android n'a pas été publié dans l'inventaire des composants open source WPS consulté.
