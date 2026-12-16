# BERSA AI — moteur indépendant

> **Architecture de référence en vigueur — 16 décembre 2026 : calcul distant indépendant contrôlé par BERSA.**
> Le téléphone et le navigateur sont uniquement l'interface. Ils ne téléchargent ni n'exécutent les poids du modèle. BERSA-LM ne doit dépendre ni de ChatGPT, Claude, Gemini, Qwen hébergé, WebLLM, Workers AI ou d'une API d'inférence tierce. Cloudflare peut héberger l'application BERSA existante, mais pas l'inférence du modèle. La référence unique est [ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md](./docs/ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md).

## Rôle de BERSA AI

BERSA AI est le sous-système d'intelligence artificielle de Berceau du Savoir. Il doit rester intégré à l'application BERSA existante sans remplacer son interface, ses comptes, son historique, ses fonctions de rédaction ou ses données.

Le parcours cible est : interface BERSA → passerelle authentifiée → service de calcul distant BERSA → runtime natif et poids BERSA-LM validés. La recherche documentaire publique fournit des sources au modèle ; elle ne remplace pas le moteur de génération.

## Code présent

- Architecture native Transformer BERSA-LM-110M et calcul du nombre de paramètres.
- Tokenizer BPE déterministe et sérialisation versionnée.
- Préparation de corpus, contrôle des droits, séparation entraînement/validation/test.
- Pipeline d'entraînement, checkpoints, reprise, évaluation et export de candidats.
- Manifeste de tenseurs, empreintes SHA-256, registre de versions et chargement contrôlé.
- Runtime natif borné, contrôle de mémoire, génération token par token, streaming SSE et annulation.
- Adaptateurs et contrats de transport privé ; protection des endpoints distants par jeton interne et HTTPS.\n- Stockage privé des artefacts sur disque pour un hôte BERSA Node/Bun, avec permissions restrictives, écriture atomique et refus des liens symboliques.\n- Composition du service natif avec le stockage local et mesure dynamique de la RAM libre de l'hôte et du quota cgroup v1/v2 avant le chargement.
- Recherche documentaire publique multi-sources et interface de chat existante.

Ces éléments valident une base logicielle. Ils ne constituent pas un modèle entraîné ni un service opérationnel.

## Ce qui n'est pas encore disponible

- Aucun hôte de calcul distant BERSA n'est actuellement confirmé comme disponible et mesuré. Le code de stockage local et de mesure RAM est prêt à être installé sur un tel hôte, mais il n'en crée pas un.
- Aucun corpus de production suffisant et intégralement autorisé n'est confirmé.
- Aucun poids BERSA-LM issus d'un entraînement réel et évalué n'est confirmé.
- Aucun tokenizer final appris sur le corpus réel ni version active de production n'est confirmé.
- Aucun raccordement de bout en bout à un serveur de calcul BERSA opérationnel n'est confirmé.
- BERSA Image reste un chantier distinct ; aucun modèle indépendant de génération d'images entraîné n'est disponible.

En l'absence d'un hôte BERSA, le modèle ne peut pas effectuer d'inférence distante. Aucun test synthétique, commit ou build ne doit être présenté comme un entraînement réel.

## Sécurité et règles de déploiement

- Les conversations et documents privés ne sont jamais publiés dans GitHub.
- Les secrets restent exclusivement côté serveur ; aucune clé privilégiée n'est livrée au navigateur.
- Les serveurs distants doivent utiliser HTTPS et un jeton privé.
- Le chargement doit vérifier les empreintes, le manifeste, l'architecture, le tokenizer et le rapport de validation.
- Les limites de contexte, mémoire, taille de requête, concurrence, génération, délais et annulation sont appliquées côté serveur.
- Aucun déploiement, migration de production, collecte massive ou achat n'est lancé sans autorisation explicite.

## Contrôles récents

Les tests du runtime, de l'annulation du streaming, de la validation des endpoints, du précontrôle mémoire et du transport HTTP natif sont ajoutés. Le commit `a05f99e5b53102d6f96da4707dca9a9c1022f479` a passé le CI complet (run `49743457657`) : TypeScript, tests automatisés, tests conversationnels, tests des modèles et de l'entraînement, build de production et contrôle d'indépendance. Le run a aussi confirmé que la migration de mémoire privée n'a pas été appliquée.

Ce succès valide le code et les tests uniquement. Il ne confirme ni l'existence d'un serveur, ni l'entraînement, ni la disponibilité de poids réels.

## Prochain ordre de travail

1. Vérifier les migrations et le stockage dédié des artefacts sans toucher aux données de production.
2. Disposer d'un hôte de calcul contrôlé par BERSA et mesurer sa RAM réellement disponible, son CPU, son disque et son réseau.
3. Finaliser le stockage privé adapté à cet hôte et effectuer un pilote de chargement.
4. Constituer un corpus autorisé, entraîner un petit pilote, puis mesurer la qualité et le débit avant de lancer le modèle 110M.
5. Entraîner, évaluer et publier une version BERSA-LM vérifiée.
6. Raccorder le chat existant au serveur distant et réaliser les tests de bout en bout, d'isolation des comptes et de charge.
7. Commencer BERSA Image après validation du moteur textuel.

Les anciens prototypes WebLLM/Qwen et les anciennes propositions GitHub+navigateur sont conservés uniquement comme historique. Ils ne représentent pas l'architecture active.
