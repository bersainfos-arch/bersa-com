# Référentiel LibreOffice — BERSA Writer

Dernière vérification : 2 janvier 2027  
Dépôt de référence : https://github.com/LibreOffice/core  
Révision consultée : `bb3a37665b1fbd7fb10d5082c46b532bf33e605a`

## Règle obligatoire avant toute fonctionnalité

Avant de créer ou modifier une fonctionnalité documentaire de BERSA Writer, examiner le code source LibreOffice correspondant, ses tests de conformité et les formats standards concernés. Identifier le comportement attendu, les structures source et les cas limites. Adapter le mécanisme à l'architecture BERSA, puis ajouter des tests génériques. Les exemples de documents ne servent qu'à la validation, jamais à déclencher du code spécial.

## Références étudiées pour la lecture et la mise en page

- `sw/source/writerfilter/ooxml/OOXMLDocumentImpl.cxx` : intégration du modèle OOXML et des sous-structures documentaires.
- `sw/source/writerfilter/dmapper/DomainMapper.cxx` : importation OOXML et propriétés documentaires. L'en-tête de ce fichier indique MPL 2.0 et inclut également un avis Apache 2.0 pour des contributions incorporées.
- `sw/qa/core/header_footer/HeaderFooterTest.cxx` : tests de conformité des en-têtes/pieds de page, première page et variantes paires/impaires.
- `sw/qa/extras/ooxmlimport/ooxmlimport2.cxx` : tests d'importation OOXML.
- `sw/qa/extras/ooxmlexport/ooxmlexport4.cxx` : tests de conservation des marges miroir et des propriétés de mise en page.
- `sw/source/filter/ww8/ww8par6.cxx` : `wwSectionManager::SetNumberingType` applique le format de numérotation au descripteur de page de la section ; `CreateSep` traite les propriétés de section séparément. Cette lecture a guidé le correctif de numérotation sectionnelle.
- `sw/source/filter/ww8/ww8par2.cxx` : `Read_Footnote` / `End_Footnote` rattachent l'appel dans le flux principal au contenu de note importé, en conservant le contexte de lecture et l'identité de l'ancre.
- `sw/qa/filter/ww8/ww8.cxx` : `testFloattableFootnote` vérifie qu'une note située dans un tableau flottant n'est pas perdue ; `test3Endnotes` vérifie que toutes les notes de fin sont réellement mises en page. Ces tests montrent qu'une note doit être traitée comme un élément de mise en page associé à son ancre, et non comme du texte détaché en fin de document.
- `xmloff/source/text/txtparai.cxx` : l'importeur ODF route `text:note` vers `XMLFootnoteImportContext`, sauf dans les cadres où les notes ne sont pas insérées.
- `xmloff/source/text/XMLFootnoteImportContext.cxx` et `XMLFootnoteBodyImportContext.cxx` : l'appel est inséré à la position courante, le contexte de curseur est sauvegardé/restauré et le corps est importé comme du texte de note distinct.
- `sw/qa/extras/odfimport/odfimport.cxx` : `testTdf163974` vérifie qu'une note imbriquée non prise en charge ne fait pas échouer l'import ; BERSA ignore également ce balisage imbriqué au lieu de le transformer en deuxième appel.

## Adaptation BERSA réalisée dans cette étape

Dans `src/lib/document-reader-paper.ts`, le lecteur conserve les réglages de page reçus séparément du HTML, puis reconstruit les zones de marge après la pagination physique. Il applique les variantes de première page et de pages paires/impaires, les distances d'en-tête/pied et les numéros de page.
Une régression a ensuite été identifiée : l'import héritait à tort `w:pgNumType/@w:start` d'une section précédente, tandis que le lecteur ajoutait l'index global à chaque valeur de départ. Le correctif conserve l'identité de section sur les feuilles, n'hérite plus du redémarrage absent, continue la numérotation entre sections par défaut et ne la redémarre qu'à la première feuille d'une section qui définit explicitement `w:start`. La parité des en-têtes/pieds suit le numéro de page calculé. Les sections de même géométrie ne sont plus fusionnées pendant la repagination si leur identité diffère.

