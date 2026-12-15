# Serveur privé d'inférence BERSA

Ce dossier fournit un point de départ reproductible pour exécuter un modèle ouvert sous contrôle de BERSA. Il ne déploie rien automatiquement et ne modifie pas l'application de production.

## Architecture

Application BERSA (Cloudflare Worker) → HTTPS privé/protégé → vLLM → poids du modèle hébergés sur le serveur BERSA.

Le serveur vLLM expose une API compatible OpenAI. L'adaptateur `bersa-ai/src/local-provider.ts` utilise cette interface et transmet le jeton uniquement depuis le Worker.

## Prérequis

- Serveur Linux avec Docker Engine et Docker Compose.
- GPU NVIDIA compatible avec les versions CUDA/vLLM utilisées et mémoire vidéo suffisante pour le modèle choisi. Pour Qwen2.5-7B en précision standard, prévoir une carte de classe 24 Go VRAM ou davantage selon la longueur de contexte et la charge.
- Pilotes NVIDIA et NVIDIA Container Toolkit installés.
- Une adresse HTTPS publique ou un tunnel privé contrôlé par BERSA pour joindre le serveur depuis Cloudflare Workers.

## Démarrage sur le serveur

1. Créer un fichier `.env` sur le serveur uniquement (ne jamais le committer) avec :
   - `BERSA_AI_INTERNAL_TOKEN` : secret aléatoire long.
   - `BERSA_MODEL_ID=Qwen/Qwen2.5-7B-Instruct`
   - `BERSA_SERVED_MODEL_NAME=bersa-core`
   - éventuellement `HUGGING_FACE_HUB_TOKEN` si le dépôt du modèle l'exige.
2. Le cache des poids est conservé dans le volume Docker `bersa-model-cache` : le téléchargement initial ne sera pas répété à chaque redémarrage, sauf changement de modèle ou suppression du volume.
3. Lancer `docker compose up -d`.
4. Vérifier localement `http://127.0.0.1:8000/health` et `/v1/models`.
5. Tester une génération réelle avant de raccorder l'application :
   ```bash
   set -a
   source .env
   set +a
   bash infra/bersa-inference/smoke-test.sh
   ```
   Le script vérifie l'identifiant du modèle puis demande une vraie réponse texte à `/v1/chat/completions`. Il ne révèle jamais le jeton.
6. Placer obligatoirement un accès HTTPS authentifié entre Cloudflare et vLLM. Le port du modèle reste lié à localhost ; ne pas l'exposer directement à Internet.
7. Configurer dans l'environnement secret du Worker :
   - `BERSA_AI_BASE_URL` = URL HTTPS du point d'accès protégé, sans chemin `/v1`.
   - `BERSA_AI_MODEL=bersa-core`.
   - `BERSA_AI_INTERNAL_TOKEN` = même secret que vLLM.
8. Redémarrer/redéployer le Worker puis tester une conversation réelle et consulter les journaux serveur.

## Sécurité et limites

- Ne pas mettre les secrets dans `wrangler.jsonc`, GitHub, le code client ou un fichier commité.
- Le compose lie le port à `127.0.0.1` : il faut un proxy/tunnel HTTPS authentifié avant de raccorder le Worker.
- La configuration GPU suppose NVIDIA. Elle ne convient pas à un serveur CPU seul.
- Qwen2.5-7B est un modèle de départ ouvert, pas un modèle entraîné par BERSA. BERSA contrôlera l'hébergement, le routage, la mémoire, les données et les évaluations ; la création d'un modèle fondamental propriétaire nécessitera ensuite des données, des chercheurs et un budget de calcul distincts.
- Aucun modèle ne sera opérationnel en production tant que le serveur n'aura pas été installé, sécurisé et testé.
