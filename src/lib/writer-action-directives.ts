export type WriterAction =
  | "write" | "correct" | "rephrase" | "reformulate" | "continue" | "shorten" | "expand" | "generate"
  | "outline" | "summarize" | "humanize" | "improve" | "references" | "translate" | "suggest" | "academic" | "cv"
  | "clarify" | "develop_ideas" | "tone" | "punctuation" | "structure";

const directives: Record<WriterAction, string> = {
  write: "Rédige le document demandé avec une structure claire, un contenu précis et une conclusion adaptée.",
  generate: "Rédige le document demandé en développant réellement le sujet, avec une progression logique et des paragraphes substantiels.",
  academic: "Rédige un travail académique rigoureux : problématique, objectifs, méthode, analyse, discussion et conclusion selon le genre demandé.",
  correct: "Corrige uniquement l'orthographe, la grammaire, la syntaxe et la ponctuation. Conserve le sens, les informations, la structure et le ton. Ne résume pas et n'ajoute pas de contenu.",
  rephrase: "Reformule le texte pour améliorer la fluidité et la précision sans changer le sens, les faits, les noms, les dates ou les références.",
  reformulate: "Reformule le texte pour améliorer la fluidité et la précision sans changer le sens, les faits, les noms, les dates ou les références.",
  continue: "Continue le texte à partir de son dernier passage, sans répéter ce qui précède. Respecte le ton, la structure et la logique du document.",
  shorten: "Raccourcis le texte en conservant les idées essentielles, les faits, les nuances et les références utiles.",
  expand: "Développe le texte en approfondissant les idées, les explications et les transitions, sans répétition ni fait inventé.",
  outline: "Produis un plan hiérarchisé, équilibré et adapté au sujet, à la discipline et au type de document.",
  summarize: "Résume fidèlement le contenu en faisant ressortir les idées principales, les arguments et les conclusions, sans ajouter d'information.",
  humanize: "Rends le texte naturel, fluide et lisible, sans tics de langage artificiels ni emphase, tout en conservant strictement son sens.",
  improve: "Améliore le style, la fluidité, l'élégance et la précision de la rédaction sans altérer les faits ni les références.",
  clarify: "Clarifie les phrases et les passages ambigus avec des formulations simples et précises. Préserve toutes les idées, les faits et les nuances ; n'ajoute aucune information.",
  develop_ideas: "Développe les idées déjà présentes en explicitant leur logique, leurs implications et leurs liens. N'invente aucun fait, exemple présenté comme réel ou référence.",
  tone: "Réécris le texte selon le ton expressément demandé par l'utilisateur. Conserve les informations, le sens et les références.",
  punctuation: "Corrige uniquement la ponctuation, les espaces typographiques et les signes de ponctuation. Ne modifie ni le vocabulaire, ni le sens, ni la structure des phrases.",
  structure: "Améliore l'organisation du texte, l'ordre des idées, les paragraphes, les titres et les transitions. Préserve les faits, les arguments et les références.",
  references: "Établis une bibliographie structurée à partir des seules notices bibliographiques vérifiables fournies. N'invente ni auteur, ni titre, ni année, ni DOI, ni pagination. Distingue les métadonnées Crossref de la lecture du texte intégral.",
  translate: "Traduis fidèlement dans la langue demandée, en conservant le sens, le registre, la structure et les noms propres. Ne commente pas la traduction.",
  suggest: "Fais un diagnostic ciblé du texte et formule des suggestions concrètes et hiérarchisées. Ne réécris pas tout le document.",
  cv: "Rédige ou améliore un CV professionnel lisible, avec rubriques adaptées au profil. N'invente aucune expérience, formation, compétence, langue ou réalisation ; signale les informations manquantes.",
};

export function writerActionDirective(action: string): string {
  return directives[action as WriterAction] ?? directives.generate;
}
