# Phase 2 — Disponibilité du moteur natif BERSA

Date : 15 décembre 2026  
Branche : `icon-512.png`  
Périmètre : lecture du code et de la configuration versionnée uniquement. Aucun contrôle de production et aucun déploiement.

## Conclusion

Le code du moteur natif existe, mais **aucun raccordement opérationnel n'est configuré dans le dépôt**. Le Chat ne peut donc pas encore générer une réponse avec BERSA-LM. Le comportement actuel attendu est un refus explicite avec HTTP 503, sans bascule silencieuse vers Workers AI ou un autre modèle tiers.

## Constats vérifiés

### 1. Passerelle Cloudflare

Dans `wrangler.jsonc`, les liaisons déclarées sont :
- `AI` : liaison Workers AI ;
- `ASSETS` : ressources statiques.

Aucune liaison `BERSA_NATIVE_COMPUTE` ni liaison R2 d'artefacts BERSA n'est déclarée. Aucune variable `BERSA_AI_BASE_URL` ou `BERSA_AI_MODEL` n'est déclarée dans les variables versionnées.

Le handler `src/server.ts` sélectionne :
1. `BERSA_NATIVE_COMPUTE` si le Service Binding existe ;
2. à défaut, le serveur privé `BERSA_AI_BASE_URL` + `BERSA_AI_MODEL` ;
3. sinon, répond HTTP 503 avec un message d'indisponibilité.

La liaison `AI` Workers AI n'est pas utilisée pour les réponses du Chat. Les tests du serveur vérifient ce comportement fail-closed.

### 2. Composants natifs déjà présents

Le dépôt contient :
- `bersa-ai/src/native-provider.ts` : adaptation du runtime BERSA-LM au contrat de génération ;
- `bersa-ai/src/native-engine-manager.ts` : chargement, cycle de vie et déchargement du modèle ;
- `bersa-ai/src/native-compute-service.ts` : composition d'un service natif depuis un magasin d'artefacts ;
- `bersa-ai/src/r2-native-compute-service.ts` : chargement depuis un bucket R2 fourni par l'hôte ;
- `bersa-ai/src/native-compute-handler.ts` : endpoints privés de santé et de génération ;
- `bersa-ai/src/service-binding-provider.ts` : transport privé Worker-vers-Worker.

Le service natif exige une mesure explicite de la mémoire disponible avant de charger le modèle. Le gestionnaire ne télécharge pas de modèle et ne choisit pas de poids automatiquement.

### 3. Dépendances non disponibles dans le dépôt

Aucun élément versionné ne permet de confirmer :
- un hôte de calcul BERSA prêt à exécuter le runtime ;
- un budget RAM mesuré sur cet hôte ;
- un bucket R2 d'artefacts relié au service natif ;
- un artefact de poids BERSA-LM entraîné et validé ;
- un tokenizer final correspondant aux poids ;
- un manifeste de version active ;
- une liaison privée entre la passerelle et le service d'inférence.

## Décision technique

Ne pas ajouter de faux Service Binding, de nom de service supposé, de bucket fictif ou de variables de production inventées. Cela risquerait de casser le déploiement existant sans rendre le modèle disponible.

La voie préférée reste un hôte de calcul contrôlé par BERSA, avec magasin d'artefacts privé, budget mémoire mesuré, modèle validé et liaison privée. Le Service Binding Cloudflare ne doit être ajouté que si la cible de calcul retenue est réellement un autre Worker compatible ; il ne fournit pas à lui seul un GPU ni une capacité d'exécution native.

## Prochaine séquence obligatoire

1. Choisir et rendre disponible l'hôte de calcul privé (matériel ou serveur contrôlé par BERSA).
2. Mesurer sa RAM disponible et sa capacité de calcul avec un benchmark reproductible.
3. Vérifier la compatibilité réelle du runtime natif avec cet environnement.
4. Publier un premier artefact d'essai et son tokenizer correspondant dans un stockage privé.
5. Lancer le service natif en réseau privé et valider son endpoint de santé.
6. Relier la passerelle du Chat au service privé, puis effectuer un test de bout en bout.
7. Ne considérer le Chat comme opérationnel qu'après réception d'une réponse effectivement générée par les poids BERSA-LM validés.

## Statut

- Code de passerelle : présent et testé en CI.
- Composants d'inférence natifs : présents, non déployés.
- Configuration de liaison privée : absente.
- Artefact entraîné : non confirmé.
- Chat BERSA-LM opérationnel : non démontré.
- Déploiement : non effectué.
