# BERSA roadmap (reconstruction)
## Génération documentaire — demande actuelle
- [ ] Reconnecter tous les formats au flux authentifié, corriger la progression et sauvegarder chaque partie
- [ ] Agrandir les formulaires, importer les plans et rétablir les deux panneaux sans doublon
- [ ] Vérifier génération connectée, reprise, transfert et affichage mobile ; corriger les erreurs de compilation
## Finalisation demandée maintenant
- [ ] Corriger sauvegarde Writer réelle, bouton mobile visible et notes/zoom stables
- [ ] Vérifier CV guidé, formats rapides et barrière du deuxième CV sans contournement direct
- [ ] Restaurer authentification et quota serveur de l’Assistant ; vérifier une réponse réelle
- [ ] Réparer Google géré et relais Cloudflare ; retour externe dépend de l’adresse autorisée
- [ ] Tests, vérification mobile et sauvegarde du code
## Finalisation CV, atelier et Google
- [ ] CV : étapes guidées, aperçu après finalisation, stages avec début/fin, typographie et couleurs compactes
- [ ] Enregistrement local et exports réels CV / rédaction, avec sélecteur système si disponible
- [ ] Atelier : zoom adapté = 100 %, notes ancrées, interligne et commandes cohérents
- [ ] Google : activer et vérifier la connexion gérée ; adresse Cloudflare externe en attente
- [ ] Tests ciblés, parcours mobile et sauvegarde GitHub
## Demande actuelle : BERSA Writer CV
- [ ] Intégrer personnalisation, champs, rubriques et aperçu mobile sans modifier les modèles existants
- [ ] Placer les commandes de sauvegarde et téléchargement au-dessus et en dessous de l’aperçu
- [ ] Mettre le modèle sans photo en septième position et l’exclure du diaporama de cinq secondes
- [ ] Tester saisie, sauvegarde, export et vérifier les deux alertes de lecture de fichiers
## Current request: workshop opening fit and visible controls
- [ ] Fit real workshop text to screen on opening without changing document margins
- [ ] Expose revision/reference tabs and fit reset; correct orientation geometry and zoom limits
- [ ] Test signed-in opening, editing and controls at mobile widths
## Current request: independent mobile DocumentViewer
- [x] Create typed A4 block pagination, page footnotes and scoped WPS-style reader
- [x] Implement fit-to-text, anchored pinch, double tap and inertial pan
- [x] Verify example and controls at 360px–430px without changing existing pages — browser Pointer Events tested; physical phone gestures not verified
## Current request: secure Gemini and Groq services
- [x] Connect Gemini securely and verify both provider credentials without exposing values
- [x] Wire Gemini writing and Groq audio transcription in server-only authenticated flows
- [x] Verify connected workshop generation and audio transcription with real input
- [ ] Restore native Gemini Google-search grounding through bearer-compatible connection (current compatibility endpoint rejects the search tool)
## Demande actuelle : commandes des captures et marges internes
- [x] Ruban sur une seule ligne défilante, espacement compact et outils courants prioritaires — vérifié à 360px
- [ ] Remplacer Accueil / Insérer par les outils des captures sans doublons
- [ ] Placer en-têtes, pieds et notes dans la surface blanche de chaque page
- [ ] Vérifier les commandes sur document réel, téléphone et exports
- [x] Vérifier saisie, gras, taille, interligne, notes renumérotées, marges internes, saut de page et téléchargement PDF à 360px et sur ordinateur
- [x] Corriger insertion de fichier au curseur, conservation des notes et options de première page/numérotation DOCX
- [ ] Essayer séparément scanner, signature, colonnes, toutes les commandes de tableau et exports de documents longs
## Corrections demandées, dans l’ordre
- [x] Accueil : recherche, photo reliée au profil, quatre cartes, catalogue et menus des documents
- [x] CV : aperçus ajustés, vignettes compactes, sauvegarde locale vérifiée à 360px
- [ ] Fichiers, bibliothèque, formations et opportunités : affiches et options de partage
- [ ] Découvrir : médias, auteurs, options, réactions réelles
- [ ] Atelier : commandes, pièces jointes, exports et mise en forme
- [ ] Anti-plagiat : analyse rigoureuse et rapport sourcé (aucune détection inventée)
- [ ] Gestion : classement des modèles par domaine

