# Registre des exigences et contrôles BERSA-LM

**Branche contrôlée :** `icon-512.png`  
**Date du contrôle :** 20 décembre 2026  
**Règle de validation :** une étape n'est terminée que si le code, les tests et le fonctionnement réel satisfont ses critères. Un test logiciel ne prouve pas qu'un service distant, un corpus ou un modèle réel existe.

## Contraintes non négociables

- Préserver l'application BERSA, ses comptes, ses données et ses fonctions existantes.
- Aucun modèle tiers (ChatGPT, Claude, Gemini, Qwen ou autre) pour la génération finale de BERSA-LM.
- Aucun téléchargement ni exécution des poids du modèle sur le téléphone.
- Aucun abonnement payant ni serveur physique imposé à l'utilisateur.
- Les sites, publications et documents sont des sources à analyser, pas des réponses toutes faites.
- Ne jamais déclarer une acquisition, une extraction, une autorisation, une intégrité, une indexation, un entraînement ou une inférence réussis sans preuve.
- Ne pas commencer une étape dépendante avant validation de ses prérequis.

## Registre des étapes

| Étape | Exigence d'acceptation | Constat du contrôle | État |
|---|---|---|---|
| 1. Recherche | Chercher des pages web, publications, rapports, statistiques et documents ; classer selon la pertinence et le contenu, sans favoriser systématiquement les PDF. | Le moteur contient des requêtes multi-angles et un classement qui favorise les contenus substantiels. Un test réel exhaustif des résultats sur les différents domaines reste nécessaire. | PARTIEL — code présent, validation terrain incomplète |
| 2. Source originale | Ouvrir l'URL originale et conserver l'URL finale/provenance. Respecter les pages protégées et les vérifications humaines. | Le flux récupère l'URL finale ; l'interface prévoit l'ouverture de la source. Les challenges et accès humains ne doivent pas être contournés. | PARTIEL — code présent, tests réels par fournisseur à poursuivre |
| 3. Enregistrement | Le bouton Enregistrer doit récupérer le fichier lorsqu'un vrai fichier public est lié ; pour une page web, capturer le contenu utile et le convertir en DOCX, sans prétendre que la page HTML est le fichier original. | Le code distingue le téléchargement binaire et la capture web convertie en DOCX. Le DOCX conserve l'URL source ; le libellé d'interface a été clarifié. | PARTIEL — chemin logiciel présent, vérification réelle de plusieurs sources requise |
| 4. Quarantaine | Placer automatiquement le fichier/DOCX acquis dans la quarantaine, avec provenance et isolation utilisateur ; signaler les échecs. | Les chemins de téléchargement et de capture envoient les contenus à l'API de quarantaine ; les défis humains nécessitent une action de l'utilisateur. | PARTIEL — code présent, validation opérationnelle complète non établie |
| 5. Extraction/OCR | Extraire au moins 200 caractères exploitables ; OCR complet pour les pages scannées ; préserver l'original ; ne jamais considérer un OCR partiel comme complet. | OCR partagé, fast path texte PDF, reprise OCR et vérification du nombre de pages présents. Des documents réels restent en OCR partiel et des pages de notice/redirection sont trop courtes. | BLOQUÉ POUR LES DOCUMENTS CONCERNÉS |
| 6. Intégrité | Vérifier SHA-256, taille, original conservé et texte extrait ; refuser toute incohérence. | L'API vérifie les empreintes et tailles du texte et de l'original lors de la lecture/archivage. | CODE CONTRÔLÉ — vérification réelle par document obligatoire |
| 7. Droits et autorisation | Enregistrer auteur, licence, preuve et décision humaine ; séparer l'autorisation d'indexation des droits d'entraînement. Aucun droit ne doit être déduit du simple fait qu'une page est publique. | Le registre de droits et la validation humaine sont distincts ; l'absence de preuve approuvée laisse le document hors entraînement. | EN ATTENTE POUR LES SOURCES SANS VALIDATION |
| 8. Vérification | Afficher les motifs précis, permettre de relancer OCR ou retirer un document de la sélection ; ne pas affaiblir les contrôles pour débloquer la navigation. | Les messages de qualité, la reprise OCR et le retrait de la sélection sont présents ; le bouton Suivant après rapport de vérification est déverrouillé sans autoriser l'intégration invalide. | CODE CONTRÔLÉ — tests d'usage mobile à poursuivre |
| 9. Intégration/index | Indexer uniquement un contenu complet et intègre ; exiger une approbation humaine explicite ; séparer index de recherche et corpus d'entraînement. | Le code recontrôle le texte, l'original et les empreintes ; l'indexation de recherche est distincte de l'import d'entraînement. | CODE CONTRÔLÉ — aucun contournement autorisé |
| 10. Tokenizer/entraînement | Utiliser uniquement un corpus autorisé ; tokenizer appris sur les données approuvées ; entraînement traçable, reprenable, checkpoints et évaluation indépendante. | Pipeline logiciel présent, mais aucun tokenizer final ni poids entraînés et validés n'est confirmé. | BLOQUÉ — corpus et exécution réelle manquants |
| 11. Hébergement/inférence | Un hôte de calcul distant contrôlé par BERSA doit charger les poids entraînés et répondre au chat via connexion privée ; tester la vraie inférence. | Le code d'intégration distante existe, mais aucun hôte de calcul opérationnel ni modèle actif n'est confirmé ; le service peut répondre 503 sans configuration. | BLOQUÉ — infrastructure réelle absente |
| 12. Validation finale | Tests bout en bout depuis la recherche jusqu'à une réponse du modèle BERSA-LM, sans fournisseur tiers ni simulation. | Les tests CI valident le code ; ils ne prouvent ni corpus autorisé, ni modèle entraîné, ni inférence réelle. | NON VALIDÉ |

## Clarification des statuts de quarantaine

- `automatic_download` : fichier source effectivement téléchargé par BERSA.
- `automatic_page_capture` : contenu d'une page web capturé puis, dans le flux d'enregistrement, converti en DOCX. Ce n'est pas le téléchargement du fichier original éventuellement lié à la page.
- `manual_file_upload` : fichier importé depuis l'appareil ; son téléchargement initial depuis la source n'est pas vérifié par BERSA.
- `manual_text` : texte seul, sans fichier source téléchargé.
- `training_eligible = false` : document non admissible à ce stade. Ce statut ne doit jamais être transformé en approbation automatique ; la validation technique et les droits doivent être contrôlés séparément.

## Décision actuelle

**Aucun feu vert global.** Les étapes de collecte et de quarantaine ont des chemins logiciels présents, mais les documents qui échouent encore à l'extraction ou aux droits doivent être corrigés individuellement. L'entraînement et l'inférence réels restent bloqués tant qu'un corpus approuvé, des poids réellement entraînés et un hôte distant BERSA opérationnel ne sont pas établis.
