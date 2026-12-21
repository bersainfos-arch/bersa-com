# BERSA-MICRO model-quality promotion policy

A candidate can pass artifact integrity and reproducibility checks without being ready for activation. These are deliberately separate decisions.

The independent validator always records the integrity result. It grants `promotionEligible: true` only when the research team supplies and passes a complete held-out quality policy. No thresholds are invented by the application.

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
