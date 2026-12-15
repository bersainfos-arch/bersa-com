# Phase 1 — Résultats CI et blocages TypeScript

Date : 2026-12-15  
Branche : `icon-512.png`  
Dernier commit examiné : `a5f33ebc3e57e9be75f01b6e75b33f690f544ae7`

## Corrections de syntaxe déjà enregistrées
- `src/server.ts` : expression régulière du type MIME JSON corrigée.
- `bersa-ai/model/source-candidate-verification.ts` : expressions régulières de lecture des métadonnées corrigées et terminateur de tableau en double supprimé.
- `bersa-ai/model/streaming-durable-training.ts` : expressions régulières de validation du préfixe de checkpoint corrigées.

## Résultat du contrôle automatisé
Le workflow `CI — TypeScript, tests et build` a échoué pendant `bun run typecheck` sur le commit `a5f33ebc3e57e9be75f01b6e75b33f690f544ae7`. Les tests automatisés et le build ont été ignorés à cause de cet échec. Il serait incorrect de déclarer les changements validés.

## Blocages TypeScript détectés

Les diagnostics du compilateur concernent notamment :
- `adafactor-checkpoint.ts` : accès aux propriétés d'un index signature avec la notation point.
- `autograd-transformer-block.ts` : `GradientTape` importé comme type alors qu'il est instancié.
- `checkpoint.ts` : incompatibilité de type générique entre `Uint8Array<ArrayBufferLike>` et `Uint8Array<ArrayBuffer>`.
- `controlled-document-retrieval.ts` : type de contenu potentiellement indéfini.
- `dossier-pdf-extraction.ts` : incompatibilités avec les types PDF.js installés et accès aux métadonnées.
- `dossier-source-discovery.ts` : propriétés optionnelles passées explicitement avec `undefined`.
- `durable-training-runner.ts` et `streaming-durable-training.ts` : accès aux propriétés du journal via la notation point.
- `model/index.ts` : export nommé ambigu `BersaStoredCorpusTrainingOptions`.
- `stored-corpus-admission.ts` : index potentiellement indéfini.
- `stored-corpus-record-stream.test.ts` : résultat de lecture potentiellement nul.
- `stored-corpus-training.ts` : propriété optionnelle `dossierId` passée avec `undefined`.
- `training-session-store.ts` : première clé de checkpoint potentiellement indéfinie.

Ces diagnostics empêchent actuellement d'atteindre les étapes de tests et de build global. Certains touchent les modules d'entraînement et de corpus, et pas seulement le Chat. Ils doivent être corrigés sans affaiblir les contrôles TypeScript ni désactiver `strict`/`exactOptionalPropertyTypes`.

## Statut
- Audit du Chat : terminé pour le périmètre statique.
- Durcissement de la validation des demandes : code modifié, tests ajoutés.
- Phase 1 : **non validée**.
- Prochaine tâche : corriger les diagnostics TypeScript par groupes, relancer la CI, puis seulement exécuter les tests et le build.
- Aucun déploiement de production n'a été lancé.

## Résolution et nouveau contrôle — 15 décembre 2026

Les diagnostics TypeScript listés ci-dessus ont été corrigés sans désactiver les règles strictes. Les échecs de tests qui sont apparus ensuite ont également été traités : limites sérialisées de la mémoire conversationnelle, flux de génération sans pause après le dernier token, fixtures de provenance et de JSONL, couverture de validation, et ordre des contrôles d'artefacts tokenizer.

**Résultat final vérifié :** workflow CI `49595780855`, commit `c4086f8d14f7eaf3652b4e1fa6334b95c4a3fccf`, conclusion `success`. Étapes réussies : TypeScript, tests automatisés, tests du cœur conversationnel, tests du modèle et de l'entraînement BERSA, build de production, migration privée des mémoires et contrôle de configuration Worker.

Ce résultat ne prouve ni le déploiement en production, ni l'existence de poids BERSA-LM entraînés, ni le fonctionnement d'un hôte d'inférence privé. Aucun déploiement n'a été lancé. La phase 1 reste ouverte pour les essais bout en bout du moteur natif, l'authentification, l'annulation et la reprise.
## Vérification complémentaire du flux d'annulation — 15 décembre 2026

Un test a été ajouté dans `src/server.test.ts` pour vérifier qu'une annulation initiée par le client est propagée jusqu'au signal de la requête d'inférence privée. Le test a été exécuté avec succès dans le workflow CI `49596762132`, commit `11f9780e463225387ef5551d27cc8744f0af630f`.

Résultat du workflow : succès pour TypeScript, tests automatisés, tests du cœur conversationnel, tests BERSA-LM/entraînement et build de production.

