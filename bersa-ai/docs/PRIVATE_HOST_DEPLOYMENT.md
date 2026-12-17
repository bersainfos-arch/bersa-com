# Déploiement du moteur privé BERSA-LM sur un ordinateur contrôlé par BERSA

Ce paquetage permet de lancer le runtime natif BERSA-LM dans un conteneur Bun sur un ordinateur Linux contrôlé par BERSA. Il ne télécharge aucun modèle tiers et ne contient aucun poids entraîné. Il n'ajoute aucun fournisseur d'inférence externe.

## Limites à connaître

- L'ordinateur doit rester allumé et connecté pour servir les réponses.
- Le débit CPU et la mémoire disponibles doivent être mesurés sur la machine réelle. Un GPU n'est pas exigé pour démarrer un pilote CPU, mais les performances ne sont pas garanties.
- Le moteur ne répondra pas tant qu'une version BERSA-LM validée n'aura pas été entraînée, enregistrée et activée dans le registre PostgreSQL.
- Supabase reste utilisé comme registre de versions et de droits. Le dépôt GitHub ne sert ni de serveur permanent ni de stockage de conversations.
- Cloudflare continue d'héberger l'application BERSA ; il ne calcule pas les réponses du modèle.
- Le port du conteneur est publié uniquement sur l'interface locale de l'ordinateur. Ne l'exposez pas directement à Internet.

## Préparation

1. Installer Docker Engine et le plugin Docker Compose sur un ordinateur Linux administré par BERSA.
2. Cloner le dépôt privé et sélectionner la branche `icon-512.png`.
3. Copier `.env.bersa-private-host.example` vers `.env.bersa-private-host`.
4. Renseigner dans ce fichier l'URL du projet Supabase, la clé `SUPABASE_SERVICE_ROLE_KEY` réservée au serveur et un jeton aléatoire privé d'au moins 32 caractères.
5. Protéger le fichier local : `chmod 600 .env.bersa-private-host`. Ne jamais le pousser sur GitHub, l'envoyer dans une conversation ou le placer dans le navigateur.

## Construire et démarrer

Depuis la racine du dépôt :

```bash
docker compose -f compose.bersa-private-host.yml build
docker compose -f compose.bersa-private-host.yml up -d
docker compose -f compose.bersa-private-host.yml logs -f bersa-lm-private-host
```

Le service écoute dans le conteneur sur le port 8788. Le port de l'hôte est lié à `127.0.0.1:8788` uniquement. Le volume Docker `bersa-model-artifacts` conserve les artefacts privés entre les redémarrages. Le système refuse de charger un modèle si le registre ne contient pas une version active dont les poids, le tokenizer, le manifeste et le rapport d'évaluation sont valides.

## Raccordement à l'application Cloudflare

Un tunnel ou reverse proxy HTTPS administré par BERSA doit acheminer les requêtes vers `http://127.0.0.1:8788`. Le service distant doit rester protégé par le jeton Bearer privé ; ne publiez jamais le port 8788 directement.

Dans les variables/secrets serveur du Worker Cloudflare, configurer :
- `BERSA_AI_BASE_URL` : URL HTTPS stable du tunnel privé ;
- `BERSA_AI_MODEL` : `BERSA-LM-110M` ;
- `BERSA_AI_INTERNAL_TOKEN` : exactement le même secret que `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` sur l'hôte.

Le jeton doit rester exclusivement côté serveur. Le service utilise `/v1/models` et `/v1/chat/completions` avec authentification Bearer. Le contrôle de santé ne devient « prêt » que lorsqu'une version active est effectivement chargée.

## Prévol avant entraînement

Sur l'ordinateur réel, exécuter le prévol après avoir créé et monté le volume d'artefacts. Les valeurs de taille requise du disque et du tokenizer doivent venir du plan d'entraînement et des artefacts attendus ; ne pas les inventer :

```bash
docker compose -f compose.bersa-private-host.yml exec \
  -e BERSA_PREFLIGHT_REQUIRED_DISK_BYTES=<octets_calcules> \
  -e BERSA_PREFLIGHT_MAX_TOKENIZER_BYTES=<octets_calcules> \
  bersa-lm-private-host bun run bersa:host:preflight
```

Remplacer les deux valeurs par les tailles calculées à partir du plan d'entraînement et du tokenizer prévu ; ne pas copier des valeurs arbitraires. Le prévol mesure RAM libre, limite mémoire du conteneur, espace disque et cœurs CPU. Il ne démarre pas l'entraînement et ne modifie pas le registre.

## Sécurité et état

- L'application BERSA doit continuer à vérifier la session de chaque utilisateur avant d'autoriser une génération.
- Les poids ne sont chargés qu'après vérification du registre, des empreintes SHA-256, de l'architecture, du tokenizer et du rapport d'évaluation.
- Les corpus restent soumis aux preuves de droits et à la validation prévue ; l'OCR ou une licence absente ne vaut jamais autorisation d'entraînement.
- Le moteur ne bascule pas automatiquement vers Gemini, ChatGPT, Claude ou Workers AI si le service privé est indisponible.
- Pour arrêter le service : `docker compose -f compose.bersa-private-host.yml down`. Le volume persistant n'est pas supprimé par cette commande.

Ce paquetage prépare un hôte. Il ne crée pas de capacité matérielle, ne fabrique pas de poids entraînés et ne prouve pas encore une génération de bout en bout. La validation finale exige un prévol réel, un pilote d'entraînement autorisé, une version activée et une réponse produite par ces poids sur le chat BERSA.
