/**
 * Conservative automatic BERSA-LM rights approval policy.
 * Only explicit, official CC licences on text-only pages are eligible.
 * This is a technical screening rule, not a legal opinion.
 */
export interface BersaAutomaticRightsInspection {
  status?: string;
  authorization?: string;
  licenseUrl?: string;
  evidenceDescription?: string;
  licenseLinkDeclared?: boolean;
  detectedContentType?: string;
  isPdf?: boolean;
  rightsEvidence?: Array<{ kind?: string; authorization?: string; scope?: string }>;
  imageAnalysis?: { imageElementsFound?: number; embeddedMediaElementsFound?: number; pixelTextOcr?: string };
}

export interface BersaAutomaticRightsDecision {
  approved: boolean;
  authorization?: "cc0" | "cc-by" | "cc-by-sa";
  reason: string;
}

const OFFICIAL_LICENSES: Record<string, RegExp> = {
  cc0: /^https:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/?(?:\?.*)?$/i,
  "cc-by": /^https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/?(?:\?.*)?$/i,
  "cc-by-sa": /^https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/?(?:\?.*)?$/i,
};

const BLOCKING_EVIDENCE = new Set([
  "commercial-restriction",
  "derivative-restriction",
  "redistribution-restriction",
  "permission-required",
  "third-party-material",
]);

export function evaluateBersaAutomaticRightsApproval(
  inspection: BersaAutomaticRightsInspection,
): BersaAutomaticRightsDecision {
  if (inspection.status !== "license-detected") {
    return { approved: false, reason: "Licence explicite non détectée." };
  }
  const authorization = inspection.authorization;
  if (authorization !== "cc0" && authorization !== "cc-by" && authorization !== "cc-by-sa") {
    return { approved: false, reason: "Licence non admissible à l’approbation automatique." };
  }
  if (inspection.licenseLinkDeclared !== true) {
    return { approved: false, reason: "La page ne déclare pas explicitement cette licence avec rel=license." };
  }
  if (!inspection.licenseUrl || !OFFICIAL_LICENSES[authorization]?.test(inspection.licenseUrl)) {
    return { approved: false, reason: "La preuve ne renvoie pas vers la licence officielle correspondante." };
  }
  const contentType = (inspection.detectedContentType ?? "").toLowerCase().split(";")[0]?.trim();
  if (inspection.isPdf || !["text/html", "application/xhtml+xml", "text/plain", "application/xml", "text/xml"].includes(contentType ?? "")) {
    return { approved: false, reason: "Format non textuel ou PDF : examen complémentaire requis." };
  }
  if ((inspection.imageAnalysis?.imageElementsFound ?? 0) > 0 || (inspection.imageAnalysis?.embeddedMediaElementsFound ?? 0) > 0) {
    return { approved: false, reason: "La page contient des images dont les droits individuels doivent être vérifiés." };
  }
  if (inspection.imageAnalysis?.pixelTextOcr === "not-performed") {
    // Text-only pages have no image pixels to inspect; any detected image is already blocked above.
  }
  const evidence = inspection.rightsEvidence ?? [];
  if (evidence.some((item) => BLOCKING_EVIDENCE.has(item.kind ?? ""))) {
    return { approved: false, reason: "Une restriction ou un élément tiers a été détecté." };
  }
  const licenceEvidence = evidence.filter((item) => item.kind === "license" && item.authorization);
  if (licenceEvidence.some((item) => item.authorization !== authorization)) {
    return { approved: false, reason: "Plusieurs licences ou périmètres de droits contradictoires ont été détectés." };
  }
  if (!inspection.evidenceDescription || inspection.evidenceDescription.length < 10) {
    return { approved: false, reason: "La description de la preuve est insuffisante." };
  }
  return {
    approved: true,
    authorization,
    reason: "Licence Creative Commons officielle détectée ; page textuelle sans image ni restriction repérée.",
  };
}
