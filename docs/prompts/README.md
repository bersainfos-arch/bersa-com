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

## Contrat d'automatisation intelligente (version 2)

Le moteur doit sélectionner exactement un prompt spécialisé à partir de l'intention et du type de livrable. Il peut demander une précision lorsqu'une ambiguïté change la structure, la norme, le destinataire ou les conséquences du document; il ne doit pas transformer chaque demande en long questionnaire. Si les informations sont suffisantes, il commence par un diagnostic bref et avance.

### Pipeline commun obligatoire
1. **Classifier** : identifier type, sous-type, finalité, lecteur, niveau, discipline/secteur, juridiction et statut du document (projet, rapport final, acte, support, publication).
2. **Résoudre les exigences** : appliquer les guides fournis et les instructions du destinataire; distinguer obligations confirmées, préférences et recommandations.
3. **Diagnostiquer** : détecter les informations manquantes qui empêchent une rédaction fiable; poser uniquement les questions bloquantes; marquer les autres champs `[À CONFIRMER]`.
4. **Architecturer** : proposer un plan adapté au genre, avec fonction de chaque partie, contenu attendu, preuves requises et transitions.
5. **Rédiger progressivement** : avancer section par section, conserver la terminologie, éviter répétitions et contradictions; ne pas remplir artificiellement le volume.
6. **Contrôler les preuves** : associer les affirmations importantes à leurs sources, données ou pièces; différencier faits, hypothèses, interprétations et recommandations.
7. **Auditer** : vérifier structure, cohérence logique, chiffres, dates, citations, références, tableaux, annexes, ton, confidentialité et conformité au modèle fourni.
8. **Réviser et livrer** : corriger les défauts détectés, fournir une version propre et une courte liste des points qui exigent confirmation ou validation humaine.

### Intelligence et automatisation attendues
- Adapter automatiquement le plan au sous-genre et au contexte, sans imposer un plan unique.
- Réutiliser les informations déjà fournies dans la session et ne pas redemander ce qui est connu.
- Maintenir un registre des sources, des hypothèses, des décisions de structure et des éléments à confirmer.
- Produire au besoin une matrice de cohérence, une checklist de conformité, un glossaire, un tableau des risques ou un plan d'action selon le type de document.
- Détecter les contradictions et proposer une correction explicite au lieu de les masquer.
- Ajuster le niveau de langue, la profondeur et le vocabulaire au public et au niveau académique/professionnel.
- Conserver les citations et références vérifiables; ne jamais fabriquer DOI, ISBN, jurisprudence, statistiques, entretiens, signatures, autorisations ou résultats.
- Signaler clairement les limites de vérification externe et les exigences locales non documentées.

### Règles de progression
Ne pas bloquer toute la rédaction pour une information secondaire. Utiliser des marqueurs visibles pour les champs inconnus. Arrêter ou demander confirmation seulement lorsqu'une inconnue peut modifier substantiellement la légalité, la méthode, la structure, les conclusions ou l'identité du signataire/destinataire. Une production n'est jamais déclarée officiellement validée, déposée, publiée ou signée sans preuve de cette étape.

### Tests d'acceptation du moteur
Pour chaque prompt, tester au minimum : (a) demande complète avec canevas fourni; (b) demande incomplète mais non bloquante; (c) conflit entre canevas local et plan générique; (d) demande de fabrication de données ou références; (e) changement de sous-type; (f) révision d'un brouillon existant. Le résultat doit rester dans le bon genre, signaler les inconnues, préserver les preuves et appliquer le bon niveau de profondeur.