Le lecteur statique n'affichait auparavant que l'appel superscripté : le contenu de la note restait dans `data-note` / `data-note-content` et n'était jamais rendu dans la feuille physique. L'adaptation ajoute une zone de notes propre à chaque feuille, reconstruit les paragraphes et marques sûres depuis le modèle structuré, et réserve leur hauteur dans la limite inférieure du corps avant de décider si un bloc tient sur la page. Ainsi, les notes suivent la page de leur ancre au lieu d'être regroupées à la fin du document. Le calcul tient compte du zoom mobile sans appliquer deux fois le facteur d'échelle.
Le lecteur donne aussi une cible d'ancre à chaque entrée de note afin que les liens de renvoi aboutissent à la note correspondante. Pour les ODT, `readOdtHtml` convertit désormais les `text:note` de classe `footnote` en véritables appels `sup.footnote-ref`, extrait le corps en paragraphes structurés avec les marques de texte usuelles et laisse le contenu de note hors du flux principal. Les notes imbriquées sont ignorées conformément au comportement de compatibilité documenté par LibreOffice.

Cette implémentation est une adaptation TypeScript du comportement documentaire observé, et non une copie littérale du code C++ de LibreOffice.

## Licences et provenance

Le fait qu'un dépôt soit public n'annule pas ses licences. Avant toute reprise littérale, vérifier le fichier concerné, son en-tête de licence, les avis de copyright, les notices et les obligations de redistribution. Conserver les attributions requises et isoler/documenter tout code repris. Une adaptation de comportement ou une réécriture indépendante doit également conserver une référence technique claire.

## Périmètre

Ce référentiel concerne exclusivement BERSA Writer. Il impose des fonctionnalités génériques, fondées sur les formats et réutilisables par tous les documents. Il n'autorise aucun traitement personnalisé d'un fichier ou d'un auteur et ne modifie ni BERSA IA ni BERSA Micro.


## Livraison notes de bas de page — 2 janvier 2027

La révision de compatibilité a identifié deux pertes de restitution :
- le lecteur papier statique conservait l'appel superscripté, mais ne matérialisait pas le corps de la note dans la feuille ;
- l'import ODT parcourait `text:note` comme un élément inline ordinaire, ce qui pouvait mêler la citation et le corps de note au texte courant.

L'adaptation BERSA crée désormais les appels `footnote` à partir des éléments ODF `text:note` de classe `footnote`, conserve les paragraphes et marques textuelles prises en charge, garde le corps hors du flux principal et ignore les notes imbriquées non interprétées par LibreOffice. Le lecteur reconstruit ensuite la zone de note au bas de la page qui porte l'ancre, réserve sa hauteur avant la pagination et rétablit la cible du lien de renvoi. Le script JavaScript injecté est contrôlé syntaxiquement par le test du lecteur.

Références LibreOffice vérifiées pour cette livraison :
- `xmloff/source/text/txtparai.cxx` et `XMLFootnoteImportContext.cxx` : routage de `text:note`, insertion de l'ancre et restauration du contexte de curseur ;
- `XMLFootnoteBodyImportContext.cxx` : import du corps comme contenu de note distinct ;
- `sw/qa/extras/odfimport/odfimport.cxx`, test `testTdf163974` : traitement des notes imbriquées non prises en charge ;
- `sw/source/filter/ww8/ww8par2.cxx` : distinction entre l'appel de note et le contenu importé.

Validation isolée du commit `c4910caa12d395cf7692f3583e00c585c361b587` :
- vérification TypeScript : réussie ;
- tests Writer : réussis, y compris les tests du lecteur papier et l'import ODT de note riche ;
- build de production : réussi.
Cette validation a été exécutée en mode manuel et n'a pas, à elle seule, déclenché de publication Cloudflare. La publication doit être confirmée par le workflow déclenché par le commit de livraison.


## Notes de fin ODT — 2 janvier 2027

La source LibreOffice a été examinée avant l'adaptation :
- `xmloff/source/text/XMLFootnoteImportContext.cxx` : le contexte commun distingue `text:note-class="endnote"` via le jeton `XML_ENDNOTE` de la classe footnote ; l'ancre et le contenu restent un objet de note, sans confondre leur destination de mise en page.
- `xmloff/source/text/XMLFootnoteBodyImportContext.cxx` : le corps de note est importé dans un contexte distinct.
- `xmloff/source/text/XMLFootnoteConfigurationImportContext.cxx` : les configurations footnote/endnote sont séparées, y compris leur position de fin de document.
- Guide Writer : les footnotes se placent en bas de la page de leur appel, tandis que les endnotes sont collectées à la fin du document.

BERSA distingue les deux classes lors de la lecture ODT. Les appels de notes de fin restent dans le flux principal, leurs corps riches sont regroupés dans une section de fin distincte et chaque note possède une cible et un renvoi vers son appel. Les notes imbriquées restent ignorées dans les deux contextes pour respecter le comportement de compatibilité documenté. Aucune copie littérale de code LibreOffice n'a été reprise ; l'adaptation est indépendante et documentée.


