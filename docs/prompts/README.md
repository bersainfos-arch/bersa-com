# Bibliothèque des prompts documentaires BERSA

Chaque typologie possède un dossier autonome et un prompt maître. Ne jamais fusionner les instructions de deux dossiers. Le moteur commun gère l'orchestration, la mémoire de session, les appels au modèle, la sauvegarde et les exports; le prompt spécialisé pilote le fond, le plan et les contrôles du document.

## Règle de priorité des normes
1. Guide officiel fourni par l'université, la faculté, le département, l'école doctorale, la revue, l'administration ou le financeur concerné.
2. Instructions écrites du promoteur/directeur, du responsable ou du destinataire et modèle validé.
3. Pratiques institutionnelles congolaises documentées et applicables au type de document.
4. Normes disciplinaires reconnues (APA, Vancouver, Chicago, OSCOLA, IEEE, etc.) seulement si elles sont demandées ou adaptées.
5. Bonnes pratiques internationales comme référence supplétive, jamais présentées comme obligation congolaise uniforme.

Ne jamais affirmer qu'une règle est nationale si elle n'est établie que dans une université, une faculté, un organisme ou une revue. En cas de conflit, demander le guide local ou signaler l'écart. Aucun nombre de pages, taux de similarité, police, interligne, délai ou formulaire ne doit être inventé.

## Dossiers et plans spécialisés
- `these-doctorat/PROMPT.md` — thèse de doctorat.
- `memoire-master/PROMPT.md` — mémoire de master / DEA-DES selon le régime applicable.
- `memoire-licence/PROMPT.md` — mémoire de licence.
- `tfc-graduat/PROMPT.md` — travail de fin de cycle / graduat.
- `projet-protocole-recherche/PROMPT.md` — note conceptuelle, projet ou protocole de recherche.
- `article-scientifique/PROMPT.md` — article original, revue, étude de cas, article doctrinal ou note technique.
- `rapport-stage/PROMPT.md` — rapport de stage académique ou professionnel.
- `rapport-recherche/PROMPT.md` — rapport d'étude, d'évaluation, de terrain ou technique.
- `ouvrage-livre/PROMPT.md` — essai, ouvrage scientifique, manuel, guide ou vulgarisation.
- `document-administratif/PROMPT.md` — lettre, note, PV, compte rendu, circulaire, rapport ou recours administratif.
- `document-juridique/PROMPT.md` — consultation, note, mémoire, requête, projet de contrat ou acte à vérifier.
- `business-plan-projet/PROMPT.md` — plan d'affaires et dossier de projet entrepreneurial, associatif ou institutionnel.
- `support-pedagogique/PROMPT.md` — syllabus, plan de cours, leçon, module, manuel, TP et évaluation.

## Contrat d'exécution commun
Chaque prompt reçoit, selon le type : type exact, sujet/objet, discipline ou secteur, niveau, institution/organisme, destinataire, consignes officielles, objectif, sources et données, méthode, longueur souhaitée, style de citation, langue et format final. Les champs absents restent « à préciser »; ils ne sont jamais inventés.

Le moteur doit :
1. sélectionner exactement une typologie et charger uniquement son prompt maître;
2. demander les informations manquantes réellement indispensables;
3. proposer un plan conforme à cette typologie avant rédaction;
4. signaler les rubriques conditionnelles ou non applicables au lieu de les remplir artificiellement;
5. rédiger section par section en conservant la cohérence et la traçabilité;
6. effectuer les contrôles propres au type de document;
7. livrer le document et une courte liste des éléments à confirmer.

## Sources et prudence
Les canevas publiés par les établissements congolais montrent des pratiques concrètes, mais parfois différentes selon les facultés et les années académiques. Un rapport de stage, par exemple, doit relater les activités réellement réalisées ou observées et faire le bilan de l'expérience; il ne doit pas être transformé en mémoire. Les consignes d'une revue s'imposent à son article cible. Les exigences légales ou administratives doivent être vérifiées dans les textes et auprès des autorités compétentes.

## Intégration dans l'application
Les 13 fichiers `PROMPT.md` sont désormais importés statiquement par `src/lib/redaction-center/academic-prompts.ts` au moyen des imports Vite `?raw`. `getDocumentMasterPrompt()` sélectionne un seul dossier selon le type, le niveau et la catégorie du document. `src/lib/redaction-center/generation-prompt.ts` transmet ce prompt au générateur pendant la préparation du plan et les étapes de rédaction. Le modèle `support_pedagogique` est disponible dans l'atelier. Les tests `src/test/document-master-prompts.test.ts` contrôlent le routage des dossiers.

Cette intégration concerne le centre de rédaction de l'application; elle ne signifie pas que le modèle conversationnel BERSA-MICRO a appris ces prompts dans ses poids. Elle ne certifie pas non plus la conformité finale d'un document : le guide officiel local et la validation humaine restent prioritaires.

## Statut
La bibliothèque est chargée par le générateur de rédaction de l'application. Les guides institutionnels et sectoriels officiels doivent continuer à être ajoutés par établissement, faculté, organisme ou revue dès qu'ils sont disponibles.


## Traçabilité documentaire
Le registre [`SOURCES.md`](./SOURCES.md) recense les guides et documents publics consultés, leur portée et les limites de généralisation. Il distingue les documents institutionnels, les exemples méthodologiques et les modèles professionnels. Toute nouvelle exigence doit être accompagnée d'une source identifiable et d'un champ d'application précis.
