import { describe, expect, it } from "vitest";
import { attachSourceFileReference, preserveDocxPageBreaks, preserveHtmlPageBreaks, readDocxDefaultTextStyle, readDocxPageLayout, readDocxPageSize, readHtmlPageLayout, readHtmlPageSize, sanitizeDocumentHtml } from "@/lib/document-import";

describe("importation fidèle des réglages et coupures de documents", () => {
  it("lit le format, l'orientation, les marges et la couleur de page d'un DOCX", () => {
    const xml = `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:background w:color="F3F4F6"/>
        <w:body><w:p><w:r><w:t>Texte</w:t></w:r></w:p>
          <w:sectPr><w:pgSz w:w="11906" w:h="16838" w:orient="portrait"/>
            <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
          </w:sectPr>
        </w:body>
      </w:document>`;
    expect(readDocxPageLayout(xml)).toEqual({
      format: "A4",
      orientation: "Portrait",
      margin: "Normales",
      pageColor: "#F3F4F6",
    });
  });

  it("récupère la police et la taille de texte par défaut d'un DOCX", () => {
    const styles = `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:docDefaults><w:rPrDefault><w:rPr>
        <w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>
        <w:sz w:val="28"/>
      </w:rPr></w:rPrDefault></w:docDefaults>
    </w:styles>`;
    expect(readDocxDefaultTextStyle(styles)).toEqual({ fontFamily: "Arial", fontSize: "14pt" });
  });

  it("reconnaît un document Letter en paysage avec marges étroites", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body><w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/>
      <w:pgMar w:left="720" w:right="720"/></w:sectPr></w:body></w:document>`;
    expect(readDocxPageLayout(xml)).toMatchObject({ format: "Letter", orientation: "Paysage", margin: "Étroites" });
  });

  it("lit les attributs DOCX même lorsque le préfixe XML Word est différent", () => {
    const xml = `<word:document xmlns:word="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <word:body><word:sectPr><word:pgSz word:w="11906" word:h="16838"/>
      <word:pgMar word:top="1440" word:right="1440" word:bottom="1440" word:left="1440"/>
      </word:sectPr></word:body></word:document>`;
    expect(readDocxPageLayout(xml)).toMatchObject({ format: "A4", orientation: "Portrait" });
    expect(readDocxPageSize(xml)).toEqual({ width: 794, height: 1123, marginTop: 96, marginRight: 96, marginBottom: 96, marginLeft: 96 });
  });

  it("utilise les champs de police de remplacement et ignore les tailles DOCX invalides", () => {
    const styles = `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:docDefaults><w:rPrDefault><w:rPr>
        <w:rFonts w:hAnsi="Calibri"/>
        <w:sz w:val="0"/>
      </w:rPr></w:rPrDefault></w:docDefaults>
    </w:styles>`;
    expect(readDocxDefaultTextStyle(styles)).toEqual({ fontFamily: "Calibri" });
  });

  it("réinjecte un saut de page Word explicite entre deux paragraphes HTML", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>Avant</w:t><w:br w:type="page"/></w:r></w:p>
        <w:p><w:r><w:t>Après</w:t></w:r></w:p>
      </w:body></w:document>`;
    const html = "<p>Avant</p><p>Après</p>";
    const result = preserveDocxPageBreaks(html, xml);
    const parsed = new DOMParser().parseFromString(result, "text/html");
    expect(parsed.body.querySelector("p")?.textContent).toBe("Avant");
    expect(parsed.body.querySelector(".page-break")?.nextElementSibling?.textContent).toBe("Après");
  });

  it("respecte un saut de page avant un paragraphe", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>Avant</w:t></w:r></w:p>
        <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Après</w:t></w:r></w:p>
      </w:body></w:document>`;
    const result = preserveDocxPageBreaks("<p>Avant</p><p>Après</p>", xml);
    const parsed = new DOMParser().parseFromString(result, "text/html");
    expect(parsed.body.querySelector(".page-break")?.nextElementSibling?.textContent).toBe("Après");
  });
  it("récupère les dimensions et marges CSS d'une page HTML importée", () => {
    const html = `<html><head><style>@page { size: A4 landscape; margin: 1in 0.5in; }</style></head><body><p>Texte</p></body></html>`;
    expect(readHtmlPageLayout(html)).toMatchObject({ format: "A4", orientation: "Paysage", margin: "Étroites" });
  });

  it("applique les styles sûrs des classes HTML et transforme les sauts CSS en coupures Writer", () => {
    const source = `<html><head><style>.MsoNormal { font-family: Arial; font-size: 14pt; color: #123456; page-break-before: always; }</style></head><body><p class="MsoNormal">Texte mis en forme</p></body></html>`;
    const sanitized = sanitizeDocumentHtml(source);
    const parsed = new DOMParser().parseFromString(sanitized, "text/html");
    expect(parsed.querySelector("p")?.getAttribute("style")).toContain("font-family: Arial");
    const paged = new DOMParser().parseFromString(preserveHtmlPageBreaks(sanitized), "text/html");
    expect(paged.querySelector(".page-break")?.nextElementSibling?.textContent).toBe("Texte mis en forme");
  });

  it("réinitialise les réglages de page absents au lieu de réutiliser le papier précédent", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>`;
    expect(readDocxPageLayout(xml)).toEqual({ format: "A4", orientation: "Portrait", margin: "Normales", pageColor: "#ffffff" });
    expect(readHtmlPageLayout("<html><body><p>Texte</p></body></html>")).toMatchObject({
      format: "A4", orientation: "Portrait", margin: "Normales", pageColor: "#ffffff",
    });
  });

  it("lit les marges gauche et droite séparément dans le raccourci CSS à quatre valeurs", () => {
    const html = `<style>@page { size: A4; margin: 1in 0.5in 1in 3in; }</style><p>Texte</p>`;
    expect(readHtmlPageLayout(html).margin).toBe("Larges");
  });

  it("convertit une couleur de fond RGB en couleur de page", () => {
    expect(readHtmlPageLayout('<body style="background-color: rgb(240, 240, 240)"><p>Texte</p></body>').pageColor).toBe("#f0f0f0");
  });

  it("conserve les dimensions physiques exactes d'un format DOCX personnalisé", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body><w:sectPr><w:pgSz w:w="15000" w:h="22000"/>
        <w:pgMar w:top="720" w:right="1080" w:bottom="1440" w:left="360"/>
      </w:sectPr></w:body></w:document>`;
    expect(readDocxPageSize(xml)).toEqual({ width: 1000, height: 1467, marginTop: 48, marginRight: 72, marginBottom: 96, marginLeft: 24 });
  });

  it("conserve les dimensions physiques d'une page HTML personnalisée", () => {
    const html = `<style>@page { size: 210mm 297mm; margin: 1in 0.5in; }</style><p>Texte</p>`;
    expect(readHtmlPageSize(html)).toEqual({ width: 794, height: 1123, marginTop: 96, marginRight: 48, marginBottom: 96, marginLeft: 48 });
  });

  it("inverse exactement les dimensions d'un format nommé en paysage", () => {
    const html = `<style>@page { size: A4 landscape; }</style><p>Texte</p>`;
    expect(readHtmlPageSize(html)).toEqual({ width: 1123, height: 794 });
  });

  it("ne fabrique pas des marges nulles quand le DOCX ne déclare aucune marge", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`;
    expect(readDocxPageSize(xml)).toEqual({ width: 794, height: 1123 });
  });

  it("conserve une marge HTML explicitement fixée à zéro", () => {
    const html = `<style>@page { size: A4; margin: 0 1in; }</style><p>Texte</p>`;
    expect(readHtmlPageSize(html)).toMatchObject({ marginTop: 0, marginBottom: 0, marginRight: 96, marginLeft: 96 });
  });


  it("reconnaît les marges DOCX explicitement nulles comme étroites", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0"/></w:sectPr></w:body></w:document>`;
    expect(readDocxPageLayout(xml).margin).toBe("Étroites");
    expect(readDocxPageSize(xml)).toMatchObject({ marginTop: 0, marginRight: 0, marginBottom: 0, marginLeft: 0 });
  });

  it("reconnaît les marges HTML explicitement nulles dans les réglages généraux", () => {
    const html = `<style>@page { size: A4; margin: 0; }</style><p>Texte</p>`;
    expect(readHtmlPageLayout(html).margin).toBe("Étroites");
    expect(readHtmlPageSize(html)).toMatchObject({ marginTop: 0, marginRight: 0, marginBottom: 0, marginLeft: 0 });
  });
});