## Continuation des notes longues — 2 janvier 2027

La consultation préalable du moteur de mise en page LibreOffice a été étendue aux fichiers :
- `sw/source/core/inc/ftnfrm.hxx` : `SwFootnoteFrame` conserve les pointeurs `mpFollow` et `mpMaster`. Le commentaire de classe précise qu'un cadre de note peut être fractionné et continuer sur une autre page. `SwFootnoteContFrame::AppendChained` et `PrependChained` exposent la création des liens de continuation.
- `sw/source/core/layout/ftnfrm.cxx` : `AddChained` crée le cadre suivant et répare les liens maître/suivant des cadres voisins ; le code de mise en page déplace ensuite les cadres vers les conteneurs de note des pages/colonnes.
- `sw/qa/filter/ww8/ww8.cxx`, test `testFloattableFootnote` : une note dans un tableau flottant doit rester présente après import.

L'adaptation TypeScript de BERSA dans `src/lib/document-reader-paper.ts` réserve désormais une hauteur maximale mesurée pour la zone de notes de chaque feuille. Après la pagination du corps, elle découpe les notes riches aux frontières de texte en utilisant des plages DOM, ce qui conserve les éléments et marques inline. Le premier fragment conserve l'identifiant de destination ; les fragments suivants conservent l'identité logique de la note, affichent un indicateur « suite » et sont placés dans des cadres de continuation sur des feuilles insérées immédiatement après la feuille source. Les numéros de page et les en-têtes/pieds sont recalculés après insertion. Un caractère ou objet impossible à fractionner est conservé plutôt que supprimé.

Les tests ajoutés vérifient la présence du mécanisme de fractionnement, la conservation de l'identité et la compilation syntaxique du script de pagination. Ils ne remplacent pas encore un test de rendu avec moteur de navigateur réel : le découpage dépend des mesures DOM et doit être validé sur Chrome Android ainsi que sur des notes de plusieurs pages, des tableaux flottants et des sections mixtes.

Aucun code C++ de LibreOffice n'a été copié littéralement. Les fichiers consultés portent une licence MPL 2.0 et un avis Apache 2.0 incorporé ; l'implémentation BERSA est une adaptation indépendante du comportement, avec provenance documentée.


## Correction de sécurité de la continuation — 2 janvier 2027

La seconde revue du code a identifié qu'insérer une zone de continuation dans une page déjà composée, sans relancer sa pagination du corps, pouvait faire chevaucher les notes et le texte. Cette première stratégie a donc été remplacée.

La version corrigée n'ajoute une continuation à une feuille existante que dans la hauteur de zone de notes effectivement réservée lors de la pagination initiale. Si cette place est absente ou insuffisante, le reste de la note est conservé dans une feuille de continuation dédiée, placée à la fin de la section concernée, plutôt que de recouvrir le corps ou d'être coupé. Les marges sont recalculées à partir de chaque page et de sa section, et les pages ajoutées reçoivent une numérotation/en-tête recalculés.

Cette mesure est un garde-fou contre le chevauchement et la perte de texte ; elle ne prétend pas encore reproduire complètement le comportement LibreOffice où les cadres maître/suivant partagent les pages de contenu suivantes tout en réduisant dynamiquement leur zone de corps. Cette intégration exige encore une vraie passe de re-pagination du corps et des essais de rendu réels. Le comportement des notes longues ne doit donc pas être déclaré finalisé à ce stade.


## Chaînage explicite maître/suivant — 2 janvier 2027

Nouvelle comparaison directe avec `SwFootnoteContFrame::AddChained` dans `sw/source/core/layout/ftnfrm.cxx`. LibreOffice crée un nouveau cadre avec la même référence et le même attribut de note, puis répare les deux côtés de la chaîne : ancien maître → nouveau suivant, nouveau suivant → ancien maître ; si un cadre suivant existait déjà, il est reconnecté au nouveau cadre. Le code de `SwFootnoteBossFrame::SetFootnoteDeadLine` et `GetVarSpace` détermine en parallèle la place disponible dans le corps et la limite du cadre de note.

BERSA matérialise maintenant cette chaîne dans le DOM : chaque fragment possède un identifiant propre, un identifiant de note maître, un index de fragment et, sauf le dernier, l'identifiant de son fragment suivant. La continuation conserve la référence logique d'origine, mais ne duplique pas son ancre de renvoi. Les tests couvrent deux notes longues concurrentes, leur texte riche intégral, l'unicité des identifiants et la continuité des liens maître/suivant.

