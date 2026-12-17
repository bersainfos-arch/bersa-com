import { describe, expect, it } from "vitest";
import { extractBersaImageRightsContext, scanBersaRightsEvidence } from "./document-rights-evidence";

describe("BERSA document rights evidence", () => {
  it("detects several independent restrictions in document text", () => {
    const evidence = scanBersaRightsEvidence(
      "© 2024 Example Press. All rights reserved. Non-commercial use only. Written permission required.",
    );
    expect(evidence.some((item) => item.kind === "copyright")).toBe(true);
    expect(evidence.some((item) => item.kind === "commercial-restriction")).toBe(true);
    expect(evidence.some((item) => item.kind === "permission-required")).toBe(true);
  });

  it("detects CC restrictions without treating them as unrestricted permission", () => {
    const evidence = scanBersaRightsEvidence("This image is licensed under CC BY-NC-ND 4.0.");
    expect(evidence.some((item) => item.label === "CC BY-NC-ND" && item.commercialUse === false && item.derivativeUse === false)).toBe(true);
  });

  it("extracts image credits, alt text and figure captions separately", () => {
    const values = extractBersaImageRightsContext(
      '<figure><img src="figure.png" alt="© 2022 Photo Agency" data-license="CC BY-NC"><figcaption>Image used with permission. All rights reserved.</figcaption></figure>',
    );
    expect(values.some((value) => value.includes("CC BY-NC"))).toBe(true);
    expect(values.some((value) => value.includes("Photo Agency"))).toBe(true);
    expect(values.some((value) => value.includes("Image used with permission"))).toBe(true);
  });

  it("marks image-sourced evidence with image scope", () => {
    const evidence = scanBersaRightsEvidence("CC BY-NC; © photographer", { scope: "image" });
    expect(evidence.every((item) => item.scope === "image")).toBe(true);
  });
  it("records OCR text as image-derived evidence without authorizing reuse", () => {
    const evidence = scanBersaRightsEvidence(
      "Printed notice: CC BY-NC-ND 4.0. All rights reserved.",
      { scope: "ocr", source: "OCR local · scan.pdf" },
    );
    expect(evidence.length).toBeGreaterThan(0);
    expect(evidence.every((item) => item.scope === "ocr")).toBe(true);
    expect(evidence.every((item) => item.source === "OCR local · scan.pdf")).toBe(true);
    expect(evidence.some((item) => item.commercialUse === false && item.derivativeUse === false)).toBe(true);
  });

  it("recognizes a permissive CC BY OCR statement as evidence, not automatic approval", () => {
    const evidence = scanBersaRightsEvidence(
      "Licensed under Creative Commons Attribution (CC BY) 4.0.",
      { scope: "ocr" },
    );
    expect(evidence.some((item) => item.authorization === "cc-by" && item.scope === "ocr")).toBe(true);
  });

});