- [ ] Unifier l’ouverture et Rédaction sur le papier avec Assistant, sans deuxième atelier
- [ ] Vérifier et verrouiller la gestion et les abonnements au seul administrateur propriétaire
- [ ] Accueil en trois espaces : haut préservé, atelier Word visible et cinq destinations fixes en bas
- [ ] Supprimer les mentions technologiques des libellés publics sans modifier les documents utilisateurs
- [ ] Examiner les trois alertes de lecture communautaire sans réduire l’accès public légitime
- [x] Accueil compact, menu à trois traits et papier dégagé des commandes persistantes
- [x] Paiement manuel livres : demande non payée, confirmation admin, contrôle d’accès et tests de signature 60 secondes
- [ ] Vérification acheteur réelle avant/après : consentement de connexion refusé ; ne pas relancer sans accord
- [x] Date de naissance privée à l’inscription
- [ ] SMS inscription/connexion : fournisseur et configuration d’envoi manquants
- [x] Services IA au-dessus du papier, audio envoyé automatiquement, correction réelle mesurée à 2,41 secondes (pas de garantie universelle)
- [x] Formations d’auteurs : publication, inscription, accès et téléchargement après validation (catalogue vide)
- [x] Diaporamas des 20 dernières publications avec média fourni, intervalle de 4 secondes
- [x] Profils modifiables, profils d’auteurs et contact consenti
- [x] Réglages : partage, installation lorsque disponible, support
- [ ] Traduire les interfaces en 25 langues et mémoriser la préférence par compte et sur cet appareil
- [x] Gestion : statistiques utilisateurs/revenus, messages et base documentaire de l’Assistant
- [x] Abonnements compacts et devises de paiement sans taux inventé
- [x] Assistant unifié : marque et menus, papier modifiable, actions IA, audio/fichiers, mise en forme et petits écrans
- [ ] Inscription téléphone : champ et vérification SMS intégrés ; envoi des codes bloqué par configuration SMS manquante. E-mail conservé.
- [x] Publication de livres par utilisateurs, résumé validé, contrôle Gestion et téléchargement protégé par achat identifié
- [ ] Vérification acheteur avant/après paiement : bloquée par absence de session acheteur autorisée ; aucun paiement réel confirmé.
- [x] Base abonnements : 5 formules + grille de prix USD, demandes, quota IA côté serveur
- [x] Page Abonnements (prix, durées, comparaison, quota restant, souscription avec vérification)
- [x] Accueil sans photo, sans diaporama, sans téléphone ; signature ajoutée
- [x] Inscription sans téléphone, confirmation et affichage du mot de passe
- [x] Avertissement quota avec formules disponibles (prix + conversations/jour)
- [x] Assistant : indicateur permanent du quota (utilisé, restant, date de renouvellement)
- [x] Activation des abonnements dans Gestion
- [x] Opportunités et candidatures (publication, vérification, dépôt de candidature)
- [x] Assistant en streaming, fenêtre quota
- [ ] Écran de démarrage + /signup /login /app /admin, menu latéral
- [x] Accueil / et /app réduit à l’éditeur IA Word, commande en bas et ouverture textuelle 2 s + 2 s
- [x] Éditeur Word riche partagé (Tiptap, mise en forme, notes textuelles, table des matières, export)
- [ ] Conversations de l'assistant enregistrées et reprises
- [x] Prix des formules modifiables par l'administrateur
- [ ] Mes documents (partage public révocable, commentaires), profil enrichi, badges
- [ ] Formations (modules, inscription, progression)
- [ ] Bibliothèque 12 domaines
- [ ] Paramètres (25 langues, mode sombre, confidentialité, règlement)
- [x] Admin statistiques réelles
- [ ] Paiement automatique — en attente des clés d'un service de paiement
- [x] Basculer l'IA (Assistant, dictée) sur la clé Gemini gratuite, sans crédit Lovable

## Current request: speed and real documents
- [x] New home at opening; direct writing link and no repeated opening phrases
- [x] Back through previous steps with final fallback to new home
- [x] Remove home navigation and duplicate workshop access from Discover
- [x] Import and publish editable Word templates; replace sample cards when published
- [x] Open real recent documents and import device Word/PDF content
- [x] Automatic page separators and mobile workspace sizing
- [ ] Verify signed-in home → editor → import and back, and template publication
## Demande actuelle : Assistant, Word, CV, bouton retour
- [x] Assistant : plus de recherche web forcée (quota 429), essai de plusieurs modèles gratuits — vérifié avec la clé gratuite
- [x] Atelier Word remis comme avant le changement de pagination d'hier
- [x] CV : écran d'enregistrement avec choix du format puis du dossier — vérifié à 360px (téléchargement Word)
- [x] Bouton retour « ❮ » partout où il y a un retour

## Demande actuelle : génération guidée et reprise
- [ ] Analyse sans texte 4 s ; recherche réelle minimum 7 s ; plan seul minimum 5 s et validation
- [ ] Plans par format, rédaction sans titres doublés, bibliographie sourcée et finalisation
- [ ] Papier multipage, commandes fixes, Étapes = plan, Document verrouillé, reprise après retour
- [ ] Restaurer contrôle authentifié/quota, tester flux réel et enregistrer les changements

## Demande actuelle : fidélité des documents importés
- [ ] Corriger les styles forcés du papier, les espaces et les tableaux importés
- [ ] Afficher le lecteur et son impression avec les dimensions et styles conservés
- [ ] Vérifier les imports, l’édition et le papier sur ordinateur et téléphone
