import { describe, expect, it } from "vitest";
import { buildDocxBytes } from "@/lib/docx-export";

describe("export DOCX — styles hérités du paragraphe", () => {
  it("transporte police, taille, couleur, graisse et fond depuis le style du bloc", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerPage",
        content: [{
          type: "paragraph",
          attrs: { blockStyle: 'font-family: Georgia; font-size: 12pt; color: #123456; font-weight: 700; background-color: #fff2cc' },
          content: [{ type: "text", text: "Texte mis en forme" }],
        }],
      }],
    });
    const archive = new TextDecoder().decode(bytes);
    expect(archive).toContain('w:ascii="Georgia"');
    expect(archive).toContain('w:sz w:val="24"');
    expect(archive).toContain('w:color w:val="123456"');
    expect(archive).toContain("<w:b/>");
    expect(archive).toContain('w:fill="FFF2CC"');
  });

  it("les marques explicites restent exportées avec le texte", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerPage",
        content: [{
          type: "paragraph",
          attrs: { blockStyle: "font-family: Georgia; font-size: 12pt" },
          content: [{ type: "text", text: "Important", marks: [{ type: "bold" }, { type: "textStyle", attrs: { color: "#aa2200" } }] }],
        }],
      }],
    });
    const archive = new TextDecoder().decode(bytes);
    expect(archive).toContain("<w:b/>");
    expect(archive).toContain('w:color w:val="AA2200"');
    expect(archive).toContain('w:ascii="Georgia"');
  });
});
