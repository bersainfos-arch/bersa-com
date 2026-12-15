# Registre de constitution du corpus BERSA-LM — Phase 2

**Statut :** registre de préparation — aucune source n'est déclarée approuvée ou intégrée au corpus par ce document.  
**Branche :** `icon-512.png`  
**Règle :** une URL trouvée n'est qu'une piste bibliographique. Elle ne devient jamais automatiquement une donnée d'entraînement.

## 1. Dossiers scientifiques

| Identifiant | Domaine | Matières à couvrir | Langues prioritaires |
|---|---|---|---|
| general | Langue et connaissances générales | français, rédaction, raisonnement, dialogue, connaissances transversales | français, anglais, swahili, lingala, kikongo |
| education | Éducation | pédagogie, didactique, alphabétisation, formation des enseignants | français, anglais, langues nationales |
| science | Sciences fondamentales | physique, chimie, biologie, sciences de la terre | français, anglais |
| mathematics | Mathématiques | algèbre, géométrie, statistiques, probabilités | français, anglais |
| law-governance | Droit et gouvernance | droit congolais, OHADA, droit international, administration publique | français, anglais |
| history-culture | Histoire et cultures | histoire de la RDC et de l'Afrique centrale, patrimoine, traditions documentées | français, anglais, langues africaines |
| technology | Technologie | informatique, ingénierie, IA, programmation, science des données | français, anglais |
| economy-development | Économie et développement | économie, agriculture, finances publiques, entrepreneuriat, développement | français, anglais |
| health | Santé | santé publique, biomédical, prévention et recherche clinique | français, anglais |
| environment | Environnement | bassin du Congo, biodiversité, climat, agriculture durable | français, anglais |

La couverture linguistique est un objectif de collecte, pas une affirmation que les ressources existent déjà en quantité suffisante.

## 2. Catalogue initial des fournisseurs

Le catalogue de fournisseurs, avec les conditions d'utilisation et les limites de réutilisation vérifiées au niveau institutionnel, est maintenu dans [`CATALOGUE_FOURNISSEURS_ET_REGLES.md`](./CATALOGUE_FOURNISSEURS_ET_REGLES.md). Il documente notamment OpenAlex, Crossref, Europe PMC, arXiv, Open Library, Wikimedia, DOAJ, le Journal officiel de la RDC, la Banque mondiale, l'OMS et l'UNESCO. Ce catalogue n'admet aucun document par lui-même.

## 3. Catégories de sources à inventorier

- Textes officiels et journaux officiels : lois, règlements, décisions et publications institutionnelles, avec juridiction, date et version.
- Revues scientifiques et dépôts d'articles : DOI, auteurs, éditeur, version, licence exacte et conditions de réutilisation.
- Universités et dépôts institutionnels : thèses, mémoires et rapports, avec autorisation explicite de réutilisation pour l'entraînement.
- Organisations intergouvernementales et institutions publiques : rapports, statistiques et jeux de données, avec conditions d'utilisation.
- Dépôts de données ouverts : licence du jeu de données et licences distinctes des éléments qu'il contient.
- Ressources linguistiques : corpus, dictionnaires et grammaires, avec consentement/documentation des contributeurs et droits sur les enregistrements.
- Ouvrages et manuels : uniquement domaine public vérifié ou permission écrite couvrant l'entraînement, l'usage commercial et les adaptations nécessaires.

## 4. Champs obligatoires par source

Chaque candidat doit disposer d'une fiche vérifiable contenant au minimum :

1. Identifiant interne stable et dossier scientifique.
2. Titre exact, auteurs/créateurs, éditeur ou institution.
3. URL de la source originale, DOI ou identifiant pérenne, date de consultation.
4. Type de ressource, langue, date de publication et version.
5. Texte de licence exact, URL de licence et preuve conservée.
6. Titulaire des droits et chaîne de droits lorsque nécessaire.
7. Autorisation explicite couvrant entraînement machine, usage commercial et création d'œuvres dérivées, ou preuve de domaine public applicable.
8. Restrictions, attribution obligatoire, partage à l'identique, territoire et durée.
9. Méthode d'extraction, empreinte SHA-256 du fichier source et du texte normalisé.
10. Décision humaine nominative, date, justification et statut de réexamen.

Une licence NC, ND, inconnue ou ambiguë est mise en quarantaine jusqu'à résolution. Ne pas déduire l'autorisation d'entraînement du seul accès gratuit.

## 5. États de traitement

`discovered` → `metadata_inspected` → `rights_pending` → `human_approved` ou `rejected` → `extracted` → `quality_checked` → `admitted`.

- La découverte ne collecte que des métadonnées et extraits de repérage.
- La vérification technique ne constitue pas un avis juridique.
- L'extraction intégrale est bloquée tant que la source n'a pas passé les contrôles requis.
- Seul le processus d'admission distinct peut produire un enregistrement utilisable pour l'entraînement.
- Tout changement de licence, de version ou de périmètre d'autorisation invalide l'approbation antérieure jusqu'à réexamen.

## 6. Qualité scientifique et dédoublonnage

- Conserver les identifiants DOI/ISBN/URI, la version et la date de publication.
- Détecter les doublons exacts par SHA-256 et les quasi-doublons par empreinte de contenu.
- Identifier errata, rétractations, versions prépublication et versions éditeur.
- Vérifier langue, encodage, intégrité, OCR, tableaux, formules, notes et bibliographie.
- Étiqueter les domaines, sous-domaines, niveaux d'étude, périodes et juridictions.
- Exclure les contenus manifestement corrompus, incomplets, générés en boucle ou sans provenance.
- Conserver les partitions train/validation/test sans fuite entre documents ou versions d'une même source.

## 7. Objectifs de couverture — non acquis

Les objectifs quantitatifs seront fixés après un inventaire réel et des tests de qualité. Les anciennes estimations de dizaines de milliers de documents ou de centaines de fournisseurs ne constituent pas des acquisitions. Aucun chiffre de corpus ne doit être annoncé sans registre des sources, empreintes et preuves de droits.

## 8. Blocages actuels

- Aucun inventaire réel de sources n'est approuvé par ce registre.
- Aucun corpus scientifique réel n'est déclaré prêt pour entraînement.
- L'accès réseau sortant de vérification doit rester contrôlé et bloquer les adresses privées/loopback.
- Le responsable habilité doit confirmer les droits et périmètres de chaque source.
- Le budget et l'environnement de calcul pour le futur entraînement restent à confirmer.

**Critère de clôture de la phase 2 :** chaque élément destiné au corpus possède une provenance traçable, une preuve de droits exploitable, une validation humaine, une empreinte et un contrôle qualité. Les éléments non conformes restent exclus.
