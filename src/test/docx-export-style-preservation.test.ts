import { describe, expect, it } from "vitest";
import { buildDocxBytes } from "@/lib/docx-export";

describe("export DOCX — styles hérités du paragraphe", () => {
  it("exporte intégralement le texte d'une forme au-delà de 12 000 caractères", () => {
    const longText = "Texte intégral de forme ".repeat(700);
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 360, height: 180, text: longText,
        textFontFamily: "Georgia", textAlign: "left",
      } }],
    });
    const archive = new TextDecoder().decode(bytes);
    expect(longText.length).toBeGreaterThan(12000);
    expect(archive).toContain(longText);
  });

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




  it("préserve les petites capitales, le double barré et l'espacement hérités du bloc", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerPage",
        content: [{
          type: "paragraph",
          attrs: { blockStyle: "font-variant: small-caps; text-decoration-line: line-through; text-decoration-style: double; letter-spacing: 1px" },
          content: [{ type: "text", text: "Caractères avancés" }],
        }],
      }],
    });
    const archive = new TextDecoder().decode(bytes);
    expect(archive).toContain("<w:smallCaps/>");
    expect(archive).toContain("<w:dstrike/>");
    expect(archive).toContain('<w:spacing w:val="15"/>');
    expect(archive).not.toContain("<w:strike/>");
  });


  it("exporte ensemble le soulignement et le double barré d'un passage importé", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{
          type: "text",
          text: "Passage souligné et barré",
          marks: [{ type: "writerCharacterFormat", attrs: { underline: true, doubleStrike: true } }],
        }],
      }],
    });
    const archive = new TextDecoder().decode(bytes);
    expect(archive).toContain('<w:u w:val="single"/>');
    expect(archive).toContain("<w:dstrike/>");
  });

  it("préserve la couleur de fond personnalisée des cellules dans Word", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerPage",
        content: [{
          type: "table",
          content: [{
            type: "tableRow",
            content: [{
              type: "tableCell",
              attrs: { backgroundColor: "#dbeafe" },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Cellule bleue" }] }],
            }],
          }],
        }],
      }],
    });
    const archive = new TextDecoder().decode(bytes);
    expect(archive).toContain('w:fill="DBEAFE"');
  });

  it("exporte rotation, forme et filtre monochrome des images dans Word", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerPage",
        content: [{
          type: "image",
          attrs: { src: "image-test", writerRotation: 90, writerShape: "circle", writerFilter: "grayscale" },
        }],
      }],
    }, {}, [{ id: "rIdImg1", name: "image-test", data: new Uint8Array([1, 2, 3]), ext: "png", w: 120, h: 90 }]);
    const archive = new TextDecoder().decode(bytes);
    expect(archive).toContain('rot="5400000"');
    expect(archive).toContain('prst="ellipse"');
    expect(archive).toContain("<a:grayscl/>");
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
