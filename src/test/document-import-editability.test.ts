import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("édition après importation d'un document", () => {
  it("ne redirige pas le document importé vers le lecteur en lecture seule après sa sauvegarde cloud", () => {
    const source = readFileSync("src/components/HomeEditor.tsx", "utf8");
    const importFlowStart = source.indexOf("const result = await importDocumentFile(file)");
    const importFlowEnd = source.indexOf("} else if (id) {", importFlowStart);
    expect(importFlowStart).toBeGreaterThanOrEqual(0);
    expect(importFlowEnd).toBeGreaterThan(importFlowStart);
    const importFlow = source.slice(importFlowStart, importFlowEnd);

    expect(importFlow).toContain("Document importé et enregistré : vous pouvez le modifier dans BERSA Writer.");
    expect(importFlow).not.toContain('nav({ to: "/lecteur/$id"');
  });
});


describe("commande Ouvrir avec de BERSA Writer", () => {
  it("ouvre un lecteur local séparé de la commande d'insertion dans le document courant", () => {
    const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");
    const reader = readFileSync("src/routes/lecteur-local.tsx", "utf8");
    const openWithHandler = ribbon.slice(
      ribbon.indexOf('ref={openWithInput}'),
      ribbon.indexOf('<input type="file" ref={objectInput}', ribbon.indexOf('ref={openWithInput}')),
    );

    expect(ribbon).toContain("<span>Ouvrir avec</span>");
    expect(openWithHandler).toContain("queueDocumentFile(file)");
    expect(openWithHandler).toContain('navigate({ to: "/lecteur-local" })');
    expect(openWithHandler).not.toContain("importDocumentFile(file)");
    expect(reader).toContain("takeDocumentFile()");
    expect(reader).toContain("<PdfReaderPages");
    expect(reader).toContain("<DocumentReaderPaper");
    expect(reader).toContain("Modifier dans BERSA Writer");
    expect(reader).toContain('navigate({ to: "/redaction" })');
  });
});
