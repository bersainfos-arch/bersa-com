# Migration du moteur de papier BERSA Writer vers LibreOffice Writer WASM

Date : 2 janvier 2027  
Branche cible : `icon-512.png`  
Décision : remplacer le moteur de page HTML/ProseMirror par le moteur de mise en page LibreOffice Writer compilé en WebAssembly, sans changer les IA BERSA ni BERSA Micro.

## 1. Décision d'architecture

Le papier actuel n'est pas un moteur unique. Il existe plusieurs chemins de rendu et de calcul :

- `src/components/WriterPaper.tsx` construit les feuilles visuelles au-dessus du DOM ProseMirror, mesure les marqueurs AutoPages et place les couches de page, d'en-tête, de pied et de notes.
- `src/lib/editor-pagination.ts` calcule les réserves, les coupures, les positions de notes et les mesures des pages de l'éditeur.
- `src/lib/document-reader-paper.ts` reconstruit séparément des feuilles HTML pour le lecteur et exécute son propre script de pagination.
- `src/lib/pdf-export.ts` reconstruit encore un flux paginé distinct pour l'export PDF.
- `src/lib/document-import.ts` convertit les formats entrants vers le HTML/JSON de l'éditeur.

Cette duplication est une cause structurelle de divergence : l'éditeur, le lecteur, l'impression et le PDF ne partagent pas un même moteur de layout. Il ne faut donc pas continuer à multiplier les corrections locales de CSS et de calculs.

**Cible : LibreOffice Writer devient l'autorité unique du document et de sa pagination.** Son moteur calcule les pages, les cadres, les marges, les sections, les tableaux, les objets ancrés, les notes et les sauts. BERSA conserve son interface mobile, ses menus et son identité visuelle, mais le papier, le curseur, la sélection, la mise en page et les exports sont raccordés au moteur LibreOffice.

La migration est une substitution réelle du moteur, pas une imitation CSS du papier LibreOffice. Le moteur actuel ne sera retiré du parcours de production qu'après validation de l'import des anciens documents et de la parité des opérations essentielles.

## 2. Base LibreOffice vérifiée

Révision upstream examinée : `bb3a37665b1fbd7fb10d5082c46b532bf33e605a` (branche `master` au moment de la consultation).

| Source LibreOffice | Responsabilité à reprendre |
|---|---|
| `sw/source/core/inc/pagefrm.hxx` | Page physique, cadre de page, contenu, objets ancrés, en-têtes/pieds et état de layout |
| `sw/source/core/layout/pagechg.cxx` | Construction et préparation des cadres de page, préparation des objets attachés |
| `sw/source/core/layout/flowfrm.cxx` | Chaînes de flux, déplacement avant/arrière, contraintes de maintien et réorganisation |
| `sw/source/core/layout/calcmove.cxx` | Décisions de déplacement et de recalcul entre pages |
| `sw/source/core/layout/ftnfrm.cxx` | Cadres de notes, limites de hauteur, espace disponible, continuation maître/suivant |
| `sw/source/core/inc/ftnfrm.hxx` | Contrats et liens entre cadres de notes |
| `sw/source/core/layout/pagedesc.cxx` | Styles de page, variantes première/gauche/droite, pages miroir et suivi |
| `sw/qa/filter/ww8/ww8.cxx` | Régressions d'import Word, notamment bordures et notes dans les tableaux flottants |
| `sw/qa/extras/tiledrendering/tiledrendering.cxx` | Contrats testés de rendu en tuiles, événements clavier/souris et sélection |
| `include/LibreOfficeKit/LibreOfficeKit.hxx` | API LOK pour dimensions du document, rendu en tuiles, événements d'édition et commandes |

Le code `SwPageFrame` montre que la page n'est pas seulement un rectangle blanc : elle contient des cadres de corps, des objets, des cadres de page et des conteneurs spécialisés. `SwFlowFrame` maintient des relations précédent/suivant et réévalue le déplacement des blocs. Les notes ont des cadres propres, avec liens maître/suivant et limites de hauteur. Ces responsabilités ne peuvent pas être reproduites correctement par une succession de pages HTML indépendantes.

## 3. Voie d'intégration retenue : LibreOffice Technology en WASM

