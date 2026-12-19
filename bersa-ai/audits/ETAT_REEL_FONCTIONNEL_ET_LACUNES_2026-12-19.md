# BERSA-LM — état fonctionnel, composants existants et lacunes à fermer

Date : 19 décembre 2026
Branche auditée : `icon-512.png`

## Décision générale

Ne pas reconstruire BERSA et ne pas ajouter de dépendance à ChatGPT, Gemini, Claude ou à un fournisseur d'inférence tiers. L'application Cloudflare reste le plan de commande et l'interface mobile. Supabase reste le stockage persistant et le registre. GitHub conserve le code, les tests et les workflows de calcul temporaires.

Le dépôt contient déjà une grande partie du moteur natif. Le blocage principal est le raccordement opérationnel entre le chat, le moteur, le modèle candidat et le stockage. Une fonction présente dans le dépôt n'est pas considérée comme opérationnelle tant qu'elle n'est pas appelée par le parcours réel et testée de bout en bout.

## Inventaire vérifié dans le code

| Domaine | Éléments présents | État réel |
|---|---|---|
| Interface et transport du chat | `streamHostedBersaResponse`, route `/api/bersa-ai/chat`, streaming SSE | Le transport existe. Il ne prouve pas que le modèle natif répond. |
| Recherche documentaire | `public-web-research.ts`, recherche multilingue et synthèse expérimentale | Recherche disponible séparément du moteur génératif. |
| Architecture du modèle | Transformer BERSA-LM-110M et profils MICRO/NANO/SMALL/BASE/PLUS | Spécifications et code d'exécution présents ; aucun poids entraîné validé n'est démontré. |
| Calcul natif | tenseurs Float32, attention causale, autodiff, AdamW, génération autoregressive, KV cache | Fondations et tests synthétiques présents ; débit réel non mesuré sur une cible de production. |
| Stockage | adaptateur Supabase Storage et registre PostgreSQL | Adaptateurs présents ; bucket, politiques et disponibilité des artefacts doivent être vérifiés dans le projet réel. |
| Chargement du modèle | chargeur actif, vérification SHA-256, manifeste, tokenizer, rapport de validation | Présent ; exige une version activée et validée. |
| Entraînement | workflow GitHub Actions MICRO, checkpoints, tokenizer, shards et rapport vers Supabase | Présent ; exécution réelle sur un corpus réel non confirmée. |
| Service natif | handler HTTP, santé, chat SSE, gestionnaire du moteur, composition Supabase | Présent comme composition logicielle, mais pas raccordé au chemin du chat principal. |
| Téléphone | interface web et stockage distant | Le téléphone n'a pas à télécharger ni exécuter le modèle. |

## Lacunes opérationnelles prioritaires

### 1. Le chat n'appelle pas la composition Supabase native

Le parcours actuel du chat appelle `/api/bersa-ai/chat`. Le serveur sait utiliser un Service Binding `BERSA_NATIVE_COMPUTE` ou une adresse privée `BERSA_AI_BASE_URL`, mais il ne construit pas la composition `createBersaSupabaseNativeComputeService` dans ce parcours. Le fichier `wrangler.jsonc` ne déclare pas de Service Binding de calcul.

À créer : une passerelle d'inférence réellement déployable dans l'environnement serverless retenu, qui utilise le registre PostgreSQL et les artefacts Supabase sans exposer la clé service-role au navigateur.

### 2. Le profil MICRO n'est pas encore une solution de chat validée

Le profil MICRO est nettement plus petit que le modèle cible 110M. Il peut servir de banc d'essai technique et de premier candidat entraînable, mais sa qualité linguistique et sa vitesse ne sont pas établies. Le pilote enregistre un candidat ; il ne l'active pas automatiquement. Le chargeur actif exige un rapport d'évaluation tenu à l'écart de l'entraînement, positif et non vide.

