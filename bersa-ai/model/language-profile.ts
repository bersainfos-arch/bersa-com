/**
 * Language metadata and conservative text normalization for BERSA-LM.
 * This module does not claim reliable automatic language identification.
 */
export type BersaLanguageScript = "latin" | "arabic" | "other";

export interface BersaLanguageProfile {
  readonly code: string;
  readonly name: string;
  readonly script: BersaLanguageScript;
  readonly normalization: "NFC";
}

const PROFILES: readonly BersaLanguageProfile[] = [
  { code: "fr", name: "Français", script: "latin", normalization: "NFC" },
  { code: "ln", name: "Lingála", script: "latin", normalization: "NFC" },
  { code: "sw", name: "Kiswahili", script: "latin", normalization: "NFC" },
  { code: "kg", name: "Kikongo", script: "latin", normalization: "NFC" },
  { code: "lua", name: "Tshiluba", script: "latin", normalization: "NFC" },
  { code: "en", name: "English", script: "latin", normalization: "NFC" },
  { code: "pt", name: "Português", script: "latin", normalization: "NFC" },
  { code: "es", name: "Español", script: "latin", normalization: "NFC" },
  { code: "ar", name: "العربية", script: "arabic", normalization: "NFC" },
  { code: "und", name: "Langue non déterminée", script: "other", normalization: "NFC" },
];

const PROFILE_BY_CODE = new Map(PROFILES.map((profile) => [profile.code, profile]));

export function listBersaLanguageProfiles(): readonly BersaLanguageProfile[] {
  return PROFILES;
}

export function getBersaLanguageProfile(code: string): BersaLanguageProfile | undefined {
  return PROFILE_BY_CODE.get(code.trim().toLowerCase());
}

/**
 * Normalize Unicode composition and line endings without stripping accents,
 * diacritics, punctuation, or language-specific characters.
 */
export function normalizeBersaText(text: string): string {
  if (typeof text !== "string") throw new Error("BERSA language input must be text.");
  return text.normalize("NFC").replace(/\r\n?/g, "\n");
}

/** Normalize spacing for indexing while preserving paragraph boundaries. */
export function normalizeBersaTextForIndex(text: string): string {
  return normalizeBersaText(text)
    .split("\n")
    .map((line) => line.replace(/[\t\f\v ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface BersaScriptObservation {
  readonly latinLetters: number;
  readonly arabicLetters: number;
  readonly otherLetters: number;
  readonly suggestedScript: BersaLanguageScript;
}

/** Script heuristic only; it cannot distinguish languages sharing a script. */
export function observeBersaScript(text: string): BersaScriptObservation {
  let latinLetters = 0;
  let arabicLetters = 0;
  let otherLetters = 0;
  for (const character of normalizeBersaText(text)) {
    if (!/\p{L}/u.test(character)) continue;
    if (/\p{Script=Latin}/u.test(character)) latinLetters += 1;
    else if (/\p{Script=Arabic}/u.test(character)) arabicLetters += 1;
    else otherLetters += 1;
  }
  const maximum = Math.max(latinLetters, arabicLetters, otherLetters);
  const suggestedScript: BersaLanguageScript = maximum === 0
    ? "other"
    : latinLetters === maximum ? "latin"
      : arabicLetters === maximum ? "arabic" : "other";
  return { latinLetters, arabicLetters, otherLetters, suggestedScript };
}