LibreOffice fournit déjà une voie officielle de compilation Emscripten pour son cœur Writer sans interface graphique :

```
--host=wasm32-local-emscripten
--disable-gui
--with-wasm-module=writer
--with-package-format=emscripten
```

Référence : `static/README.wasm.md`, section « Building headless LibreOffice as WASM for use in another product ». Cette voie produit le cœur Writer WebAssembly et le système de fichiers embarqué `soffice.data`. Elle évite de tenter d'exécuter un binaire Linux natif dans Cloudflare Workers.

La documentation upstream indique pour ce chemin headless Emscripten 3.1.30 comme version connue pour fonctionner. Le chemin Qt WASM est distinct et plus lourd ; il n'est pas retenu puisque BERSA garde sa propre interface.

### Pont JavaScript / WASM

Le pont devra exposer une interface TypeScript stable et testable autour de LibreOfficeKit :

- chargement du document et initialisation du rendu ;
- récupération des dimensions et des rectangles physiques des pages ;
- rendu des zones visibles par `paintTile` ;
- transmission des événements clavier et pointeur avec les coordonnées document en Twips ;
- sélection et lecture du texte sélectionné ;
- commandes de formatage via les commandes UNO ;
- sauvegarde et conversion via `saveAs` ;
- invalidation des tuiles, du curseur et de la sélection via les callbacks LOK.

Les références API sont `include/LibreOfficeKit/LibreOfficeKit.hxx` et `libreofficekit/README.md`. L'API tiled rendering est documentée comme expérimentale/instable dans le README ; le pont doit donc être versionné contre une révision LibreOffice précise et couvert par des tests d'intégration.

L'implémentation Embind/UNO signalée dans `static/README.wasm.md` est explicitement décrite par LibreOffice comme très préliminaire, avec des éléments non implémentés et des risques de fuite mémoire. Il ne faut pas dépendre aveuglément de cette couche. Les interactions de base doivent passer par l'API LOK stable disponible, et toute extension UNO nécessaire doit être encapsulée et testée.

## 4. Contraintes bloquantes à lever avant activation

1. **Isolation cross-origin** : le build WASM multithread exige SharedMemory/atomics dans le navigateur. La documentation LibreOffice demande les en-têtes HTTP `Cross-Origin-Opener-Policy: same-origin` et `Cross-Origin-Embedder-Policy: require-corp`. Il faut vérifier l'impact sur Supabase, les polices, les images, les partages, les authentifications et les ressources tierces avant activation.
2. **Mémoire et appareil Android** : le document upstream mentionne des configurations de mémoire pouvant atteindre 1 Go pour le chemin Qt/threads et décrit des limites spécifiques à Emscripten. Le budget réel du build headless doit être mesuré sur le téléphone cible ; aucun seuil de performance ne doit être inventé.
3. **Boucle d'événements** : LibreOffice documente des difficultés de boucle d'événements et de threads WASM. Le pont doit prouver que la saisie, le tactile, le curseur, la sélection, les dialogues et l'annulation restent réactifs sur Chrome Android.
4. **Fichiers runtime** : `soffice.wasm`, `soffice.data`, workers et fichiers de configuration doivent être servis avec les bons types MIME, chemins et cache versions.
5. **Cloudflare** : Cloudflare Workers sert les ressources statiques et l'application ; le calcul Writer WASM est exécuté dans le navigateur. Le Worker ne doit pas tenter de lancer le binaire natif ou de construire le cœur LibreOffice à chaque requête.
6. **Mode hors ligne** : le service worker doit mettre en cache de façon atomique les ressources WASM/data/worker d'une même version et refuser un mélange de versions.
7. **Documents existants** : les documents BERSA stockés en HTML/JSON doivent être convertis par une couche de migration générique, testée sur les anciens documents. Il faut préserver le contenu, styles, tableaux, images, notes, sections, en-têtes/pieds, signets, liens et objets ; aucune règle ne doit viser un auteur ou un fichier précis.

## 5. Remplacement des moteurs actuels

Après validation du moteur WASM, les chemins suivants devront tous utiliser la même instance/version de moteur ou le même contrat de pagination :

