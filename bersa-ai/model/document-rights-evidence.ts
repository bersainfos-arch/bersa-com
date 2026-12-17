/**
 * BERSA-LM rights evidence scanner.
 *
 * This module detects declarations and restrictions in supplied text, HTML
 * metadata, captions and OCR text. It reports evidence only: it never decides
 * that a document is legally reusable.
 */
export type BersaRightsEvidenceKind =
  | "license" | "copyright" | "commercial-restriction" | "derivative-restriction"
  | "redistribution-restriction" | "permission-required" | "third-party-material";

export interface BersaRightsEvidence {
  readonly kind: BersaRightsEvidenceKind;
  readonly label: string;
  readonly matchedText: string;
  readonly scope: "document" | "image" | "metadata" | "ocr";
  readonly authorization?: "public-domain" | "cc0" | "cc-by" | "cc-by-sa" | "unknown";
  readonly commercialUse?: boolean;
  readonly derivativeUse?: boolean;
  readonly source: string;
}

const LICENSES = [
  { re: /\b(?:CC\s*BY[- ]NC[- ]ND|CC-BY-NC-ND|by-nc-nd|Creative Commons Attribution[- ]NonCommercial[- ]NoDerivatives)\b/i, label: "CC BY-NC-ND", authorization: "unknown" as const, commercialUse: false, derivativeUse: false },
  { re: /\b(?:CC\s*BY[- ]NC[- ]SA|CC-BY-NC-SA|by-nc-sa|Creative Commons Attribution[- ]NonCommercial[- ]ShareAlike)\b/i, label: "CC BY-NC-SA", authorization: "unknown" as const, commercialUse: false, derivativeUse: true },
  { re: /\b(?:CC\s*BY[- ]NC(?![- ]SA\b|[- ]ND\b)|CC-BY-NC(?!-(?:SA|ND)\b)|by-nc(?!-(?:sa|nd)\b)|Creative Commons Attribution[- ]NonCommercial(?![- ](?:ShareAlike|NoDerivatives)\b))\b/i, label: "CC BY-NC", authorization: "unknown" as const, commercialUse: false, derivativeUse: true },
  { re: /\b(?:CC\s*BY[- ]ND|CC-BY-ND|by-nd|Creative Commons Attribution[- ]NoDerivatives)\b/i, label: "CC BY-ND", authorization: "unknown" as const, commercialUse: true, derivativeUse: false },
  { re: /\b(?:CC\s*BY[- ]SA|CC-BY-SA|by-sa|Creative Commons Attribution[- ]ShareAlike)\b/i, label: "CC BY-SA", authorization: "cc-by-sa", commercialUse: true, derivativeUse: true },
  { re: /\b(?:CC\s*BY(?![- ](?:NC|ND|SA)\b)|CC-BY(?!-(?:NC|ND|SA)\b)|Creative Commons Attribution(?![- ](?:NonCommercial|NoDerivatives|ShareAlike)\b)(?:\s+4\.0(?:\s+International)?)?|Attribution 4\.0 International)\b/i, label: "CC BY", authorization: "cc-by", commercialUse: true, derivativeUse: true },
  { re: /\b(?:CC0(?:\s*1\.0)?|CC ZERO|Creative Commons Zero|Public Domain Dedication)\b/i, label: "CC0", authorization: "cc0", commercialUse: true, derivativeUse: true },
  { re: /\b(?:public domain|domaine public|no known copyright restrictions)\b/i, label: "Déclaration de domaine public", authorization: "public-domain", commercialUse: true, derivativeUse: true },
  { re: /\b(?:all rights reserved|tous droits réservés|tous droits reserves)\b/i, label: "Tous droits réservés", authorization: "unknown", commercialUse: false, derivativeUse: false },
  { re: /\b(?:MIT License|MIT licence|SPDX-License-Identifier:\s*MIT)\b/i, label: "Licence MIT", authorization: "unknown" as const, commercialUse: true, derivativeUse: true },
  { re: /\b(?:Apache License(?:,? Version)?\s*2\.0|Apache-2\.0|SPDX-License-Identifier:\s*Apache-2\.0)\b/i, label: "Licence Apache 2.0", authorization: "unknown" as const, commercialUse: true, derivativeUse: true },
  { re: /\b(?:BSD\s*[- ]?(?:2|3)[- ]Clause|BSD-\s*(?:2|3)-Clause|SPDX-License-Identifier:\s*BSD-(?:2|3)-Clause)\b/i, label: "Licence BSD", authorization: "unknown" as const, commercialUse: true, derivativeUse: true },
  { re: /\b(?:ISC License|ISC licence|SPDX-License-Identifier:\s*ISC)\b/i, label: "Licence ISC", authorization: "unknown" as const, commercialUse: true, derivativeUse: true },
  { re: /\b(?:Mozilla Public License(?:\s*2\.0)?|MPL-2\.0|SPDX-License-Identifier:\s*MPL-2\.0)\b/i, label: "Licence Mozilla Public License 2.0", authorization: "unknown" as const, commercialUse: true, derivativeUse: true },
  { re: /\b(?:GNU (?:Affero )?General Public License|GNU Lesser General Public License|GPL[- ]?[123](?:\.0)?|LGPL[- ]?[23](?:\.0)?|AGPL[- ]?3(?:\.0)?|SPDX-License-Identifier:\s*(?:AGPL|GPL|LGPL))\b/i, label: "Licence GNU GPL / LGPL / AGPL", authorization: "unknown" as const, commercialUse: true, derivativeUse: true },
  { re: /\b(?:Eclipse Public License(?:\s*2\.0)?|EPL-2\.0|SPDX-License-Identifier:\s*EPL-2\.0)\b/i, label: "Licence Eclipse Public License 2.0", authorization: "unknown" as const, commercialUse: true, derivativeUse: true },
  { re: /\b(?:Open Data Commons (?:Open Database License|Attribution License|Public Domain Dedication and Licence)|ODbL[- ]1\.0|ODC[- ]By[- ]1\.0|PDDL[- ]1\.0)\b/i, label: "Licence Open Data Commons", authorization: "unknown" as const, commercialUse: true, derivativeUse: true },
  { re: /\b(?:proprietary license|proprietary licence|licence propriétaire|licence proprietaire|commercial license only|commercial licence only)\b/i, label: "Licence propriétaire / conditions contractuelles", authorization: "unknown" as const, commercialUse: false, derivativeUse: false },
  { re: /(?:©|\bcopyright)\s*(?:\d{4})?/i, label: "Mention de copyright", authorization: "unknown", commercialUse: false, derivativeUse: false },
  { re: /\b(?:permission required|written permission|autorisation écrite|autorisation préalable|permission préalable)\b/i, label: "Autorisation préalable requise", authorization: "unknown", commercialUse: false, derivativeUse: false },
  { re: /\b(?:not for commercial use|no commercial use|commercial use prohibited|non.?commercial(?: use)? only|usage non commercial|usage non-commercial|usage commercial interdit)\b/i, label: "Restriction d’usage commercial", authorization: "unknown", commercialUse: false },
  { re: /\b(?:no derivatives|no derivative works|no adaptations|no modifications|pas de modification|aucune adaptation|sans modification|adaptations interdites)\b/i, label: "Restriction des adaptations", authorization: "unknown", derivativeUse: false },
  { re: /\b(?:do not redistribute|no redistribution|not for redistribution|redistribution prohibited|redistribution interdite|reproduction prohibited|reproduction interdite)\b/i, label: "Restriction de redistribution", authorization: "unknown" },
  { re: /\b(?:third.party content|third.party material|image used with permission|used with permission|©[^\n]{0,100}(?:photo|figure|image|illustration))\b/i, label: "Élément tiers ou crédit d’image", authorization: "unknown" },
] as const;

