# Catalogue initial des fournisseurs de sources — BERSA-LM

**Version :** 1.0  
**Date de vérification documentaire :** 15 décembre 2026  
**Statut global :** catalogue de découverte uniquement — aucun contenu intégral n'est admis dans le corpus par ce fichier.

Ce catalogue distingue le droit d'interroger un index bibliographique du droit de réutiliser le contenu d'un article, d'un livre, d'un jeu de données ou d'une base. Une licence appliquée aux métadonnées d'un agrégateur ne s'étend pas automatiquement aux documents qu'il référence.

## A. Fournisseurs utilisables pour repérer des candidats

| Fournisseur | Dossiers utiles | Ce qui est documenté | Décision BERSA |
|---|---|---|---|
| OpenAlex — API Works | Sciences, mathématiques, éducation, droit, technologie, économie, santé, environnement, histoire | Les données OpenAlex sont annoncées sous CC0. Les licences des copies de chaque œuvre sont des propriétés distinctes des emplacements de cette œuvre. | Métadonnées OpenAlex : candidat CC0 à vérifier selon les conditions en vigueur. Texte de l'œuvre : droits individuels obligatoires. |
| Crossref REST API | Tous les dossiers académiques | Métadonnées DOI, titres, auteurs, éditeurs, dates et liens. | Utiliser pour identifier et dédoublonner les notices. Ne pas assimiler les métadonnées Crossref au texte intégral ni à une licence de l'article. |
| Europe PMC | Santé, biologie, sciences | Recherche biomédicale et liens vers les notices/versions disponibles. Certaines œuvres sont en Open Access avec licence au niveau de l'article. | Admettre uniquement les articles dont la licence et la version exacte sont vérifiées individuellement. |
| arXiv | Mathématiques, physique, informatique, IA | Dépôt de prépublications et métadonnées. Les droits et licences varient selon le document et sa déclaration. | Prépublication = candidat seulement. Vérifier la licence de chaque dépôt et les droits sur figures/données. |
| Open Library | Histoire, culture, éducation, langue | Catalogue bibliographique de livres et notices. | Notice seulement. Le prêt numérique ou la présence d'un livre dans le catalogue n'autorise pas l'entraînement. |
| Wikimedia / Wikisource | Histoire, culture, langue, connaissances générales | Contenus et métadonnées accessibles avec licences variables selon page, œuvre, auteur et média. | Vérifier la licence de chaque page et de chaque média séparément, ainsi que la version et l'attribution. |
| DOAJ et dépôts institutionnels | Tous les dossiers scientifiques | Indexation de revues ou dépôts, avec liens vers les éditeurs et documents. | L'indexation Open Access n'est pas une licence uniforme. Vérifier l'article, la revue, la version et le fichier. |

## B. Sources institutionnelles et restrictions particulières

| Source | Domaine | Constat documentaire | Traitement BERSA |
|---|---|---|---|
| Journal officiel de la RDC — journalofficiel.cd | Droit congolais | Publication officielle des textes juridiques. Le site propose des abonnements payants par partie et par année. | Source de référence pour identifier et vérifier les textes. Pas de téléchargement massif ni d'entraînement sur les numéros sans autorisation/licence applicable confirmée. |
| Ministère de l'Intérieur RDC — textes officiels | Droit, institutions | La page précise que les textes sont regroupés progressivement et renvoie au Journal officiel pour les textes en vigueur. | Piste officielle complémentaire ; contrôler la version et la publication originale. |
| Banque mondiale — datasets | Économie, développement, éducation, environnement, santé | Conditions de réutilisation des jeux de données ; certains jeux ou indicateurs tiers peuvent avoir des conditions différentes. | Vérifier les conditions du jeu exact et les exceptions de tiers ; conserver attribution et URL des conditions. |
| OMS — datasets data.who.int | Santé | Les jeux sont généralement sous CC BY 4.0 sauf indication contraire, avec conditions additionnelles et responsabilités sur les éléments tiers. | Évaluer chaque dataset, ses composants tiers, ses restrictions et les conditions supplémentaires avant admission. |
| UNESCO — contenus et bases | Éducation, science, culture, histoire | Les conditions mises à jour en septembre 2026 réservent l'entraînement IA, l'extraction systématique et le text/data mining sauf licence ou autorisation écrite spécifique. | EXCLU par défaut pour entraînement. Demander une autorisation formelle ou vérifier une licence spécifique applicable à l'élément précis. |