La phase fonctionnelle reste ouverte : le moteur natif n'est pas raccordé dans l'environnement versionné, et il n'existe donc pas encore de test de bout en bout qui prouve qu'une question utilisateur est traitée par des poids BERSA-LM. La reprise automatique d'un flux déjà interrompu n'est pas non plus prouvée. L'authentification ne doit pas être rendue obligatoire sans décision produit, car le Chat prend actuellement en charge les visiteurs invités ; une revue du contrôle d'accès et des limites anti-abus reste nécessaire.
## Fermeture sûre des flux SSE annulés — 15 décembre 2026

L'inspection du flux a mis en évidence un risque de tentative d'écriture dans un contrôleur SSE déjà annulé. Les deux chemins concernés ont été corrigés :
- `src/server.ts` : le flux du fournisseur privé s'arrête proprement si la requête cliente est annulée ;
- `bersa-ai/src/native-chat-sse.ts` : le flux natif ne tente plus d'émettre d'erreur ni de marqueur final après annulation ou interruption du signal.

Un test couvre désormais la fermeture silencieuse du flux natif lorsque le signal d'annulation arrive pendant la génération. Le test d'intégration du serveur vérifie en complément la propagation du signal jusqu'à l'inférence privée.

**CI vérifiée :** workflow `49597345539`, commit `a45dd209fdcac3b3e116d06eb680020dc6f7b046`, conclusion `success` ; TypeScript, toutes les suites de tests et build réussis.

Limites restantes : pas de reprise automatique garantie si le flux est interrompu après réception partielle ; pas de test bout en bout avec un vrai artefact BERSA-LM ; pas de validation du contrôle d'accès en production. Aucun déploiement n'a été lancé.
## Limitation des requêtes — 15 décembre 2026

Le compteur local du Worker ne supprimait auparavant toutes les fenêtres actives dès que sa table dépassait 4 000 entrées, ce qui pouvait réinitialiser les limites des clients. Le nettoyage supprime désormais uniquement les fenêtres expirées et refuse de créer de nouvelles entrées lorsque la table atteint sa borne de sécurité. La limite existante est de 30 requêtes par adresse IP sur 60 secondes.

Un test vérifie que les 30 premières requêtes sont comptées et que la suivante est rejetée en HTTP 429. **CI réussie :** workflow `49597802112`, commit `1d3c6b80311d9089a9eb0176c8b3a0349f413b64`, TypeScript, tests, suites conversationnelles, entraînement et build réussis.

Limite importante : ce compteur reste en mémoire par instance Worker. Il ne constitue pas un quota global ou distribué et peut être réinitialisé lors d'un redémarrage ou varier entre instances. Une protection distribuée devra être conçue avant une exposition à grande échelle ; aucune liaison Durable Object ou autre infrastructure n'a été inventée.
## Détection des flux incomplets — 15 décembre 2026

Le client de streaming vérifie maintenant la présence du marqueur terminal SSE `[DONE]`. Si la connexion se ferme après avoir transmis du texte sans ce marqueur, le client lève une erreur explicite au lieu de déclarer la réponse terminée. Le texte déjà transmis est conservé par l'interface ; aucune relance automatique ne réémet la réponse partielle, ce qui évite les doublons. Un test dédié couvre cette fermeture prématurée.

Les fixtures de tests de rédaction longue ont été mises à jour pour refléter le protocole SSE réel et inclure le marqueur terminal.

**CI finale vérifiée :** workflow `49599061034`, commit `f19775eca2b349f39c55360847521e502a44702d`, conclusion `success`. TypeScript, tests automatisés (222), tests du cœur conversationnel (231), tests BERSA-LM/entraînement et build de production réussis.

Cette étape détecte la perte de connexion, mais ne réalise pas encore une continuation automatique de génération à partir du texte partiel. Une continuation sûre doit être une nouvelle requête explicite qui inclut le passage déjà reçu et demande au modèle de poursuivre sans le répéter ; elle reste à concevoir et tester. Aucun déploiement n'a été lancé.
## Continuation explicite des réponses interrompues — 15 décembre 2026

Le Chat dispose maintenant d'une action « Continuer » pour la dernière réponse interrompue. Elle conserve le message partiel, reconstruit le contexte des derniers échanges, puis envoie une consigne dédiée au moteur pour poursuivre sans répéter l'introduction ni les passages déjà rédigés. Les fragments sont ajoutés à la réponse existante ; un utilitaire supprime les chevauchements exacts entre la fin du texte conservé et le début du nouveau fragment. Si la continuation échoue ou est arrêtée, le texte cumulé reste disponible et le bouton peut être utilisé à nouveau.

L'état `interrupted` est persisté dans l'historique local et dans les charges utiles de synchronisation cloud. Des tests dédiés couvrent la jonction des fragments, la sauvegarde locale et la transmission cloud de cet état.