function compact(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 240);
}

export function scanBersaRightsEvidence(
  text: string,
  options: { scope?: BersaRightsEvidence["scope"]; source?: string } = {},
): BersaRightsEvidence[] {
  const scope = options.scope ?? "document";
  const source = options.source ?? "contenu analysé";
  if (!text) return [];
  const output: BersaRightsEvidence[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/[\n\r]+/).flatMap((part) => part.split(/(?<=[.;])\s+/))) {
    const candidate = compact(line);
    if (!candidate) continue;
    for (const rule of LICENSES) {
      const match = candidate.match(rule.re);
      if (!match) continue;
      const kind: BersaRightsEvidenceKind =
        rule.label.startsWith("CC ") || rule.label.includes("domaine public") || (rule.label.startsWith("Licence ") && !rule.label.includes("propriétaire")) || rule.label.startsWith("Mozilla Public") || rule.label.startsWith("Eclipse Public") ? "license" :
        rule.label.includes("réservés") ? "redistribution-restriction" :
        rule.label.includes("copyright") ? "copyright" :
        rule.label.includes("commercial") ? "commercial-restriction" :
        rule.label.includes("adaptations") ? "derivative-restriction" :
        rule.label.includes("redistribution") ? "redistribution-restriction" :
        rule.label.includes("tiers") ? "third-party-material" : "permission-required";
      const key = [kind, rule.label, candidate.toLowerCase(), scope].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      output.push({
        kind, label: rule.label, matchedText: candidate,
        scope, source,
        ...(rule.authorization ? { authorization: rule.authorization } : {}),
        ...("commercialUse" in rule && typeof rule.commercialUse === "boolean" ? { commercialUse: rule.commercialUse } : {}),
        ...("derivativeUse" in rule && typeof rule.derivativeUse === "boolean" ? { derivativeUse: rule.derivativeUse } : {}),
      });
    }
  }
  return output.slice(0, 100);
}

/** Collect rights text attached to image elements and their figure captions. */
export function extractBersaImageRightsContext(markup: string): string[] {
  const found: string[] = [];
  const add = (value: string | undefined) => {
    const clean = compact(value ?? "");
    if (clean && !found.includes(clean)) found.push(clean);
  };
  for (const match of markup.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    for (const attribute of ["alt", "title", "aria-label", "data-license", "data-copyright", "data-credit"]) {
      const value = tag.match(new RegExp("\\b" + attribute + "=[\"']([^\"']*)[\"']", "i"))?.[1];
      add(value);
    }
  }
  for (const match of markup.matchAll(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi)) {
    add((match[1] ?? "").replace(/<[^>]+>/g, " "));
  }
  for (const match of markup.matchAll(/<meta\b[^>]*(?:name|property)=[\"'](?:copyright|license|rights|dc\.rights|dcterms\.license)[\"'][^>]*>/gi)) {
    add(match[0].replace(/<[^>]+>/g, " "));
    const content = match[0].match(/content=[\"']([^\"']*)[\"']/i)?.[1];
    add(content);
  }
  return found.slice(0, 200);
}
