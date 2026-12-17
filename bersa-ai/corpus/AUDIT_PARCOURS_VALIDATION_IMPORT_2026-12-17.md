# BERSA-LM — audit du parcours de validation et d'import

**Date :** 17 décembre 2026  
**Branche :** `icon-512.png`  
**Projet Supabase vérifié :** `bersa-com`  
**Type d'intervention :** inspection en lecture seule du code et des schémas ; aucun droit n'a été accordé et aucune donnée de corpus n'a été importée.

## 1. Métadonnées et preuves sont séparées

La table `bersa_ai_source_candidates` contient l'identité de la notice, son URL canonique, son titre, son fournisseur, un extrait et les dates de découverte. Elle ne contient pas de champ de licence ou de preuve juridique.

Le registre distinct `bersa_ai_source_rights_reviews` contient :
- la décision humaine (`approved`, `rejected`, `revoked`) ;
- la catégorie d'autorisation ;
- l'identifiant du compte réviseur authentifié ;
- l'URL et la description de la preuve ;
- les confirmations d'utilisation commerciale et dérivée ;
- le lien vers la décision antérieure remplacée.

Cette séparation est cohérente : une notice découverte n'est pas automatiquement une source autorisée.

## 2. Parcours applicatif réellement présent dans le code

### Lecture des notices et décisions

Route : `GET/POST /api/bersa-corpus-review`

Le serveur :
1. vérifie l'origine et la session Supabase ;
2. exige que l'identifiant utilisateur soit présent dans `BERSA_TRAINING_OPERATOR_USER_IDS` ;
3. limite les lectures à un dossier et 200 notices ;
4. limite les décisions à 12 par minute et par opérateur ;
5. transmet au registre l'identité de l'utilisateur authentifié, sans accepter un réviseur arbitraire fourni par le navigateur ;
6. enregistre les décisions dans le registre append-only et vérifie la décision antérieure lors d'une modification.

Une approbation exige une preuve HTTP(S), une catégorie d'autorisation reconnue, ainsi que les confirmations d'utilisation commerciale et dérivée. Ces cases ne remplacent pas l'examen juridique du document et de sa licence.

### Import des textes

Route : `POST /api/bersa-corpus-import`

Le serveur :
- exige une session et le même contrôle d'opérateur ;
- accepte au maximum 5 Mio par requête et 1 000 lignes par import ;
- utilise le bucket privé configuré ;
- re-vérifie la décision de droits actuelle pour chaque enregistrement ;
- n'enclenche pas l'entraînement.

Le flux d'import attend les champs documentés dans le guide opérateur, dont l'identifiant exact de notice et l'URL de source. Il ne faut pas placer une décision de droits dans le JSONL : le serveur la relit dans le registre.

## 3. Contrôle d'accès Supabase

Les quatre tables BERSA auditées ont RLS activé et aucune politique de table n'est définie actuellement. Les fonctions RPC de registre sont limitées au rôle serveur `service_role`. Le parcours HTTP passe par le serveur et vérifie la session et la liste d'opérateurs avant d'appeler ces fonctions.

**Conséquence :** ne pas ajouter de politiques publiques ou `authenticated` par commodité. Toute évolution de l'accès direct depuis le navigateur devra faire l'objet d'une conception séparée et d'un audit RLS.

## 4. Ce que signifie réellement `training_eligible = false`

La fonction de découverte impose explicitement `trainingEligible=false` à toute notice synchronisée. Le registre de droits renvoie lui aussi `trainingEligible=false` : une approbation humaine seule ne transforme donc pas magiquement la notice en exemple d'entraînement.

L'admission effective se produit plus tard, lors de l'import et du contrôle du corpus : le code d'ingestion exige une décision actuelle `approved` et récupère sa preuve dans le registre. Le préflight relit ensuite les droits de chaque enregistrement stocké.

Ne pas modifier manuellement le booléen pour faire passer une notice en entraînement.

## 5. Garde de préparation avant MICRO

Le workflow de readiness est un contrôle en lecture seule. Il exige un corpus déjà importé, contrôle les manifestes, les répartitions train/validation/test, la présence du français dans les dix dossiers et le registre de droits actuel, puis calcule les exemples générés réellement.

Seuils configurés :
- au moins 1 000 exemples générés par dossier ;
- au moins 10 000 exemples générés au total.

Le workflow MICRO relance le préflight avant de commencer. Il produit un candidat de modèle, sans activation automatique. Le pilote MICRO n'est pas l'entraînement du modèle cible BERSA-LM.

## 6. Blocage actuel confirmé

À la date de cet audit :
- 262 notices candidates ;
- aucune décision de droits ;
- aucun objet dans le bucket de corpus ;
- aucune version de modèle ;
- aucun corpus prêt à passer le préflight.

Le code du parcours de validation et d'import existe. Le blocage immédiat est l'absence de vérification humaine des documents exacts, de textes autorisés et d'un corpus importé.

## 7. Actions suivantes, dans l'ordre

1. Renseigner dans l'environnement Cloudflare la liste des UUID des opérateurs autorisés, uniquement après vérification des comptes concernés.
2. Se connecter à BERSA avec un compte autorisé et vérifier que la route de revue renvoie bien les notices.
3. Examiner chaque document et sa licence exacte avant toute décision.
4. Enregistrer uniquement les décisions justifiées et leurs preuves.
5. Préparer les textes JSONL conformes au schéma, puis les importer par la route dédiée.
6. Lancer le workflow de readiness et corriger chaque motif de rejet.
7. Déclencher MICRO uniquement après un préflight réussi et une confirmation explicite.

Aucune étape ci-dessus n'autorise à inventer un UUID, une preuve, une licence ou une approbation.