À créer/vérifier : un parcours complet candidat → évaluation indépendante → validation explicite → activation réversible → chargement par le chat. Aucun candidat ne doit être activé sur la seule base d'un entraînement réussi.

### 3. Calcul serverless : ne pas confondre stockage et puissance de calcul

Supabase Storage conserve les poids et checkpoints ; il n'exécute pas le modèle. Cloudflare Worker orchestre le chat, mais le chargement du modèle 110M dépasse le budget mémoire normal du Worker. Les runners GitHub Actions sont temporaires et conviennent aux tâches batch de durée bornée, pas à un serveur de chat permanent.

À créer : une exécution d'inférence serverless séparée, avec profil mémoire et durée CPU bornés, et des tests de charge. Le premier essai doit viser MICRO, pas charger le modèle 110M dans le Worker principal. Toute limite réelle de CPU/mémoire doit être mesurée sur le service choisi ; aucun quota gratuit illimité ne doit être présumé.

### 4. File de tâches durable

Les opérations de corpus, OCR, entraînement et évaluation doivent pouvoir reprendre après fermeture du navigateur. Les données sont déjà persistées dans Supabase, mais un mécanisme unifié de tâches avec états, bail/lease, tentatives, progression, reprise et idempotence doit être vérifié et complété.

À créer : une file durable Supabase pour les tâches longues, avec un exécuteur compatible GitHub Actions ou fonction serverless, et une interface mobile de suivi. Les tâches de calcul ne doivent pas dépendre de la présence du téléphone.

### 5. Séparation des états

Conserver des états distincts et vérifiables :
- document conservé en quarantaine ;
- extraction/OCR techniquement vérifiée ;
- document importé dans le corpus ;
- admissibilité à l'entraînement décidée séparément ;
- entraînement exécuté ;
- candidat évalué ;
- version activée ;
- chat ayant réellement généré une réponse avec cette version.

Une étape ne doit jamais être marquée terminée par simple présence d'un fichier ou d'une ligne en base.

## Architecture cible sans ordinateur côté utilisateur

1. Téléphone : interface BERSA uniquement.
2. Cloudflare : authentification, API, contrôle d'accès, orchestration et streaming.
3. Supabase Database : registre, état des tâches, décisions et versions.
4. Supabase Storage : originaux, textes extraits, corpus autorisé, checkpoints, tokenizer, poids et rapports.
5. GitHub Actions : calcul batch temporaire et automatisations déclenchées/pilotées par des tâches persistées.
6. Exécuteur d'inférence serverless distinct : chargement d'une version BERSA validée et réponse au chat.

Le téléphone ne télécharge pas de modèle et ne fournit pas de RAM au serveur.

## Ordre de réalisation et critères de feu vert

1. **Passerelle d'inférence** : ajouter le service serverless séparé et le relier au handler natif Supabase ; test HTTP santé et génération.
2. **MICRO de bout en bout** : préparer un corpus de test autorisé, entraîner un candidat, enregistrer les checkpoints et reprendre après interruption.
3. **Évaluation et activation** : jeu tenu à l'écart, métriques non nulles, validation explicite, activation et retour arrière testés.
4. **Chat réel** : le chat principal appelle la passerelle, reçoit du texte généré par les poids actifs et conserve les conversations isolées par utilisateur.
5. **File de tâches** : tâches durables, progression mobile, reprises et absence de doublons.
6. **Montée en capacité** : benchmarker chaque profil avant d'augmenter taille, contexte ou nombre de tokens.

## Règles de vérité

- Les tests synthétiques ne prouvent pas un entraînement scientifique.
- Un candidat enregistré n'est pas un modèle actif.
- Un statut HTTP 200 de l'application n'est pas une preuve de génération native.
- Une recherche web ou une synthèse de sources n'est pas une réponse générée par BERSA-LM.
- Le stockage Supabase ne constitue pas une capacité de calcul.
- Ne jamais afficher le feu vert global avant un test réel de chat avec les poids BERSA actifs.
