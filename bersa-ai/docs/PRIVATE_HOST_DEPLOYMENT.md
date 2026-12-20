# Déploiement du moteur privé BERSA-LM sur un hôte de calcul contrôlé par BERSA

Ce paquetage permet de lancer le runtime natif BERSA-LM dans un conteneur Bun sur un hôte Linux contrôlé par BERSA. Il ne télécharge aucun modèle tiers et ne contient aucun poids entraîné. Il n'ajoute aucun fournisseur d'inférence externe.

## Limites à connaître

- L'hôte doit rester allumé et connecté pour servir les réponses.
- Le débit CPU et la mémoire disponibles doivent être mesurés sur la machine réelle. Un GPU n'est pas exigé pour démarrer un pilote CPU, mais les performances ne sont pas garanties.
- Le moteur ne répondra pas tant qu'une version BERSA validée n'aura pas été entraînée, enregistrée et activée dans le registre PostgreSQL.
- Supabase reste utilisé comme registre de versions et de droits. Le dépôt GitHub n'est ni un serveur permanent ni un moteur d'inférence.
- Cloudflare continue d'héberger l'application BERSA ; il ne calcule pas les réponses du modèle.
- Le téléphone reste une interface : aucun téléchargement de poids ni calcul local n'est requis.

## Profil initial obligatoire

Le profil par défaut est désormais **BERSA-MICRO**. Les profils plus grands doivent être sélectionnés explicitement après validation des capacités et de la qualité. Ce choix configure uniquement le profil du moteur ; il ne crée pas les poids, n'active pas une version et ne prouve pas qu'un hôte est disponible.

## Préparation de l'hôte

1. Installer Docker Engine et le plugin Docker Compose sur un hôte Linux administré par BERSA.
2. Cloner le dépôt privé et sélectionner la branche `icon-512.png`.
3. Copier `.env.bersa-private-host.example` vers `.env.bersa-private-host`.
4. Renseigner l'URL Supabase, la clé `SUPABASE_SERVICE_ROLE_KEY` réservée au serveur et un jeton privé aléatoire d'au moins 32 caractères.
5. Protéger le fichier local et ne jamais le pousser sur GitHub, l'envoyer dans une conversation ou le placer dans le navigateur.

## Construire et démarrer

Depuis la racine du dépôt :

```bash
docker compose -f compose.bersa-private-host.yml build
docker compose -f compose.bersa-private-host.yml up -d
docker compose -f compose.bersa-private-host.yml logs -f bersa-lm-private-host
```

Le service écoute dans le conteneur sur le port 8788. Le port de l'hôte est lié à `127.0.0.1:8788` uniquement. Le volume Docker `bersa-model-artifacts` conserve les artefacts privés entre les redémarrages. Le chargeur refuse tout modèle sans version active, rapport de validation réussi, empreintes valides et correspondance d'architecture/tokenizer.

## Raccordement à l'application Cloudflare

Un tunnel ou reverse proxy HTTPS administré par BERSA doit acheminer les requêtes vers `http://127.0.0.1:8788`. Le service distant reste protégé par le jeton Bearer privé ; le port 8788 ne doit jamais être publié directement.

Dans les variables/secrets serveur du Worker Cloudflare, configurer :
- `BERSA_AI_BASE_URL` : URL HTTPS stable du tunnel privé ;
- `BERSA_AI_MODEL` : `BERSA-MICRO` pour le premier pilote ;
- `BERSA_AI_INTERNAL_TOKEN` : exactement le même secret que `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` sur l'hôte.

Le jeton doit rester exclusivement côté serveur. Le service utilise `/v1/models` et `/v1/chat/completions` avec authentification Bearer. Le contrôle de santé n'est positif que lorsqu'une version active est effectivement chargée.

## Prévol et acceptation

Le prévol doit mesurer sur l'hôte réel la mémoire disponible, la limite du conteneur, l'espace disque et les cœurs CPU. Les tailles d'artefacts et du tokenizer doivent provenir du plan réel, jamais de valeurs inventées.

Le premier feu vert exige une version Micro issue d'un entraînement traçable, une évaluation indépendante réussie, un manifeste et des poids intègres, un hôte mesuré, une connexion privée HTTPS, puis une réponse réellement générée par ces poids dans le chat BERSA. La compilation ou un endpoint de santé ne suffit pas.

## Sécurité

- Les sessions et conversations restent isolées par utilisateur.
- Les secrets d'administration restent côté serveur.
- Le moteur ne bascule pas automatiquement vers Gemini, ChatGPT, Claude ou une autre IA tierce.
- Les poids et checkpoints ne sont pas committés dans GitHub.
- Arrêter le service avec `docker compose -f compose.bersa-private-host.yml down`. Le volume persistant n'est pas supprimé par cette commande.
