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


## 8. Recherche de code officiel — moteur de fragmentation

Recherche vérifiée le 28 décembre 2026. Cette section distingue les sources officielles consultées des choix d'intégration propres à BERSA.

### 8.1 Paged.js Fragmentainers — candidat principal pour un prototype isolé

Dépôt officiel : https://github.com/pagedjs/fragmentainers  
Fichier officiel de paquet : https://github.com/pagedjs/fragmentainers/blob/main/package.json  
Version observée : `@pagedjs/fragmentainers 0.0.22`  
Licence déclarée dans le paquet et le dépôt : MIT.

API publique observée dans `src/index.js` :
- `Fragmenter`, `LayoutPassLimitError`
- `FragmentationContext`
- `ConstraintSpace`
- `BlockBreakToken`
- `PageResolver` et `RegionResolver`
- `LayoutHandler` et `HandlerList`
- `SourceStamps`

Le README officiel indique que le moteur accepte un `DocumentFragment` ou un élément DOM cloné, des feuilles de style et des contraintes de largeur/hauteur. Il expose aussi un point de reprise `continuation: { fragmentainerIndex, blockOffset }`. Le moteur peut précharger polices et images avant la mesure. Ses tests utilisent Playwright et des comparaisons visuelles pixel par pixel.

**Décision d'intégration :** retenir Fragmentainers comme candidat de moteur pour un prototype de pagination isolé, pas comme remplacement immédiat de l'éditeur. Son entrée est du DOM et ses sorties sont des fragments DOM ; il ne connaît pas directement les transactions, les sélections ni les positions ProseMirror de BERSA. L'intégration éditoriale exige donc un adaptateur qui conserve une correspondance stable entre chaque fragment rendu et ses plages source ProseMirror. Sans cette correspondance, la frappe, le collage, la sélection et l'annulation pourraient viser le mauvais contenu.

### 8.2 Paged.js / paged-layout — modèle de coupure et de reprise

Dépôt officiel : https://github.com/pagedjs/paged-layout  
README : https://github.com/pagedjs/paged-layout

La documentation décrit une composition page par page : une instance de layout reçoit les limites de la page, renvoie un `BreakToken` contenant la position et le débordement, puis la page suivante reprend à partir de ce token. La licence indiquée dans le README est MIT.

Cette approche confirme le principe à adopter dans BERSA : une coupure doit être un état de reprise précis, pas seulement une hauteur blanche injectée dans le flux.

### 8.3 ONLYOFFICE SDKJS — référence de structure documentaire, sous réserve de licence

Dépôt officiel : https://github.com/ONLYOFFICE/sdkjs  
La licence affichée par le dépôt est AGPL-3.0. Son architecture de pages et de sections est utile à étudier, mais aucun fichier ne doit être copié dans BERSA sans analyse juridique et technique de la licence et de ses obligations.

### 8.4 LibreOffice Writer — référence du moteur de traitement de texte

Dépôt officiel : https://github.com/LibreOffice/core/tree/master/sw  
README du module Writer : https://github.com/LibreOffice/core/blob/master/sw/README.md

Le README distingue le cœur Writer (modèle du document, layout et API) des filtres d'import/export. C'est une référence d'architecture pour préserver la séparation entre contenu logique, composition des pages et compatibilité DOCX/ODF.

### 8.5 Confrontation avec le code BERSA actuellement présent

Audit du code de la branche de production :
- `src/lib/editor-pagination.ts` : `AutoPages` mesure le contenu du document structurel et insère des widgets de séparation dans le flux ProseMirror. Les paragraphes sont parfois séparés par un widget au niveau d'une position de texte ; le contenu n'est pas rendu comme une suite de fragments éditoriaux autonomes.
- `src/components/WriterPaper.tsx` : reconstruit les pages visuelles à partir des nœuds structurels et des marqueurs de coupure ; la couche des marges (en-têtes, pieds, notes et numéros) reste distincte.
- `src/lib/writer-dom-pagination.ts` : mesure les lignes et les rangées, puis tente de résoudre leurs plages source avec `posAtCoords` et `posAtDOM`. Une mesure inconnue ou une couverture textuelle incomplète doit bloquer le rendu expérimental.
- `src/lib/writer-pagination.ts` : calcule et valide un plan pur de fragments.
- `src/lib/writer-pagination-runtime.ts` : assemble mesure et plan, mais son résultat n'est pas encore la source de vérité du rendu de production.

Le problème n'est donc pas uniquement une feuille CSS superposée. La pagination automatique, les surfaces physiques, les marges et l'export doivent converger vers un seul plan.

### 8.6 Plan d'intégration retenu

1. Conserver l'éditeur et les documents existants sans migration destructive.
2. Ajouter un prototype de composition hors du flux éditorial actif, alimenté par une copie de mesure du contenu.
3. Évaluer Fragmentainers sur des cas réels : paragraphes longs, titres liés, listes, tableaux multi-pages, images, notes et sauts de section.
4. Enregistrer pour chaque fragment son identifiant source stable et sa plage ProseMirror ; refuser le rendu si une plage est absente, dupliquée, inversée ou perdue.
5. Comparer les coupures du prototype à celles d'AutoPages sur des documents de test et plusieurs largeurs mobiles.
6. Tester le pont d'édition : curseur, sélection traversante, saisie, suppression, collage, undo/redo et round-trip HTML/JSON/DOCX.
7. Ne basculer l'affichage principal vers le nouveau moteur qu'après validation complète. Retirer les widgets historiques seulement après preuve d'équivalence.

**Limite importante :** la bibliothèque officielle est une base de fragmentation DOM, pas un éditeur Word prêt à l'emploi. L'ajouter comme dépendance sans construire le pont ProseMirror ne corrigerait pas à elle seule le papier et pourrait introduire une seconde pagination concurrente. Aucune dépendance n'est ajoutée à la production à ce stade.
