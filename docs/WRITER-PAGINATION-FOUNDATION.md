# BERSA Writer — refonte de la pagination en pages physiques

Statut : proposition technique isolée, non activée dans l’éditeur de production.

Branche de travail : `writer-pagination-foundation`  
Base : `beada6dbde8ddecd09e8646fe6870255a59f8aab`

## Diagnostic vérifié

L’éditeur courant utilise un seul éditeur Tiptap/ProseMirror dont le document racine contient les blocs du document. `AutoPages` mesure les éléments DOM et injecte des `Decoration.widget` (`.auto-page-gap`) pour dessiner les coupures. Ces widgets ne sont pas des pages éditables indépendantes et ne constituent pas une structure persistée.

`WriterPaper` affiche les en-têtes, pieds, notes et numéros dans une couche absolue distincte, positionnée à partir du nombre de pages et d’un pas fixe. L’export PDF reconstruit encore ses propres pages à partir des nœuds HTML. Il existe donc trois représentations de pagination : décorations à l’écran, couche de marges, reconstruction PDF.

Conséquence : corriger uniquement le CSS ne peut pas rendre les pages indépendantes. Une nouvelle pagination doit avoir une source de vérité commune.

## Architecture cible

1. Introduire une représentation canonique du document paginé, indépendante du DOM :
   - un document logique conserve le contenu et les attributs Tiptap ;
   - un plan de pagination calculé décrit les pages, leurs blocs et les positions de coupure ;
   - les dimensions physiques viennent d’une seule fonction (format, orientation, marges, zone réservée aux notes).
2. Rendre chaque page comme un conteneur de dimensions physiques fixes, avec son propre espace de contenu, son en-tête, son pied et ses notes.
3. Garder une seule transaction éditoriale cohérente pendant la première phase : la pagination visuelle ne doit jamais déplacer le curseur, modifier le texte ou ajouter du contenu fictif dans le document.
4. Séparer le calcul de pagination du rendu React/ProseMirror. Le calcul doit être déterministe à partir des mesures fournies et testable sans navigateur.
5. Faire consommer le même plan par l’aperçu, l’impression et l’export PDF. L’export ne doit plus recalculer une pagination différente.

## Règles de compatibilité indispensables

- Les documents HTML/JSON déjà enregistrés doivent rester ouvrables sans conversion destructive.
- Les marques, styles, liens, signets, commentaires, révisions, notes, images, tableaux et sauts manuels doivent être conservés.
- Les paragraphes longs doivent pouvoir se poursuivre à une coupure de ligne sans perte de caractères ni duplication.
- Les tableaux ne doivent pas être coupés au milieu d’une rangée ; une rangée plus haute que la zone imprimable doit rester traitée explicitement.
- Les blocs indivisibles (image, figure, bloc conservé) doivent être déplacés ou signalés, jamais tronqués silencieusement.
- Les pages vides intentionnelles doivent être distinguées des pages ajoutées par erreur.
- Le redimensionnement mobile et le zoom ne doivent jamais changer les dimensions logiques du papier.
- Le collage, annulation/rétablissement, sélection, navigation clavier et sauvegarde automatique doivent continuer à fonctionner.

## Séquence d’implémentation

### Phase A — modèle et mesures (sans modifier le rendu en production)
- Définir les types `PageGeometry`, `PaginationBlock`, `PageSlice` et `PaginationPlan`.
- Écrire un calcul pur qui reçoit les hauteurs mesurées, la géométrie, les contraintes de conservation et les sauts manuels.
- Ajouter des tests de limites : contenu vide, bloc exactement à la limite, bloc trop haut, paragraphe fractionnable, tableau, note, saut manuel final, A4/A5/Letter, paysage.
- Vérifier que le plan couvre chaque position du document une fois et une seule.

### Phase B — rendu expérimental
- Créer un composant de pages isolé derrière un drapeau de développement.
- Ne pas supprimer `AutoPages` ni modifier l’éditeur existant tant que l’expérience n’a pas passé les tests.
- Comparer visuellement les dimensions et les positions des coupures sur 360, 390 et 430 px, puis sur écran large.