## C. Règles de traitement par type de licence

- **CC0 / domaine public :** vérifier que la déclaration concerne bien le fichier et le titulaire des droits concernés ; documenter la juridiction pour le domaine public.
- **CC BY :** conserver attribution, lien de licence, auteur, titre, version et modifications ; vérifier les droits sur les éléments tiers.
- **CC BY-SA :** examiner les obligations de partage à l'identique et leur compatibilité avec la distribution du modèle, des données dérivées et des sorties ; validation juridique avant admission.
- **CC BY-NC :** exclure du corpus commercial BERSA sans permission spécifique.
- **CC BY-ND :** exclure par défaut des processus impliquant adaptation/normalisation, sauf analyse juridique et autorisation appropriée.
- **Licence inconnue, « open access » sans licence, accès par abonnement, aperçu ou prêt numérique :** quarantaine, aucune admission.
- **Données personnelles, données sensibles, dossiers médicaux, mineurs ou contenus confidentiels :** exclure par défaut ; traitement distinct et autorisation documentée indispensables.

## D. Protocole d'acquisition contrôlée

1. Découvrir une notice via un index ou une source institutionnelle.
2. Enregistrer l'URL canonique, DOI/identifiant, titre, auteurs, date, langue, fournisseur et date de consultation.
3. Identifier l'URL du document/version exacte et la licence attachée à ce document.
4. Conserver une preuve de licence/permission et vérifier les éléments tiers.
5. Envoyer le dossier à la revue humaine ; aucun robot ne peut approuver les droits.
6. Après décision favorable seulement, utiliser un transport sortant contrôlé et une liste d'hôtes autorisés pour récupérer le document.
7. Calculer SHA-256, extraire le texte, contrôler l'intégrité, les doublons, la langue, la qualité et la provenance.
8. N'admettre le document qu'au moyen de `approvedBersaReviewToCorpusInput`, puis dans le lot du dossier concerné.
9. Refaire la revue si le document, sa version, sa licence ou ses conditions changent.

## E. État réel au moment de la création

- Fournisseurs et catégories documentés : 12 entrées institutionnelles/index.
- Documents intégraux acquis : 0 par ce catalogue.
- Droits d'entraînement validés par ce catalogue : 0.
- Enregistrements admis au corpus : 0.
- Aucun objectif de volume n'est déclaré atteint.

Ce fichier est un plan d'approvisionnement traçable, pas une preuve de corpus constitué. Les références ci-dessous sont des pages officielles consultées pour établir ce catalogue ; elles ne remplacent pas les preuves attachées à chaque document.

## F. Références officielles

- OpenAlex — licence des données et des copies de travaux : https://help.openalex.org/data/licenses/
- OpenAlex — accès et licence CC0 des données : https://help.openalex.org/access/pricing/
- OpenAlex — API et nature des métadonnées : https://help.openalex.org/api/
- Journal officiel RDC — publication et abonnements : https://web.journalofficiel.cd/
- Présidence RDC — présentation du Journal officiel : https://presidence.cd/services/3/journal_officiel
- Ministère de l'Intérieur RDC — textes juridiques : https://interieur.gouv.cd/documentation/textes-officiels
- Banque mondiale — conditions des jeux de données : https://www.worldbank.org/ext/en/legal/terms-conditions/datasets
- OMS — conditions des jeux de données : https://data.who.int/about/data/terms-and-conditions
- UNESCO — conditions d'utilisation, sections sur l'entraînement IA et l'autorisation : https://www.unesco.org/en/terms-use
- Europe PMC — service et politique d'accès : https://europepmc.org/RestfulWebService
- arXiv — conditions de soumission et licences : https://info.arxiv.org/help/license/index.html
- Crossref — documentation REST API : https://www.crossref.org/documentation/retrieve-metadata/rest-api/
- DOAJ — politique et guide des licences : https://doaj.org/apply/guide/
- Wikimedia — conditions d'utilisation : https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use