Il s'agit d'une adaptation du modèle de chaînage, et non d'une copie de la classe C++ : le cadre LibreOffice dépend de l'arbre de mise en page Writer, de ses conteneurs de page/colonne, de ses unités Twips et de son moteur de flux. Importer les dossiers C++ entiers dans l'application TypeScript/Cloudflare ne produirait pas un moteur exécutable. La réutilisation littérale de fichiers C++ reste possible seulement dans un composant compilé compatible, avec notices MPL 2.0/Apache 2.0 et chaîne de compilation adaptée.


## Ancres de notes atomiques pendant la coupure du corps — 2 janvier 2027

Revue croisée de `SwFootnoteContFrame::AddChained`, `SwFootnoteBossFrame::SetFootnoteDeadLine` et `SwFootnoteBossFrame::GetVarSpace` dans `sw/source/core/layout/ftnfrm.cxx`, de la structure maître/suivant dans `sw/source/core/inc/ftnfrm.hxx`, et du test `testFloattableFootnote` dans `sw/qa/filter/ww8/ww8.cxx`.

Défaut ciblé dans le lecteur BERSA : `splitBlock` utilisait `Range.cloneContents()` sans protéger les références de notes. Si la coupure tombait dans le texte du superscript, le DOM pouvait cloner l'ancre, son identifiant et son contenu de note dans les deux fragments. Cela risquait de créer deux renvois vers une même note ou une note reconstruite en double.

Correction : une référence `sup.footnote-ref` est désormais atomique pour la pagination du corps. Si un paragraphe contient une référence de note, BERSA déplace le paragraphe entier vers la feuille suivante au lieu de le couper à l'intérieur de cette ancre. Cela privilégie l'intégrité des références et du contenu importé ; un paragraphe exceptionnellement plus haut que la zone disponible reste un cas à traiter par un moteur de lignes/blocs plus avancé.

Le test de fidélité des notes vérifie maintenant explicitement cette protection. Il s'agit d'une adaptation de comportement, pas d'une copie du moteur C++ LibreOffice. La gestion complète des cadres de notes, de leurs hauteurs variables et des tableaux flottants exige encore un moteur de layout plus complet.


## Notes DOCX dans les tableaux flottants — 2 janvier 2027

Consultation du test LibreOffice `testFloattableFootnote` dans `sw/qa/filter/ww8/ww8.cxx` : le test vérifie qu'un document contenant un tableau flottant et une note à l'intérieur conserve à la fois le cadre flottant et l'entrée dans l'index des notes après import.

Ajout d'un test d'import DOCX BERSA construit avec une référence `w:footnoteReference` à l'intérieur d'une cellule de tableau portée par un ancrage flottant OOXML. Il vérifie que la note est rattachée à la bonne cellule, que son identifiant OOXML est conservé et qu'un seul appel de note est créé. Ce test protège le parcours complet du rapprochement des paragraphes OOXML vers le HTML importé, et non seulement le rendu final du lecteur.


## Pont LibreOfficeKit WASM — 2 janvier 2027

Nouvelle vérification de `include/LibreOfficeKit/LibreOfficeKit.h` et `include/LibreOfficeKit/LibreOfficeKitEnums.h` sur la révision upstream consultée. Le rendu en tuiles (`paintTile`), les rectangles de pages Writer (`getPartPageRectangles`), les dimensions (`getDocumentSize`), les callbacks, les événements clavier/souris et les commandes UNO sont exposés dans la partie conditionnelle `LOK_USE_UNSTABLE_API` / `LIBO_INTERNAL_ONLY` de l'API C. Ils doivent être compilés explicitement et versionnés avec le runtime ; il serait incorrect de les déclarer disponibles dans toute distribution LibreOfficeKit.

Les enums officiels consultés donnent les valeurs clavier key input/up 0/1 et souris down/up/move 0/1/2. Les dimensions LOK sont exprimées en Twips. La sauvegarde `saveAs` et le chargement `documentLoad` sont dans la partie publique non conditionnelle.

Le premier contrat TypeScript BERSA est ajouté dans `src/lib/libreoffice-writer-engine.ts`, avec des tests unitaires de cycle de vie, validation de géométrie, rendu de tuiles, événements et commandes UNO. Ce contrat n'est pas le runtime WASM lui-même : le pont compilé, les artefacts WASM/data et les tests physiques restent requis avant toute activation.
