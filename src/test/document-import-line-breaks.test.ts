import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { restoreDocxDirectFormatting } from "@/lib/document-import";

describe("correspondance du texte Word avec les tabulations et retours à la ligne", () => {
  it("restaure les styles du paragraphe et des runs après des éléments OOXML séparés", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p>
          <w:pPr><w:jc w:val="center"/></w:pPr>
          <w:r><w:t>Avant</w:t></w:r>
          <w:r><w:tab/></w:r>
          <w:r><w:t>Après</w:t></w:r>
          <w:r><w:br/></w:r>
          <w:r><w:rPr><w:b/></w:rPr><w:t>Fin</w:t></w:r>
        </w:p></w:body>
      </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting("<p>Avant\tAprès<br>Fin</p>", bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const paragraph = parsed.querySelector<HTMLElement>("p");
    const finalRun = Array.from(parsed.querySelectorAll<HTMLElement>("[data-word-run='true']"))
      .find(run => run.textContent === "Fin");

    expect(paragraph?.style.textAlign).toBe("center");
    expect(finalRun?.style.fontWeight).toBe("700");
    expect(paragraph?.textContent).toContain("Avant");
    expect(paragraph?.textContent).toContain("Après");
    expect(paragraph?.textContent).toContain("Fin");
  });
});