### Phase C — intégration éditoriale
- Traiter explicitement les sélections traversant plusieurs pages, les transactions de découpage/fusion et la navigation entre pages.
- Migrer les en-têtes/pieds/notes vers le plan partagé sans perdre les champs éditables.
- Tester ouverture, édition, sauvegarde, fermeture et réouverture de documents existants.

### Phase D — impression et livraison
- Faire utiliser le plan partagé par l’impression et le PDF.
- Tester les pages avec texte, tableaux, images, notes, orientation paysage et pages suivantes vides.
- Déployer seulement après CI verte et contrôle visuel mobile réel.

## Critères de feu vert

Le feu vert est interdit tant que tous les points suivants ne sont pas démontrés :

- chaque feuille possède la même largeur et hauteur physique que le format choisi ;
- le fond du bureau et les séparateurs ne font pas partie de la surface éditable ;
- aucune grande zone blanche extensible parasite ne remplace une feuille ;
- le contenu n’est ni perdu, ni dupliqué, ni tronqué lors des coupures ;
- la saisie et le curseur restent stables au passage d’une page à l’autre ;
- tableaux, images, notes, en-têtes, pieds et numéros restent correctement positionnés ;
- les anciens documents sont compatibles ;
- tests, TypeScript, build et déploiement réussissent ;
- captures réelles sur téléphone confirment le rendu.

## Décision de sécurité

Ne pas remplacer les décorations actuelles par des `div` CSS décoratives et ne pas enlever les séparateurs existants avant que le rendu expérimental soit complet. Cette branche est une base de conception isolée ; elle ne change pas la branche de production `icon-512.png`.

## Avancement réel — phase A isolée

Le premier socle pur est maintenant présent sur la branche expérimentale :

- `src/lib/writer-viewport.ts` expose `writerPageGeometry`, qui centralise les dimensions papier, marges et surface de contenu pour les six formats pris en charge et les deux orientations.
- `src/lib/writer-pagination.ts` expose `PageGeometry`, `PaginationBlock`, `PageSlice`, `PaginationPlan`, `buildPaginationPlan`, `validatePaginationPlan` et `toPageSlices`.
- Le calcul gère les fragments de lignes, rangées de tableaux, notes et blocs, les marges, les limites exactes, les débordements explicites, les liens de conservation et les sauts manuels avant/après bloc.
- La validation contrôle l'ordre, les plages, les chevauchements, les pages vides non autorisées et la cohérence des hauteurs.
- Les tests ciblent les limites, les notes, les tableaux, les sauts, la géométrie et la projection des tranches.

Limite assumée : cette phase ne mesure pas encore le DOM, ne dessine pas de pages React et n'est pas branchée à Tiptap. Elle ne peut donc pas, à elle seule, corriger le papier visible. La CI du commit courant doit être verte avant de considérer la phase A validée.


## Avancement réel — mesure DOM et contrôle de conservation

La branche expérimentale contient désormais deux modules supplémentaires :

- `src/lib/writer-dom-pagination.ts` mesure les lignes de texte et les rangées de tableaux à partir du DOM ProseMirror, en ignorant les séparateurs artificiels existants.
- `src/lib/writer-pagination-runtime.ts` assemble les mesures au plan pur et n'autorise l'aperçu que si les positions sont résolues, le plan est valide, les blocs ne débordent pas et le texte mesuré correspond au texte source.
- `src/test/writer-dom-pagination.test.ts` couvre les sauts manuels, tableaux enveloppés, mesures incomplètes et refus de pagination quand le texte source n'est pas intégralement couvert.

La comparaison de texte est volontairement conservatrice : une différence, même si elle semble provenir d'une limite de ligne, bloque l'aperçu. Ce contrôle ne prouve pas encore la conservation des images, styles, commentaires, signets ou notes. Le module reste expérimental et n'est pas connecté à l'éditeur de production.

La validation CI de cette dernière évolution doit réussir avant toute étape supplémentaire. Le rendu multi-feuille éditable reste à construire : le document actuel est encore un seul arbre ProseMirror, avec des séparateurs de pagination sous forme de décorations.


