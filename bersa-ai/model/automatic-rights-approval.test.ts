import { describe, expect, it } from "vitest";
import { evaluateBersaAutomaticRightsApproval } from "./automatic-rights-approval";

const base = {
  status: "license-detected",
  authorization: "cc-by",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  licenseLinkDeclared: true,
  evidenceDescription: "Licence officielle détectée sur la page exacte.",
  detectedContentType: "text/html",
  isPdf: false,
  rightsEvidence: [{ kind: "license", authorization: "cc-by" }],
  imageAnalysis: { imageElementsFound: 0, pixelTextOcr: "not-performed" },
};

describe("BERSA automatic rights approval", () => {
  it("allows only explicit official CC BY text-only sources", () => {
    expect(evaluateBersaAutomaticRightsApproval(base)).toMatchObject({ approved: true, authorization: "cc-by" });
  });
  it("allows official CC0 and CC BY-SA licences", () => {
    expect(evaluateBersaAutomaticRightsApproval({ ...base, authorization: "cc0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", rightsEvidence: [{ kind: "license", authorization: "cc0" }] }).approved).toBe(true);
    expect(evaluateBersaAutomaticRightsApproval({ ...base, authorization: "cc-by-sa", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", rightsEvidence: [{ kind: "license", authorization: "cc-by-sa" }] }).approved).toBe(true);
  });
  it("blocks unknown, non-commercial and no-derivatives licences", () => {
    expect(evaluateBersaAutomaticRightsApproval({ ...base, authorization: "unknown" }).approved).toBe(false);
    expect(evaluateBersaAutomaticRightsApproval({ ...base, rightsEvidence: [{ kind: "commercial-restriction" }] }).approved).toBe(false);
    expect(evaluateBersaAutomaticRightsApproval({ ...base, rightsEvidence: [{ kind: "derivative-restriction" }] }).approved).toBe(false);
  });
  it("blocks images, PDFs and third-party material", () => {
    expect(evaluateBersaAutomaticRightsApproval({ ...base, imageAnalysis: { imageElementsFound: 1 } }).approved).toBe(false);
    expect(evaluateBersaAutomaticRightsApproval({ ...base, isPdf: true }).approved).toBe(false);
    expect(evaluateBersaAutomaticRightsApproval({ ...base, imageAnalysis: { imageElementsFound: 0, embeddedMediaElementsFound: 1 } }).approved).toBe(false);
    expect(evaluateBersaAutomaticRightsApproval({ ...base, rightsEvidence: [{ kind: "third-party-material" }] }).approved).toBe(false);
  });
  it("requires an explicit rel=license declaration", () => {
    expect(evaluateBersaAutomaticRightsApproval({ ...base, licenseLinkDeclared: false }).approved).toBe(false);
  });
  it("blocks contradictory all-rights-reserved notices", () => {
    expect(evaluateBersaAutomaticRightsApproval({ ...base, rightsEvidence: [{ kind: "redistribution-restriction" }] }).approved).toBe(false);
  });
  it("blocks conflicting licences and unofficial proof URLs", () => {
    expect(evaluateBersaAutomaticRightsApproval({ ...base, rightsEvidence: [{ kind: "license", authorization: "cc-by-sa" }] }).approved).toBe(false);
    expect(evaluateBersaAutomaticRightsApproval({ ...base, licenseUrl: "https://example.com/license" }).approved).toBe(false);
  });
});
