export type DocumentWritingScript =
  | "latin" | "arabic" | "hebrew" | "cyrillic" | "greek"
  | "devanagari" | "bengali" | "thai" | "han" | "hiragana-katakana"
  | "hangul" | "ethiopic" | "other";

export type DocumentWritingProfile = {
  language: string;
  script: DocumentWritingScript;
  direction: "ltr" | "rtl";
  confidence: "high" | "medium" | "low";
};

const SCRIPT_RANGES: Array<{ script: DocumentWritingScript; pattern: RegExp }> = [
  { script: "arabic", pattern: /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/gu },
  { script: "hebrew", pattern: /[\u0590-\u05ff]/gu },
  { script: "cyrillic", pattern: /[\u0400-\u052f]/gu },
  { script: "greek", pattern: /[\u0370-\u03ff]/gu },
  { script: "devanagari", pattern: /[\u0900-\u097f]/gu },
  { script: "bengali", pattern: /[\u0980-\u09ff]/gu },
  { script: "thai", pattern: /[\u0e00-\u0e7f]/gu },
  { script: "han", pattern: /[\u3400-\u4dbf\u4e00-\u9fff]/gu },
  { script: "hiragana-katakana", pattern: /[\u3040-\u30ff]/gu },
  { script: "hangul", pattern: /[\uac00-\ud7af]/gu },
  { script: "ethiopic", pattern: /[\u1200-\u137f]/gu },
  { script: "latin", pattern: /[A-Za-z\u00c0-\u024f]/gu },
];

const LANGUAGE_MARKERS: Record<string, string[]> = {
  "fr-FR": [" le ", " la ", " les ", " des ", " une ", " est ", " dans ", " pour ", " avec ", " vous ", " nous ", " que "],
  "en-US": [" the ", " and ", " is ", " are ", " this ", " that ", " with ", " for ", " you ", " have ", " from "],
  "es-ES": [" el ", " la ", " los ", " las ", " una ", " que ", " para ", " con ", " por ", " está "],
  "pt-PT": [" o ", " os ", " as ", " uma ", " que ", " para ", " com ", " não ", " está ", " são "],
  "de-DE": [" der ", " die ", " das ", " und ", " ist ", " ein ", " eine ", " mit ", " für ", " nicht "],
  sw: [" na ", " ya ", " kwa ", " katika ", " kama ", " kutoka ", " lakini ", " ndiyo ", " kwamba "],
  ln: [" na ", " ya ", " mpo ", " ezali ", " ndenge ", " pona ", " biso ", " bino ", " nyonso "],
};

function countMatches(text: string, pattern: RegExp): number {
  return Array.from(text.matchAll(pattern)).length;
}

/** Heuristique locale : identifie l'écriture et estime la langue sans transmettre le document.
 * Elle ne prétend jamais déduire la nationalité ou le pays de l'auteur.
 */
export function detectDocumentWritingProfile(source: string): DocumentWritingProfile {
  const text = String(source || "").normalize("NFC");
  const counts = SCRIPT_RANGES.map(({ script, pattern }) => ({ script, count: countMatches(text, pattern) }))
    .filter(item => item.count > 0)
    .sort((a, b) => b.count - a.count);
  const dominant = counts[0];
  const kanaCount = countMatches(text, /[\u3040-\u30ff]/gu);
  const hanCount = countMatches(text, /[\u3400-\u4dbf\u4e00-\u9fff]/gu);
  if (kanaCount > 0 && hanCount > 0) return { language: "ja", script: "hiragana-katakana", direction: "ltr", confidence: "high" };
  if (!dominant) return { language: "fr-FR", script: "other", direction: "ltr", confidence: "low" };

  if (dominant.script === "arabic") return { language: "ar", script: "arabic", direction: "rtl", confidence: "high" };
  if (dominant.script === "hebrew") return { language: "he", script: "hebrew", direction: "rtl", confidence: "high" };
  const scriptLanguage: Partial<Record<DocumentWritingScript, string>> = {
    cyrillic: "ru", greek: "el", devanagari: "hi", bengali: "bn",
    thai: "th", han: "zh", "hiragana-katakana": "ja", hangul: "ko", ethiopic: "am",
  };
  const knownScriptLanguage = scriptLanguage[dominant.script];
  if (knownScriptLanguage) {
    return { language: knownScriptLanguage, script: dominant.script, direction: "ltr", confidence: "high" };
  }

  const normalized = " " + text.toLocaleLowerCase() + " ";
  const scores = Object.entries(LANGUAGE_MARKERS).map(([language, markers]) => ({
    language,
    score: markers.reduce((sum, marker) => sum + normalized.split(marker).length - 1, 0),
  })).sort((a, b) => b.score - a.score);
  const best = scores[0];
  const runnerUp = scores[1];
  if (best && best.score > 0) {
    const confidence = best.score >= 3 && best.score >= (runnerUp?.score ?? 0) * 1.5 ? "high" : "medium";
    return { language: best.language, script: "latin", direction: "ltr", confidence };
  }
  return { language: "und", script: "latin", direction: "ltr", confidence: "low" };
}