## Étude structurelle — limites du modèle ProseMirror actuel

L'inspection du code confirme que HomeEditor monte un unique EditorContent et que WriterPaper reçoit ce contenu comme enfant. AutoPages travaille sur les blocs du document racine et ajoute des widgets de décoration. Le nombre de pages pilote ensuite une couche séparée d'en-têtes/pieds. Ce montage ne crée pas de véritables feuilles éditables.

### Piste à prototyper, sans activation

Un nœud structurel writerPage (contenu block+) pourrait représenter chaque page et fournir un contentDOM dédié dans son NodeView. Plusieurs instances de NodeView peuvent appartenir au même EditorView, ce qui permettrait de garder un document logique et une sélection ProseMirror uniques tout en donnant à chaque page son propre conteneur DOM.

Cette piste n'est pas encore validée pour BERSA Writer. Il faut prouver dans un prototype minimal :
- que les NodeViews de pages restent stables après insertion, suppression, collage et undo/redo ;
- que chaque contentDOM reste correctement associé aux positions documentaires ;
- que la sélection et le curseur traversent la frontière entre deux pages sans saut ni perte ;
- que la mise à jour du nombre de pages n'entraîne pas de recréation destructive des NodeViews.

### Problème non résolu : paragraphes qui traversent une page

Un nœud writerPage contenant des blocs entiers ne suffit pas à couper un paragraphe long au niveau d'une ligne : un paragraphe ProseMirror ne peut pas être enfant de deux pages à la fois. Le fractionner en deux paragraphes ordinaires peut modifier les retours à la ligne, les attributs, les marques, la sélection, la sémantique HTML et l'export DOCX.

Aucune migration de schéma ne doit être écrite avant d'avoir choisi et testé une représentation de continuation qui conserve :
- les marques et attributs de paragraphe ;
- l'ordre et l'intégralité des caractères ;
- les positions de sélection à travers la coupure ;
- le comportement des commandes de paragraphe, du collage et de l'annulation ;
- un export HTML/DOCX qui reconstitue le paragraphe logique d'origine.

### Décision technique provisoire

Ne pas remplacer le schéma doc(block+) par doc(writerPage+) sur la seule base d'un rendu visuel. Le prochain prototype doit comparer au minimum deux stratégies : pages structurelles avec blocs indivisibles, et pages structurelles avec fragments de paragraphes reliés par un identifiant de continuation. Le choix doit être documenté par des tests de round-trip JSON/HTML et de sélection avant toute intégration à HomeEditor.

Cette étape est un verrou de conception, pas une fonctionnalité terminée. Elle évite de livrer de fausses feuilles blanches qui masqueraient les difficultés de l'édition réelle.


## Prototype de feuilles et de fragments de paragraphes

Un prototype isolé `WriterPageNode` a été ajouté sans l'enregistrer dans `HomeEditor`. Il crée un `NodeView` de page avec un `contentDOM` dédié pour chaque page, dans un seul `EditorView`. Les tests couvrent deux feuilles, le round-trip HTML, une sélection traversant la frontière et une insertion dans la seconde feuille sans disparition du conteneur.

Le nœud de page est maintenant isolant au niveau structurel : les opérations de suppression et de fusion ne doivent pas effacer accidentellement les conteneurs de pages. La sélection ProseMirror peut néanmoins traverser les feuilles dans le prototype. Cette protection doit encore être éprouvée sur les suppressions partielles, le collage multi-page, les commandes de paragraphe et le clavier mobile.

Un utilitaire pur `splitTextblockPreservingMarks` commence à tester le fractionnement d'un paragraphe en deux blocs de même type, en conservant l'ordre des caractères et les marques inline. Il refuse les positions invalides et les coupures à travers un nœud inline atomique. Il ne crée pas encore d'identifiant de continuation, ne recolle pas automatiquement les fragments à l'export et ne pilote pas le reflow visuel.

### État de preuve

