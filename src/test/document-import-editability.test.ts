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



describe("commandes Ouvrir avec et Importer de BERSA Writer", () => {
  it("présente deux commandes distinctes avec des actions séparées", () => {
    const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");
    const openWithStart = ribbon.indexOf('aria-label="Ouvrir avec"');
    const importStart = ribbon.indexOf('aria-label="Importer"', openWithStart);
    expect(openWithStart).toBeGreaterThanOrEqual(0);
    expect(importStart).toBeGreaterThan(openWithStart);
    const openWithGroup = ribbon.slice(openWithStart, importStart);
    const importGroup = ribbon.slice(importStart, ribbon.indexOf('aria-label="Exporter"', importStart));

    expect(openWithGroup).toContain("openWithInput.current?.click()");
    expect(ribbon).toContain('params: { id: "local" }');
    expect(openWithGroup).not.toContain("objectInput.current?.click()");
    expect(importGroup).toContain("objectInput.current?.click()");
    expect(importGroup).not.toContain("openWithInput.current?.click()");
  });


  it("transmet la géométrie séparée de l'import au lecteur et à l'aperçu d'impression", () => {
    const reader = readFileSync("src/routes/lecteur.$id.tsx", "utf8");
    const paper = readFileSync("src/lib/document-reader-paper.ts", "utf8");
    const component = readFileSync("src/components/DocumentReaderPaper.tsx", "utf8");
    expect(reader).toContain("layout: result.layout");
    expect(reader).toContain("doc?.layout");
    expect(reader).toContain("layout={doc.layout}");
    expect(component).toContain("buildReaderPaper(content, title, width, zoom, layout)");
    expect(paper).toContain("suppliedLayout ?? embeddedLayout");
  });

  it("réutilise le lecteur documentaire existant pour les fichiers locaux", () => {
    const reader = readFileSync("src/routes/lecteur.$id.tsx", "utf8");
    const routeTree = readFileSync("src/routeTree.gen.ts", "utf8");
    expect(reader).toContain('if (id === "local")');
    expect(reader).toContain("peekDocumentFile()");
    expect(reader).toContain("importDocumentFile(incoming)");
    expect(reader).toContain("<PdfReaderPages");
    expect(reader).toContain("<DocumentReaderPaper");
    expect(reader).toContain("queueDocumentFile(localFile)");
    expect(routeTree).not.toContain("LecteurLocalRoute");
  });
});
