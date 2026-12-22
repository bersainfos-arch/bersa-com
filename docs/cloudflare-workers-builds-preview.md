# Cloudflare Workers Builds — déploiements de prévisualisation

## Pourquoi les branches de préparation échouent

Workers Builds peut injecter `WRANGLER_CI_MATCH_TAG` dans un build de branche non-production. Dans certains cas, cette valeur désigne un tag de prévisualisation qui ne correspond à aucun Worker existant. Wrangler compare alors ce tag avec le Worker connecté et arrête le déploiement en affichant :

`The name in your wrangler.json file (...) must match the name of your Worker.`

Ce message peut donc apparaître même lorsque le champ `name` du fichier Wrangler est correct. Il ne faut pas renommer le Worker de production pour contourner ce contrôle.

## Réglage permanent dans Cloudflare

Dans **Workers & Pages → bersa → Settings / Builds** (les libellés peuvent varier selon l'interface) :

1. Conserver le nom du Worker de production : `bersa`.
2. Pour le champ **Preview command** uniquement, utiliser exactement :
   `bun run deploy:cloudflare:preview`
   Ne pas ajouter `--config .output/server/wrangler.json` : Workers Builds fournit une configuration redirigée dans `.wrangler/deploy/config.json`, que Wrangler doit conserver.
3. Conserver la commande de production séparée et inchangée. Ne pas appliquer la suppression de variable à la production.
4. Si les déploiements de prévisualisation ne sont pas nécessaires, désactiver les preview deployments est une alternative.

Le script de prévisualisation retire uniquement `WRANGLER_CI_MATCH_TAG` du processus Wrangler, puis exécute `wrangler@4.135.0 preview`. Cette commande crée ou met à jour la Preview de la branche et fournit son URL stable ainsi qu'une URL propre au déploiement. Elle ne modifie pas le nom du Worker et ne déploie pas cette version sur le trafic de production. Worker Previews exige Wrangler 4.135.0 ou une version ultérieure.

## Vérification

Après le changement Cloudflare, relancer un build de la branche de préparation. Le log doit afficher `Preview URL`, `Unique Deployment URL` et `Success: Build completed`. Vérifier ensuite que le Worker de production `bersa` n'a pas changé de version active. Vérifier ensuite que le Worker de production `bersa` n'a pas changé de version active.

Référence du problème Wrangler/Workers Builds : https://github.com/cloudflare/developer-platform/issues/100