- édition : remplacer le papier calculé par `WriterPaper.tsx` et le flux de coupures AutoPages par le rendu LibreOffice en tuiles ;
- lecteur : remplacer le moteur autonome `buildReaderPaper` par le rendu paginé du même moteur ;
- impression/PDF : exporter par le filtre LibreOffice depuis le même document moteur, sans recalcul HTML parallèle ;
- import : charger les formats natifs supportés par les filtres LibreOffice, puis appliquer les migrations BERSA documentées ;
- sauvegarde : garder une représentation native compatible (ODT) et des exports DOCX/PDF via les filtres LibreOffice, avec sauvegarde locale/offline.

Le composant d'interface BERSA garde les contrôles, menus, ruban et panneaux. Les commandes de ces contrôles sont traduites vers des commandes du moteur. La migration ne doit pas supprimer l'expérience mobile validée ni faire dépendre BERSA IA/Micro du moteur Writer.

## 6. Séquence de livraison obligatoire

### Phase A — build reproductible
- Épingler une révision LibreOffice et les notices de licence.
- Ajouter un build headless WASM reproductible dans un runner dédié avec Emscripten/LODE.
- Produire les artefacts et mesurer leurs tailles, mémoire initiale, mémoire maximale, temps de démarrage et compatibilité Chrome Android.
- Ne pas publier ces artefacts en production avant validation.

### Phase B — adaptateur LOK isolé
- Créer un adaptateur TypeScript sans dépendance à React/Tiptap.
- Tester ouverture, dimensions, rectangles de pages, rendu de tuiles, événements clavier/tactile, sélection, commandes, sauvegarde et destruction propre.
- Vérifier les callbacks, l'invalidation et les fuites mémoire sur plusieurs ouvertures/fermetures.

### Phase C — parité documentaire
- Construire une suite de documents synthétiques et de fixtures représentatives : pages longues, styles de page alternés, premières pages distinctes, pages miroir, colonnes, tableaux flottants, images ancrées, notes longues et simultanées, sections continues, sauts pairs/impairs, bordures et marges.
- Comparer pages, positions, nombre de pages, texte, notes et exports à LibreOffice desktop de la même révision.
- Exécuter les tests d'import/export DOCX/ODT/PDF et les tests de régression BERSA existants.

### Phase D — bascule contrôlée
- Activer le moteur sur un parcours de test interne.
- Migrer un échantillon de documents BERSA génériques et vérifier qu'ils sont réouvrables.
- Faire des tests physiques Chrome Android, clavier virtuel, tactile, zoom, offline et faible mémoire.
- Basculer l'éditeur, le lecteur, le PDF et l'impression ensemble uniquement quand les contrôles passent.
- Retirer ensuite l'ancien moteur de papier et les calculs parallèles devenus inutiles ; ne pas garder deux sources de vérité.

## 7. Politique de réutilisation du code et des licences

Le dépôt LibreOffice est public, mais la copie n'est pas sans conditions. Les sources consultées comportent des avis MPL 2.0 ; plusieurs fichiers du cœur Writer incorporent aussi un avis Apache 2.0. Toute réutilisation littérale doit être vérifiée fichier par fichier, conserver les avis et notices, satisfaire les obligations de redistribution et documenter les modifications/provenances.

Pour cette première décision d'architecture, aucun fichier C++ LibreOffice n'a été copié dans BERSA : les classes Writer dépendent de nombreux modules C++, UNO, VCL, ICU, HarfBuzz, FreeType, du système de fichiers virtuel et du runtime Emscripten. Copier seulement `pagefrm.cxx` ou `ftnfrm.cxx` dans le projet TypeScript serait inexécutable et trompeur. La réutilisation réelle se fera en compilant le moteur LibreOffice complet en WASM et en l'intégrant comme moteur upstream, avec les notices correspondantes.

## 8. Conditions du feu vert

Aucun feu vert global ne sera annoncé avant :
- build WASM reproductible et versionné ;
- test Chrome Android réel sur l'appareil cible ;
- aucune régression de saisie, sélection, clavier, zoom, undo/redo et sauvegarde ;
- parité des pages et exports sur la suite de documents représentatifs ;
- import ancien document sans perte de contenu ou de structure ;
- mode hors ligne cohérent ;
- publication Cloudflare et vérification HTTP des routes ;
- preuve que l'ancien moteur n'est plus une source parallèle de pagination.

