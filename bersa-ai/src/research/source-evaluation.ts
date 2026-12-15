/** Source-quality protocol shared by research and long-form writing prompts. */
export function buildSourceEvaluationRules(): string[] {
  return [
    "Hiérarchiser les sources : textes officiels et décisions originales, publications scientifiques évaluées, institutions reconnues, puis sources secondaires.",
    "Pour chaque source, vérifier l'auteur ou l'institution, le titre, la date, la juridiction ou le domaine, et l'adéquation avec l'affirmation.",
    "Distinguer une source consultée directement d'une référence seulement mentionnée par une autre publication.",
    "Ne jamais transformer un résultat de recherche ou un extrait en preuve complète sans consulter le document pertinent.",
    "Signaler les liens inaccessibles, les dates incertaines, les références incomplètes et les divergences entre sources.",
    "Ne jamais inventer de page, de DOI, de numéro de décision, de date, d'auteur ou de citation.",
    "Conserver les références utiles au fil des sections pour éviter les pertes et les répétitions dans la bibliographie finale."
  ];
}
