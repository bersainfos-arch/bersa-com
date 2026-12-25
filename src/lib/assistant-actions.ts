export const assistantActions = [
  ["correct", "Corriger"],
  ["rephrase", "Reformuler"],
  ["summarize", "Résumer"],
  ["expand", "Développer"],
  ["humanize", "Humaniser"],
  ["translate", "Traduire"],
  ["clarify", "Clarifier"],
  ["develop_ideas", "Développer les idées"],
  ["improve", "Améliorer le style"],
  ["shorten", "Raccourcir"],
  ["tone", "Changer le ton"],
  ["punctuation", "Corriger la ponctuation"],
  ["structure", "Améliorer la structure"],
  ["outline", "Créer un plan"],
  ["continue", "Continuer le texte"],
] as const;
export function writingTarget(text: string, selection: { from: number; to: number; text: string }) {
  return selection.from !== selection.to && selection.text.trim() ? selection.text : text;
}
export function safeLink(value: string) {
  try { const url = new URL(value); return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null; } catch { return null; }
}