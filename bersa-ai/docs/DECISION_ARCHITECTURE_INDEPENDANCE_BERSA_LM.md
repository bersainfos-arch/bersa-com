# Décision d’architecture — indépendance BERSA-LM

Date : 17 décembre 2026  
Branche de référence : `icon-512.png`  
Dépôt : `bersainfos-arch/bersa-com`

## Décision

BERSA-LM est développé comme un moteur d’IA appartenant au projet BERSA. Aucun fournisseur d’inférence IA commercial ou tiers ne doit être requis pour répondre aux conversations, traiter les documents ou produire des textes.

Les services déjà utilisés par BERSA restent les seuls services externes obligatoires de l’architecture actuelle :

- **GitHub** : code source, historique, contrôles automatisés et déploiements.
- **Cloudflare** : hébergement actuel de l’application, routage et protection. Cloudflare n’est pas considéré comme le cerveau ni comme une dépendance définitive du moteur.
- **Supabase** : authentification, données applicatives, isolation des utilisateurs, stockage documentaire privé et registre des versions du modèle.

Aucun nouveau compte auprès d’Oracle, Kaggle, Render, Hugging Face ou d’une plateforme équivalente ne doit être exigé pour poursuivre le développement.

## Interdictions techniques

1. Ne pas ajouter Gemini, OpenAI, Anthropic/Claude, Workers AI ou un autre service d’inférence tiers comme moteur de secours.
2. Ne pas télécharger un grand modèle sur le téléphone Android de l’utilisateur ni présenter le téléphone comme serveur d’entraînement.
3. Ne pas remplacer, reconstruire ou supprimer l’application BERSA existante, ses données, ses parcours ou ses fonctions.
4. Ne jamais présenter un prototype, un modèle initialisé aléatoirement, un corpus découvert ou un test de compilation comme un modèle BERSA-LM entraîné et opérationnel.
5. Ne pas activer un modèle sans poids réels, tokenizer compatible, manifeste vérifié, empreintes valides et rapport d’évaluation approuvé.
6. Ne jamais entraîner le modèle sur un document dont les droits ne sont pas établis et approuvés.

## Architecture cible

```
Application BERSA existante
        |
        v
API et identité BERSA
        |
        +---- Supabase : comptes, RLS, documents privés, registre
        |
        +---- Recherche documentaire publique : sources vérifiables
        |
        v
Interface stable du moteur BERSA-LM
        |
        v
Runtime privé BERSA + artefacts versionnés
        |
        v
Réponse en flux vers l’utilisateur
```

Cloudflare héberge actuellement l’application et relaie les requêtes. Le runtime du modèle doit rester portable : il doit pouvoir être déplacé sur un ordinateur ou serveur administré par BERSA sans réécrire l’interface, les données ou le contrat API.

## Réalité matérielle et ordre de réalisation

Le dépôt contient des composants préparatoires pour le runtime, le prévol de capacité, le corpus et le service privé. Cela ne fournit pas de puissance de calcul. Le téléphone Android actuellement utilisé n’est pas une plateforme réaliste pour entraîner ou servir un modèle conversationnel généraliste de qualité.

Tant qu’aucun ordinateur ou serveur adapté n’est disponible :
- poursuivre les composants qui ne nécessitent pas d’inférence lourde : collecte de métadonnées, contrôle des licences, OCR borné, déduplication, préparation et validation du corpus, recherche publique, tests et sécurité ;
- conserver les données et les artefacts dans les services BERSA existants, sans exposer de clés privées au navigateur ;
- préparer un petit pilote d’entraînement mesuré, mais ne pas le lancer en production sur une capacité fictive ;
- indiquer clairement dans l’interface si le moteur de génération n’est pas encore disponible.

## Critères de mise en service

BERSA-LM ne peut être déclaré opérationnel qu’après :
1. mesure réelle de la RAM, du CPU et du stockage de l’hôte ;
2. corpus approuvé avec preuves de droits et séparation train/validation/test ;
3. tokenizer et poids effectivement produits ;
4. validation indépendante de la qualité, des langues et des risques de mémorisation ;
5. enregistrement d’une version immuable et vérification de ses empreintes ;
6. chargement réussi du modèle dans le runtime privé ;
7. test de bout en bout depuis le chat BERSA avec authentification et isolation des utilisateurs ;
8. vérification que l’absence du moteur produit un état explicite, sans réponse inventée ni bascule vers un fournisseur tiers.

Cette décision préserve l’indépendance recherchée tout en distinguant clairement le code déjà préparé, les capacités réellement disponibles et les travaux qui nécessitent encore du matériel.
