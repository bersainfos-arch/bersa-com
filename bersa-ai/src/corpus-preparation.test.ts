import { describe, expect, it } from "vitest";
import { corpusFingerprint, detectBersaDocumentLanguage, normalizeCorpusText, prepareTrainingCorpus, type CorpusInputRecord } from "./corpus-preparation";

const base = (overrides: Partial<CorpusInputRecord> = {}): CorpusInputRecord => ({
  id: "source-1",
  title: "Texte de référence",
  text: "Ce texte de référence est suffisamment long pour constituer un exemple de corpus linguistique exploitable.",
  language: "fr",
  authorization: "cc-by",
  sourceUrl: "https://example.org/document",
  attribution: "Auteur, licence CC BY",
  rightsReview: {
    reviewId: "review-source-1", reviewerId: "human-reviewer",
    reviewedAt: "2026-12-15T12:00:00.000Z", authorization: "cc-by",
    evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
    evidenceDescription: "Licence consultée et conditions d'utilisation vérifiées.",
    commercialUseConfirmed: true, derivativeUseConfirmed: true,
  },
  includeInTraining: true,
  ...overrides,
});

describe("BERSA corpus preparation", () => {
  it("detects French and English locally while leaving uncertain text undetermined", () => {
    const french = "La recherche scientifique est menée dans le cadre de cette étude. Les données sont analysées pour comprendre les résultats et les effets. ".repeat(4);
    const english = "The scientific research is conducted within this study. The data are analyzed to understand the results and their effects. ".repeat(4);
    expect(detectBersaDocumentLanguage(french)).toBe("fr");
    expect(detectBersaDocumentLanguage(english)).toBe("en");
    expect(detectBersaDocumentLanguage("Texte très court.")).toBe("und");
  });
  it("recognizes formal French legal and administrative prose", () => {
    const legalFrench = "Conformément aux dispositions du présent article, les personnes qui sont concernées par cette mesure doivent, lorsque cela est nécessaire, présenter leur demande auprès de l'autorité compétente. Toutefois, elles peuvent également saisir la juridiction qui est compétente selon les règles prévues par la loi. ".repeat(3);
    expect(detectBersaDocumentLanguage(legalFrench)).toBe("fr");
  });

  it("normalizes line endings and repeated whitespace", () => {
    expect(normalizeCorpusText("  Bonjour\r\n\r\n monde   ici  ")).toBe("Bonjour\n\nmonde ici");
  });

  it("normalizes PDF form-feed page separators instead of rejecting valid extracted text", () => {
    const text = "Première page du document avec un contenu suffisamment long.\fDeuxième page avec la suite du texte scientifique.";
    const report = prepareTrainingCorpus([base({ text })]);
    expect(normalizeCorpusText("Page une\fPage deux")).toBe("Page une\nPage deux");
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.text).toBe(text.replace(/\f/g, "\n"));
    expect(report.rejected).toHaveLength(0);
  });

  it("preserves exact source text and structured extraction metadata", () => {
    const sourceText = "  ÉTUDE scientifique — accents : é, à, œ.\r\nDeuxième ligne avec espaces conservés.  ";
    const sourceMetadata = {
      authors: ["Auteur principal"],
      doi: "10.1234/bersa.2026",
      mediaType: "application/pdf",
      pageCount: 12,
      originalSha256: "a".repeat(64),
    };
    const report = prepareTrainingCorpus([base({ text: sourceText, sourceMetadata })]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.text).toBe(sourceText);
    expect(report.records[0]?.characterCount).toBe(sourceText.length);
    expect(report.records[0]?.sourceMetadata).toEqual(sourceMetadata);
  });

  it("creates stable 64-bit fingerprints and splits", () => {
    expect(corpusFingerprint("École et savoir")).toMatch(/^[0-9a-f]{16}$/);
    expect(corpusFingerprint("École et savoir")).toBe(corpusFingerprint("École   et savoir"));
    expect(corpusFingerprint("École et savoir")).not.toBe(corpusFingerprint("École et pouvoir"));
    const first = prepareTrainingCorpus([base()]);
    const second = prepareTrainingCorpus([base()]);
    expect(first.records[0]?.contentFingerprint).toBe(second.records[0]?.contentFingerprint);
    expect(first.records[0]?.split).toBe(second.records[0]?.split);
  });

  it("keeps documents from the same canonical source in one split", () => {
    const report = prepareTrainingCorpus([
      base({ id: "source-copy-a", sourceUrl: "https://example.org/research/page/?utm_source=one",
        text: "Premier contenu de recherche suffisamment long pour entrer dans le corpus documentaire BERSA." }),
      base({ id: "source-copy-b", sourceUrl: "https://EXAMPLE.org/research/page?utm_source=two",
        text: "Second contenu de recherche suffisamment long et distinct pour entrer dans le corpus BERSA." }),
    ]);
    expect(report.records).toHaveLength(2);
    expect(report.records[0]?.split).toBe(report.records[1]?.split);
  });
  it("rejects oversized documents instead of silently truncating source text", () => {
    const report = prepareTrainingCorpus([base()], 60);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("découpage documentaire requis");
    expect(() => prepareTrainingCorpus([base()], 39)).toThrow("at least 40 characters");
  });
  it("accepts documents larger than one million characters under the ten-million per-document default", () => {
    const longText = "Recherche scientifique BERSA. ".repeat(40_000);
    const report = prepareTrainingCorpus([base({ text: longText })]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.text.length).toBe(longText.length);
  });
  it("rejects records that were not explicitly approved for training", () => {
    const report = prepareTrainingCorpus([base({ includeInTraining: false })]);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("non autorisée explicitement");
  });

  it("accepts records without a licence proof or human review", () => {
    const item = base({ id: "without-proof", authorization: "unknown" });
    delete item.rightsReview;
    const report = prepareTrainingCorpus([item]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.authorization).toBe("unknown");
    expect(report.rejected).toHaveLength(0);
  });

  it("accepts user-provided material after corpus inclusion without a separate rights proof", () => {
    const item = base({ authorization: "user-authorized" });
    delete item.rightsReview;
    const report = prepareTrainingCorpus([item]);
    expect(report.records).toHaveLength(1);
  });

  it("preserves structured human rights-review evidence in prepared records", () => {
    const rightsReview: NonNullable<CorpusInputRecord["rightsReview"]> = {
      reviewId: "review-001",
      reviewerId: "reviewer-1",
      reviewedAt: "2026-01-02T00:00:00.000Z",
      authorization: "cc-by",
      evidenceUrl: "https://example.org/license",
      evidenceDescription: "Licence vérifiée",
      commercialUseConfirmed: true,
      derivativeUseConfirmed: true,
    };
    const report = prepareTrainingCorpus([base({ rightsReview })]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.rightsReview).toEqual(rightsReview);
  });

  it("removes duplicate text while preserving source provenance", () => {
    const report = prepareTrainingCorpus([
      base({ id: "one" }),
      base({ id: "two", title: "Copie", sourceUrl: "https://example.net/copy" }),
    ]);
    expect(report.records).toHaveLength(1);
    expect(report.duplicatesRemoved).toBe(1);
    expect(report.records[0]?.sourceUrl).toBe("https://example.org/document");
  });


  it("rejects a reused ID when it refers to different accepted content", () => {
    const report = prepareTrainingCorpus([
      base({ id: "same-id", text: "Premier document suffisamment long pour être conservé dans le corpus de formation BERSA." }),
      base({ id: "same-id", text: "Second document différent et suffisamment long pour être conservé dans le corpus de formation BERSA." }),
    ]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.text).toContain("Premier document");
    expect(report.rejected).toHaveLength(1);
    expect(report.rejected[0]?.reason).toContain("Identifiant déjà utilisé");
  });

  it("does not reserve an ID when its first record is rejected", () => {
    const report = prepareTrainingCorpus([
      base({ id: "reusable-id", attribution: " " }),
      base({ id: "reusable-id", text: "Document corrigé suffisamment long pour être intégré au corpus scientifique de BERSA." }),
    ]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.id).toBe("reusable-id");
    expect(report.rejected).toHaveLength(1);
  });

  it("accepts valid undetermined language metadata without inventing a language", () => {
    const report = prepareTrainingCorpus([base({ language: "und" })]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.language).toBe("und");
    expect(report.rejected).toHaveLength(0);
  });

  it("reports language and split counts", () => {
    const report = prepareTrainingCorpus([
      base({ id: "fr-1", text: "Premier texte suffisamment long pour être intégré dans le corpus de BERSA." }),
      base({ id: "en-1", language: "en", text: "This is a sufficiently long English text to be included in the BERSA language corpus." }),
    ]);
    expect(report.languages).toEqual({ fr: 1, en: 1 });
    expect(report.counts.train + report.counts.validation + report.counts.test).toBe(2);
  });


  it("rejects records without a traceable source URL", () => {
    const report = prepareTrainingCorpus([base({ sourceUrl: " " })]);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("URL de provenance absente");
  });


  it("rejects malformed provenance URLs", () => {
    const report = prepareTrainingCorpus([base({ sourceUrl: "javascript:alert(1)" })]);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("URL de provenance");
  });

  it("rejects damaged characters but preserves repeated headers found in real documents", () => {
    const repeatedHeader = "En-tête institutionnel répété sur plusieurs pages du document.\n".repeat(4);
    const report = prepareTrainingCorpus([
      base({ id: "replacement-char", text: "Ce texte contient un caractère de remplacement \uFFFD et une longueur suffisante pour être testé." }),
      base({ id: "null-byte", text: "Ce texte contient un octet nul \u0000 et une longueur suffisante pour être testé." }),
      base({ id: "repeated-header", text: repeatedHeader }),
      base({ id: "repeated-character", text: "A".repeat(50) }),
    ]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.text).toBe(repeatedHeader);
    expect(report.rejected).toHaveLength(3);
    expect(report.rejected.every((item) => item.reason.includes("Texte corrompu"))).toBe(true);
  });;

  it("rejects records without explicit attribution", () => {
    const report = prepareTrainingCorpus([base({ attribution: "   " })]);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("Provenance/attribution absente");
  });

  it("does not let an invalid URL reserve a duplicate fingerprint", () => {
    const text = "Même texte de référence suffisamment long pour vérifier la déduplication du corpus BERSA.";
    const report = prepareTrainingCorpus([
      base({ id: "invalid-first", text, sourceUrl: "javascript:alert(1)" }),
      base({ id: "valid-second", text, sourceUrl: "https://example.org/valid" }),
    ]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.id).toBe("valid-second");
    expect(report.duplicatesRemoved).toBe(0);
    expect(report.rejected[0]?.id).toBe("invalid-first");
  });
});
