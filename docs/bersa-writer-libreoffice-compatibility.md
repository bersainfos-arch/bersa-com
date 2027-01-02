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

## Adaptation BERSA réalisée dans cette étape

Dans `src/lib/document-reader-paper.ts`, le lecteur conserve les réglages de page reçus séparément du HTML, puis reconstruit les zones de marge après la pagination physique. Il applique les variantes de première page et de pages paires/impaires, les distances d'en-tête/pied et les numéros de page.
Une régression a ensuite été identifiée : l'import héritait à tort `w:pgNumType/@w:start` d'une section précédente, tandis que le lecteur ajoutait l'index global à chaque valeur de départ. Le correctif conserve l'identité de section sur les feuilles, n'hérite plus du redémarrage absent, continue la numérotation entre sections par défaut et ne la redémarre qu'à la première feuille d'une section qui définit explicitement `w:start`. La parité des en-têtes/pieds suit le numéro de page calculé. Les sections de même géométrie ne sont plus fusionnées pendant la repagination si leur identité diffère.

Cette implémentation est une adaptation TypeScript du comportement documentaire observé, et non une copie littérale du code C++ de LibreOffice.

## Licences et provenance

Le fait qu'un dépôt soit public n'annule pas ses licences. Avant toute reprise littérale, vérifier le fichier concerné, son en-tête de licence, les avis de copyright, les notices et les obligations de redistribution. Conserver les attributions requises et isoler/documenter tout code repris. Une adaptation de comportement ou une réécriture indépendante doit également conserver une référence technique claire.

## Périmètre

Ce référentiel concerne exclusivement BERSA Writer. Il impose des fonctionnalités génériques, fondées sur les formats et réutilisables par tous les documents. Il n'autorise aucun traitement personnalisé d'un fichier ou d'un auteur et ne modifie ni BERSA IA ni BERSA Micro.