- Le prototype de page vérifie la structure DOM et le modèle de sélection dans jsdom ; il ne constitue pas une capture de rendu mobile.
- Le fractionnement est une primitive de modèle ; il ne garantit pas encore les attributs métier, les notes, les liens, les images inline ou les interactions de clavier.
- Les deux prototypes ne sont pas branchés dans l'éditeur en production.
- Toute intégration reste bloquée jusqu'aux tests de continuation de paragraphe, undo/redo, collage, tableaux, images, styles, pagination stable et export/print.


Le prototype `WriterPageNode` utilise désormais `content: "block*"` avec un groupe dédié `writerPage` et un document racine expérimental `doc(writerPage+)`. Cela autorise les blocs standards sans permettre une feuille imbriquée. Cette ouverture du schéma ne vaut pas certification : tableaux et images font l'objet de tests dédiés de structure, DOM et round-trip HTML/JSON, mais leur édition réelle, leur pagination et leurs exports restent à valider.


## Diagnostic complémentaire du rendu actuel (branche de production)

Le code de production confirme que le papier visible n'est pas encore une collection de feuilles indépendantes :

- `HomeEditor` monte un seul `EditorContent` et un seul élément ProseMirror `.home-ai-sheet`.
- Les règles CSS appliquent au même élément une largeur A4, une hauteur minimale A4, un fond blanc et des marges internes.
- `AutoPages` mesure les blocs et injecte des `Decoration.widget` non éditables (`.auto-page-gap`) dans ce flux unique. Les séparations sont donc des espaces de mise en page, pas des feuilles possédant chacune leur propre contenu.
- `WriterPaper` superpose les en-têtes, pieds, notes et numéros de page dans `.writer-margin-layer`, à partir du compteur `data-pages`. Cette couche ne transforme pas le contenu en feuilles éditables.

Ce diagnostic explique pourquoi augmenter la hauteur du papier ou multiplier les surfaces blanches ne résout pas le problème : cela conserve le flux unique et peut créer l'impression d'un espace blanc parasite. La conversion doit remplacer progressivement les widgets d'espacement par des unités de page cohérentes, sans monter plusieurs éditeurs indépendants ni perdre la sélection globale.

### Primitive de retour des paragraphes

Le module expérimental expose maintenant deux opérations complémentaires :
- `splitTextblockPreservingMarks` divise un bloc textuel en conservant type, attributs et marques inline.
- `joinTextblockFragments` reconstitue le bloc d'origine seulement si les deux fragments ont un balisage compatible.

Les tests couvrent le round-trip d'un paragraphe avec gras/italique, la conservation des attributs d'un titre et le refus de recoller deux titres de niveaux différents. Cela ne constitue pas encore une pagination automatique ni une exportation DOCX fidèle ; il manque notamment un identifiant de continuation persistant et des tests sur liens, notes, tableaux, images et undo/redo.

### Contrôle strict des espaces du texte source

Le contrôle `textCoverage` ne doit pas supprimer les espaces horizontaux avant comparaison : une normalisation qui retire tous les espaces pourrait masquer la fusion accidentelle de deux mots. Le contrôle conserve désormais les espaces et tabulations, neutralise uniquement les retours à la ligne structurels ajoutés par les blocs mesurés ainsi que les caractères invisibles de largeur nulle/BOM. Un test DOM dédié vérifie qu'une source « Deux mots » n'est pas considérée comme couverte par une mesure « Deuxmots ».

Cette garde reste conservatrice : elle ne remplace pas les tests de sélection et de reconstitution des paragraphes à travers une frontière de page.


## Mise à jour — vérifications images, tableaux et schéma de feuille

Le prototype isolé a été élargi de façon contrôlée : le nœud page accepte les blocs du schéma Tiptap, et non uniquement les paragraphes. Les tests incluent maintenant un document contenant une image de bloc et un tableau avec en-têtes et cellules. Ils vérifient leur présence dans le NodeView, le DOM et les représentations JSON/HTML.

La mesure DOM des images atomiques résout leur plage depuis le parent ProseMirror. Deux tests supplémentaires imposent un refus sûr si cette plage est inconnue ou si la hauteur de l'image dépasse la zone utile. Les tests ne doivent jamais convertir une mesure inconnue en succès.