**CI vérifiée :** workflow `49600078042`, commit `f9d93a61f34d01cd39dfcb11d1ef96975066f71f`, conclusion `success`. TypeScript et build de production réussis ; suites exécutées : 33 fichiers / 222 tests, 30 fichiers / 237 tests, 77 fichiers / 342 tests, tous réussis.

Limites : l'instruction de continuation ne peut pas garantir qu'un modèle ne reformulera jamais une phrase déjà produite ; la suppression automatique ne traite que les chevauchements textuels exacts à la jonction. Le comportement complet doit encore être validé avec le vrai moteur BERSA-LM hébergé. L'infrastructure native, les poids du modèle et l'audit du contrôle d'accès restent ouverts. Aucun déploiement n'a été lancé.
## Continuation explicite des réponses — 15 décembre 2026

Le Chat dispose d'une action « Continuer » pour la dernière réponse interrompue. Le contexte transmis comprend les échanges précédents et le texte partiel de l'assistant, puis une instruction distincte demandant de poursuivre sans répéter ni réintroduire. Les nouveaux fragments sont ajoutés au texte existant ; un chevauchement exact à la jonction est supprimé.

Correction de fiabilité : l'état `interrupted` reste vrai pendant toute la continuation et n'est effacé qu'après réception d'un texte non vide et fermeture normale du flux. En cas de nouvelle interruption ou d'annulation, le texte reçu est conservé et l'action de reprise reste disponible. L'assemblage du contexte fait l'objet d'un test dédié ; la persistance locale de l'état interrompu est également testée.

**CI vérifiée :** workflow `49601084304`, commit `3407bfb053b3709e90086fc20c34c2a21f782380`, conclusion `success` ; TypeScript, tests automatisés, tests du cœur conversationnel, tests BERSA-LM/entraînement et build de production réussis.

Limites : cette continuation reste tributaire du service d'inférence privé. Aucun test réel avec les poids BERSA-LM n'est possible tant que le serveur privé et l'artefact du modèle ne sont pas raccordés. Le contrôle d'accès du Chat reste à auditer. Aucun déploiement de production n'a été lancé.
## Audit du contrôle d'accès du Chat — 15 décembre 2026

**Comportement confirmé dans le code et les tests :**
- Le Chat est actuellement accessible sans session Supabase ; un test d'intégration appelle le moteur privé sans jeton utilisateur et vérifie la réponse. Cela correspond au parcours invité présent dans l'interface.
- La route vérifie l'origine lorsqu'un en-tête `Origin` est fourni et rejette les origines différentes. En revanche, un appel sans en-tête `Origin` n'est pas rejeté.
- Le quota actuel est de 30 demandes par adresse IP et par minute dans la mémoire d'une instance Worker ; il n'est ni global ni durable.
- Le jeton interne du moteur privé est ajouté côté Worker et n'est pas fourni par le navigateur.

**Décision nécessaire avant modification :** faut-il conserver le Chat accessible aux visiteurs non connectés, ou imposer une session authentifiée ? Imposer l'authentification maintenant casserait le mode invité. Le contrôle d'origine seul ne constitue pas une authentification ni une protection complète contre l'abus automatisé. Avant une ouverture publique à grande échelle, il faudra une limitation distribuée (par exemple Durable Object ou service équivalent), des quotas d'usage et une surveillance des coûts. Aucun changement d'authentification ou de configuration Cloudflare n'a été effectué dans cet audit, afin de ne pas supprimer le mode invité sans accord produit.
## Validation de fin de flux entre Worker et moteur privé — 15 décembre 2026

L'audit a révélé que le client navigateur vérifiait déjà `[DONE]`, mais que les adaptateurs privés pouvaient ignorer ce marqueur et laisser le Worker annoncer une fin normale même si le moteur amont s'était interrompu. Le défaut a été corrigé aux deux niveaux :
- `local-provider.ts` exige maintenant le marqueur terminal du serveur d'inférence HTTP privé ;
- `service-binding-provider.ts` exige le marqueur terminal du service privé relié par Service Binding.

Une fermeture prématurée déclenche une erreur explicite après conservation des fragments déjà reçus. Les tests couvrent un flux tronqué pour chacun des deux transports et la terminaison sans saut de ligne final.

**CI vérifiée :** workflow `49601635684`, commit `ebd13f2407b3842b1d2ef2fe90f2a020a1760260`, conclusion `success` ; TypeScript, tests automatisés, tests du cœur conversationnel, tests BERSA-LM/entraînement et build de production réussis.

La chaîne logicielle détecte désormais les fermetures prématurées du navigateur jusqu'aux deux adaptateurs d'inférence privés. Le test en conditions réelles reste impossible tant que le serveur de calcul et les poids BERSA-LM ne sont pas disponibles. Aucun déploiement n'a été lancé.
