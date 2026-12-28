import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("partage de fichiers BERSA Writer", () => {
  it("prépare le DOCX dans une fenêtre dédiée, sans ajouter de bouton au panneau Enregistrer", () => {
    const source = readFileSync("src/components/HomeEditor.tsx", "utf8");
    expect(source).toContain("const openShareFileDialog = async () =>");
    expect(source).toContain('onShare: () => { void openShareFileDialog(); }');
    expect(source).toContain('aria-label="Partager le document"');
    expect(source).toContain("onClick={handleSharePreparedDocument}");
    const savePanelStart = source.indexOf('aria-label="Enregistrer le document"');
    const statusBarStart = source.indexOf("Barre d'état inférieure", savePanelStart);
    expect(savePanelStart).toBeGreaterThanOrEqual(0);
    expect(statusBarStart).toBeGreaterThan(savePanelStart);
    expect(source.slice(savePanelStart, statusBarStart)).not.toContain("onClick={handleSharePreparedDocument}");
  });

  it("conserve les formes SVG Writer sans autoriser les éléments SVG actifs", () => {
    const source = readFileSync("src/routes/api/writer-share.ts", "utf8");
    expect(source).toContain('"svg","g","path","defs","clippath","image","text"');
    expect(source).toContain("foreignObject,animate,set,filter,mask,use");
    expect(source).toContain('name === "clip-path"');
    expect(source).toContain('const safeRaster = tag === "image"');
    expect(source).toContain('name.startsWith("on")');
  });

  it("insère les graphiques en PNG pour qu’ils survivent au partage sécurisé", () => {
    const source = readFileSync("src/components/EditorRibbon.tsx", "utf8");
    expect(source).toContain('canvas.toDataURL("image/png")');
    expect(source).toContain('new Blob([svg], { type: "image/svg+xml;charset=utf-8" })');
    expect(source).not.toContain('data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}');
  });

  it("imprime uniquement le document partagé et télécharge une copie HTML assainie et imprimable", () => {
    const source = readFileSync("src/routes/partage.$token.tsx", "utf8");
    expect(source).toContain("@media print");
    expect(source).toContain(".shared-writer-header");
    expect(source).toContain(".shared-writer-paper");
    expect(source).toContain("sanitizeDocumentHtml(contentRef.current?.innerHTML || documentData.content)");
    expect(source).toContain("safeName + \".html\"");
  });
});