Limites restantes :
- ces tests de prototype ne démontrent pas le reflow automatique en pages physiques ;
- les rangées de tableaux doivent être validées avec des cellules fusionnées et plusieurs pages ;
- les images inline, légendes, redimensionnement et habillage ne sont pas encore certifiés ;
- les fragments de paragraphe restent des primitives pures, sans identifiant persistant de continuation ni commande d'édition qui maintient une sélection stable ;
- aucun changement n'a encore branché les nœuds page à `HomeEditor`.

La prochaine intégration reste conditionnée à des tests navigateur réels, aux sauvegardes/réouvertures, au presse-papiers, aux commandes undo/redo et aux exports PDF/DOCX.

## État révisé — branche icon-512.png, contrôle du 23 décembre 2026

Cette section décrit l'état constaté sur la branche de production `icon-512.png`. Les sections historiques précédentes restent conservées comme journal des décisions et prototypes.

### Architecture effectivement intégrée

- Le document Tiptap principal utilise le schéma `doc(writerPage+)`; chaque feuille est un nœud `writerPage` rendu dans un `section.writer-page-node` avec son propre `writer-page-node-content`.
- `WriterPageNode` est enregistré dans `HomeEditor`. Les réglages de feuille sont persistés dans les attributs `pageSettings`.
- Les chemins de chargement, de normalisation HTML/JSON et de création de document vierge enveloppent le contenu dans la structure de feuilles.
- `AutoPages` reste le mécanisme actif pour calculer les coupures à l'intérieur d'une feuille. Il mesure le DOM et ajoute des décorations de séparation; il ne constitue pas encore le moteur canonique `writer-pagination-runtime`.
- Les en-têtes, pieds, numéros et notes restent rendus par la couche `WriterPaper`, distincte du flux ProseMirror. Les réserves des notes sont mesurées pour ajuster la zone de texte.
- L'export DOCX produit des frontières entre feuilles et des notes Word natives. L'export PDF reconstruit sa pagination à partir du contenu DOM et dispose de tests de conservation des frontières, des notes, des tableaux et des images.

### Validation technique vérifiée

Commit contrôlé et déployé : `348b7a9129a67e9049fa4c89a1908ac9ec9acaa6`.

- Validation Writer isolée : TypeScript, tests Writer et build réussis.
- Validation générale : TypeScript, tests automatisés, tests du cœur BERSA, tests des modèles et build réussis.
- Déploiement Cloudflare Worker : job terminé avec succès; la version associée au commit `348b7a9` reçoit 100 % du trafic et le contrôle après déploiement est réussi.
- La migration privée des mémoires nécessitant une autorisation explicite a été ignorée; aucune migration n'a été déclenchée dans ce travail.

### Défauts et limites qui restent à vérifier avant le feu vert final

- Le moteur de pagination canonique `writer-pagination-runtime` n'est pas encore la source unique du rendu de production.
- Les paragraphes longs sont encore gérés par les coupures et décorations du moteur actif; la continuité persistante en fragments structurels n'est pas démontrée de bout en bout avec sélection, marques, undo/redo et reconstitution à l'export.
- Les notes sont affichées dans une couche de marge séparée. Leur comportement visuel doit encore être éprouvé sur de longs textes et aux frontières de plusieurs pages.
- Les tests jsdom et CI ne remplacent pas un navigateur réel sur Android : clavier, curseur au bord des feuilles, collage, défilement, zoom, rotation et redimensionnement.
- L'impression et les exports PDF/DOCX doivent encore être ouverts dans des lecteurs réels pour contrôler les documents complexes, y compris tableaux multi-pages, images, notes et sauts manuels.

**Conclusion :** la structure de feuilles natives, la validation automatique et le déploiement du commit contrôlé sont confirmés. Le feu vert final de livraison reste conditionné aux essais réels sur téléphone et à la vérification des documents exportés. Ne pas activer de nouveau moteur expérimental ni supprimer `AutoPages` avant une migration complète et testée.
