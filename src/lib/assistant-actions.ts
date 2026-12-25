export type AssistantActionOption = readonly [string, string];

const selectionActions = [
  ["correct", "Corriger"],
  ["rephrase", "Reformuler"],
  ["summarize", "Résumer"],
  ["expand", "Développer"],
  ["humanize", "Humaniser"],
  ["translate", "Traduire"],
] as const;

const documentActions = [
  ["correct", "Corriger"],
  ["improve", "Améliorer le style"],
  ["summarize", "Résumer"],
  ["outline", "Créer un plan"],
  ["continue", "Continuer"],
  ["humanize", "Humaniser"],
] as const;

export const assistantActions = [
  ...selectionActions,
  ["improve", "Améliorer le style"],
  ["outline", "Créer un plan"],
  ["continue", "Continuer"],
] as const;

export function contextualAssistantActions(hasSelection: boolean): readonly AssistantActionOption[] {
  return hasSelection ? selectionActions : documentActions;
}

export function writingTarget(text: string, selection: { from: number; to: number; text: string }) {
  return selection.from !== selection.to && selection.text.trim() ? selection.text : text;
}
export function safeLink(value: string) {
  try { const url = new URL(value); return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null; } catch { return null; }
}