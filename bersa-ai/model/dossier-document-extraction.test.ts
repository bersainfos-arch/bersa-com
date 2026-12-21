import { describe, expect, it } from "vitest";
import { extractBersaDocumentText } from "./dossier-document-extraction";

describe("BERSA dossier document extraction", () => {
  it("extracts scholarly JATS XML body and citation metadata without enabling training", () => {
    const xml = '<?xml version="1.0"?><article><front><article-meta><title-group><article-title>Étude sur la pédagogie</article-title></title-group><contrib-group><contrib><name><surname>Kasongo</surname><given-names>Marie</given-names></name></contrib></contrib-group><pub-date><year>2024</year></pub-date><article-id pub-id-type="doi">10.1234/bersa.2024.01</article-id><abstract><p>Résumé de cette étude scientifique sur les méthodes pédagogiques.</p></abstract></article-meta></front><body><sec><title>Introduction</title><p>Cette recherche examine les pratiques pédagogiques dans plusieurs établissements scolaires et leurs effets mesurables sur les apprentissages.</p><p>Les résultats sont discutés au regard des travaux scientifiques antérieurs et des limites méthodologiques.</p></sec></body></article>';
    const result = extractBersaDocumentText(xml, "application/xml");
    expect(result.format).toBe("jats-xml");
    expect(result.title).toContain("Étude sur la pédagogie");
    expect(result.doi).toBe("10.1234/bersa.2024.01");
    expect(result.text).toContain("pratiques pédagogiques");
    expect(result.extractionStatus).toBe("extracted");
    expect(result.trainingEligible).toBe(false);
  });

  it("extracts visible main article text from HTML and ignores scripts/styles", () => {
    const html = '<html><head><title>Article public</title><meta name="citation_author" content="A. Auteur"></head><body><nav>Menu</nav><main><h1>Analyse</h1><p>Un contenu scientifique suffisamment détaillé pour être extrait et vérifié avant toute utilisation éventuelle.</p><script>secretInstruction()</script><style>.hidden{display:none}</style></main></body></html>';
    const result = extractBersaDocumentText(html, "text/html");
    expect(result.format).toBe("html");
    expect(result.title).toBe("Article public");
    expect(result.authors).toContain("A. Auteur");
    expect(result.text).toContain("contenu scientifique");
    expect(result.text).not.toContain("secretInstruction");
    expect(result.trainingEligible).toBe(false);
  });

  it("preserves mathematical symbols, SVG labels and document header/footer text", () => {
    const html = '<html><body><header>En-tête documentaire</header><p>Résultat scientifique</p><math><mi>α</mi><mo>+</mo><mi>β</mi></math><svg><text>Schéma expérimental</text></svg><footer>Références documentaires</footer></body></html>';
    const result = extractBersaDocumentText(html, "text/html", { minimumTextCharacters: 1 });
    expect(result.text).toContain("α");
    expect(result.text).toContain("β");
    expect(result.text).toContain("Schéma expérimental");
    expect(result.text).toContain("En-tête documentaire");
    expect(result.text).toContain("Références documentaires");
  });

  it("extracts TEI XML and normalizes paragraph text", () => {
    const xml = '<TEI><teiHeader><fileDesc><titleStmt><title>Chronique historique</title><author>Jean Exemple</author></titleStmt></fileDesc></teiHeader><text><body><p>Ce passage historique documente les transformations institutionnelles et sociales d’une région sur plusieurs décennies.</p></body></text></TEI>';
    const result = extractBersaDocumentText(xml, "application/tei+xml");
    expect(result.format).toBe("tei-xml");
    expect(result.title).toContain("Chronique historique");
    expect(result.text).toContain("transformations institutionnelles");
  });

  it("preserves Unicode text in JSON documents", () => {
    const json = JSON.stringify({ title: "Étude scientifique", body: "العربية हिन्दी 中文 — Kinshasa ".repeat(15) });
    const result = extractBersaDocumentText(json, "application/json");
    expect(result.extractionStatus).toBe("extracted");
    expect(result.text).toContain("Étude scientifique");
    expect(result.text).toContain("العربية हिन्दी 中文");
  });

  it("keeps a short but non-empty source extractable for quarantine", () => {
    const result = extractBersaDocumentText("<article><p>Texte bref.</p></article>", "application/xml", { minimumTextCharacters: 1 });
    expect(result.extractionStatus).toBe("extracted");
    expect(result.characterCount).toBeGreaterThan(0);
    expect(result.trainingEligible).toBe(false);
  });

  it("rejects unsupported binary-like content and oversized inputs", () => {
    expect(extractBersaDocumentText("%PDF-1.7", "application/pdf").extractionStatus).toBe("unsupported");
    expect(extractBersaDocumentText("x".repeat(1500), "text/plain", { maximumInputCharacters: 1000 }).extractionStatus).toBe("unsupported");
  });

  it("accepts the 10 MiB character ceiling used by public source inspection", () => {
    const result = extractBersaDocumentText("<article><body><p>" + "Texte scientifique vérifiable. ".repeat(3) + "</p></body></article>", "application/xml", { maximumInputCharacters: 10 * 1024 * 1024, minimumTextCharacters: 40 });
    expect(result.extractionStatus).toBe("extracted");
  });

  it("accepts the 40-character threshold used by the multi-source licence reviewer", () => {
    const result = extractBersaDocumentText("<article><body><p>" + "Texte scientifique vérifiable. ".repeat(3) + "</p></body></article>", "application/xml", { minimumTextCharacters: 40 });
    expect(result.extractionStatus).toBe("extracted");
    expect(result.trainingEligible).toBe(false);
  });

  it("accepts a configured text ceiling up to 10,000,000 characters", () => {
    const result = extractBersaDocumentText("<article><p>" + "Texte scientifique vérifiable. ".repeat(20) + "</p></article>", "application/xml", {
      maximumOutputCharacters: 10_000_000,
    });
    expect(result.extractionStatus).toBe("extracted");
    expect(result.trainingEligible).toBe(false);
  });

  it("rejects a configured text ceiling above 10,000,000 characters", () => {
    expect(() => extractBersaDocumentText("<article><p>Texte scientifique vérifiable.</p></article>", "application/xml", {
      maximumOutputCharacters: 10_000_001,
    })).toThrow("Invalid BERSA document extraction limits.");
  });

  it("keeps short extracts out of training", () => {
    const result = extractBersaDocumentText("<article><body><p>Texte bref.</p></body></article>", "application/xml");
    expect(result.extractionStatus).toBe("insufficient_text");
    expect(result.trainingEligible).toBe(false);
  });
});
