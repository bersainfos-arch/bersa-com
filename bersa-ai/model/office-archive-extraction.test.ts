import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { extractBersaOfficeArchiveText, extractBersaRtfText } from "./office-archive-extraction";

describe("BERSA office and archive extraction", () => {
  it("preserves Unicode, accents and symbols from RTF", () => {
    const result = extractBersaRtfText(String.raw`{\rtf1\ansi\deff0 ÉTUDE\par République démocratique du Congo\par responsabilité pénale \u945?\u946?\u947? \u167? 2 \u20013?\u25991?}`);
    expect(result.extractionStatus).toBe("extracted");
    expect(result.text).toContain("ÉTUDE");
    expect(result.text).toContain("République démocratique du Congo");
    expect(result.text).toContain("responsabilité pénale");
    expect(result.text).toContain("αβγ");
    expect(result.text).toContain("§ 2");
    expect(result.text).toContain("中文");
  });

  it("extracts XLSX shared strings and worksheet values", async () => {
    const zip = new JSZip();
    zip.file("xl/sharedStrings.xml", "<sst><si><t>Éducation</t></si><si><t>中文</t></si></sst>");
    zip.file("xl/worksheets/sheet1.xml", '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row></sheetData></worksheet>');
    const bytes = await zip.generateAsync({ type: "uint8array" });
    const result = await extractBersaOfficeArchiveText(bytes, "xlsx");
    expect(result.extractionStatus).toBe("extracted");
    expect(result.text).toContain("Éducation");
    expect(result.text).toContain("中文");
  });

  it("extracts ordered PPTX slide text and punctuation", async () => {
    const zip = new JSZip();
    zip.file("ppt/slides/slide1.xml", "<p:sld><a:p><a:r><a:t>Thèse — droit pénal</a:t></a:r></a:p></p:sld>");
    zip.file("ppt/slides/slide2.xml", "<p:sld><a:p><a:r><a:t>αβγ § 28</a:t></a:r></a:p></p:sld>");
    const bytes = await zip.generateAsync({ type: "uint8array" });
    const result = await extractBersaOfficeArchiveText(bytes, "pptx");
    expect(result.text.indexOf("Thèse")).toBeLessThan(result.text.indexOf("αβγ"));
    expect(result.text).toContain("§ 28");
  });

  it("keeps the ten-million-character per-document extraction ceiling for large OpenDocument files", async () => {
    const zip = new JSZip();
    zip.file("content.xml", "<office:document-content><office:body><office:text><text:p>"
      + "É".repeat(10_000_100)
      + "</text:p></office:text></office:body></office:document-content>");
    const bytes = await zip.generateAsync({ type: "uint8array" });
    const result = await extractBersaOfficeArchiveText(bytes, "odt");
    expect(result.text.length).toBe(10_000_000);
    expect(result.characterCount).toBe(10_000_000);
    expect(result.warnings.join(" ")).toContain("10 000 000 caractères");
    expect(result.warnings.join(" ")).not.toContain("1 000 000 caractères");
  });

  it("extracts OpenDocument paragraphs without losing accents", async () => {
    const zip = new JSZip();
    zip.file("content.xml", '<office:document-content><office:body><office:text><text:p>République du Congo</text:p><text:p>Développement scientifique — αβγ</text:p></office:text></office:body></office:document-content>');
    const bytes = await zip.generateAsync({ type: "uint8array" });
    const result = await extractBersaOfficeArchiveText(bytes, "odt");
    expect(result.text).toContain("République du Congo");
    expect(result.text).toContain("Développement scientifique");
    expect(result.text).toContain("αβγ");
  });
});