La réussite d'un build TypeScript ou d'une publication Cloudflare ne constitue pas, à elle seule, une validation du moteur LibreOffice WASM.


## 9. Premier composant d'intégration ajouté — 2 janvier 2027

Ajout de `src/lib/libreoffice-writer-engine.ts` et de `src/test/libreoffice-writer-engine.test.ts`.

Ce composant est une frontière d'intégration testable, pas une prétention que le runtime WASM est déjà livré. Il impose que :
- les rectangles physiques et les dimensions viennent du runtime LOK ;
- les pixels affichés viennent de `paintTile`, sans pagination HTML de secours ;
- les événements clavier et pointeur soient transmis au runtime ;
- les commandes de formatage soient des commandes UNO `.uno:` ;
- la sauvegarde renvoie des octets réels, non une représentation simulée ;
- les états d'ouverture/fermeture et les erreurs d'initialisation soient contrôlés ;
- les tuiles aient des dimensions et un tampon RGBA strictement cohérents, avec une limite mémoire par tuile de 16 Mio.

### Précision API vérifiée dans LibreOffice

Dans `include/LibreOfficeKit/LibreOfficeKit.h`, les fonctions `getPartPageRectangles`, `paintTile`, `getDocumentSize`, `initializeForRendering`, `registerCallback`, `postKeyEvent`, `postMouseEvent` et `postUnoCommand` sont dans le bloc conditionnel `LOK_USE_UNSTABLE_API || LIBO_INTERNAL_ONLY`. Le pont C/C++ compilé pour BERSA doit donc être construit avec la définition attendue et épinglé à la révision LibreOffice correspondante. `saveAs`, `documentLoad` et `getDocumentType` sont dans l'API publique hors de ce bloc.

Les codes d'événements clavier et souris utilisés par le contrat correspondent aux enums du même en-tête : key input/up = 0/1 ; mouse down/up/move = 0/1/2. Les coordonnées de page et du document sont traitées en Twips selon la documentation LOK.

### État précis

- Le contrat TypeScript et les tests unitaires simulant le pont sont dans le dépôt.
- Le workflow Writer inclut maintenant explicitement ce fichier et ce test.
- Le pont Emscripten C/C++, le binaire `soffice.wasm`, `soffice.data`, le runtime navigateur et le test Android réel ne sont pas encore présents.
- Le moteur n'est pas activé dans l'éditeur, le lecteur ou l'export ; aucune bascule de production n'a été effectuée.


## 10. Validation du premier adaptateur — 2 janvier 2027

Code : commit `25f085c01125ca6025f04cc2c5b6af07fdfd9ec6`.

Résultats GitHub Actions sur ce commit :
- `CI — TypeScript, tests et build`, run `53310286566` : succès. TypeScript, tests automatisés, tests du cœur BERSA, tests modèles et build de production terminés.
- `BERSA Writer — validation isolée`, run `53310286669` : succès. TypeScript, tests Writer (dont `libreoffice-writer-engine.test.ts`) et build de validation réussis.
- Publication Cloudflare dans le même workflow Writer : succès. Le Worker a été publié et les contrôles après publication ont confirmé HTTP 200 pour Writer, HTTP 200 pour l'accueil général et HTTP 404 pour un jeton de partage inconnu.

**Portée exacte de cette validation :** elle valide le contrat TypeScript et les tests unitaires simulant le runtime. Elle ne valide pas encore un binaire LibreOffice WASM, car aucun pont Emscripten C/C++ ni artefact `soffice.wasm`/`soffice.data` n'est encore construit. Le composant n'est pas encore branché sur `WriterPaper`, le lecteur, l'import ou les exports. Le fait que la version applicative ait été publiée ne signifie donc pas que le papier LibreOffice a déjà remplacé le papier actuel.

Une surveillance indépendante nommée `Surveillance BERSA AI en production`, run `53310286640`, a échoué parce que le endpoint de santé renvoie HTTP 503 alors que le chemin Supabase Edge BERSA-MICRO est déclaré configuré, sans modèle sain actif. Ce contrôle est hors périmètre de la migration Writer ; aucun fichier IA/Micro n'a été modifié pour le corriger.
