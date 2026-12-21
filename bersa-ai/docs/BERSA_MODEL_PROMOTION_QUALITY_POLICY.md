# BERSA-MICRO model-quality promotion policy

A candidate can pass artifact integrity and reproducibility checks without being ready for activation. These are deliberately separate decisions.

The independent validator always records the integrity result. It grants `promotionEligible: true` only when the research team supplies and passes a complete held-out quality policy. No thresholds are invented by the application.

## État vérifié du pilote MICRO (21 décembre 2026)
- Profil de référence courant : vocabulaire 4 096, dimension 96, 4 couches, FFN 384, contexte 512 tokens, soit 889 920 paramètres et 3 559 680 octets de poids FP32.
- L'ancien candidat `micro-50781015328-1` a été créé avec une architecture antérieure (123 776 paramètres). Il est conservé pour audit, mais le runtime actuel refuse de charger ces poids incompatibles.
- Le précontrôle du corpus `bersa-general-20261216` avec contexte 512 a confirmé 28 enregistrements admis, 5 rejetés, 563 exemples d'entraînement et 132 exemples de validation générés. Les cinq dossiers pilotes ayant des exemples d'entraînement sont général, éducation, sciences, droit-gouvernance et histoire-culture. Le dossier santé n'a pas d'exemple d'entraînement exploitable.
- Ces mesures de préparation ne valent pas validation du modèle ni autorisation d'activation. Le pointeur actif reste indépendant de tout candidat.

Configure all of the following in the protected GitHub Actions environment used by the validation workflow:

- `BERSA_QUALITY_MIN_VALIDATION_EXAMPLES`
- `BERSA_QUALITY_MIN_GROUP_VALIDATION_EXAMPLES`
- `BERSA_QUALITY_MAX_VALIDATION_LOSS`
- `BERSA_QUALITY_MAX_VALIDATION_PERPLEXITY`
- `BERSA_QUALITY_MAX_GROUP_LOSS`
- `BERSA_QUALITY_MAX_GROUP_PERPLEXITY`
- `BERSA_QUALITY_REQUIRED_LANGUAGES` (comma-separated)
- `BERSA_QUALITY_REQUIRED_DOSSIERS` (comma-separated)

If none are supplied, the candidate remains integrity-validated but cannot be promoted. A partial policy is rejected. The GitHub Actions validation workflows forward these values from the protected `bersa-training` Environment; define them as Environment Variables or Secrets (Variables are preferred because thresholds are not credentials). If any configured overall, language, or dossier threshold fails, the candidate remains inactive and the validator reports the exact failed gate.

Do not copy thresholds from examples or select them merely to make a candidate pass. The research team must define them from the intended French/other-language and dossier coverage, the held-out corpus, and the required response-quality evaluation. Promotion and rollback both require explicit quality approval.
