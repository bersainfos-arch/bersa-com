import { Document, Packer, Paragraph, TextRun } from "docx";

/**
 * Capture le texte exploitable d'une page publique dans un DOCX.
 * Le contenu original reste accessible par son URL ; ce DOCX est la copie
 * documentaire normalisée destinée à la quarantaine BERSA-LM.
 */
export async function createBersaWebPageDocx(
  content: string,
  title: string,
  sourceUrl: string,
  contentType: string,
): Promise<Blob> {
  const isHtml = contentType === "text/html" || contentType === "application/xhtml+xml";
  const parsed = isHtml ? new DOMParser().parseFromString(content, "text/html") : null;
  parsed?.querySelectorAll("script,style,noscript,svg,form,iframe,template,[hidden],[aria-hidden='true']")
    .forEach((node) => node.remove());
  const root = parsed?.body;
  const rawText = root ? ((root as HTMLElement).innerText || root.textContent || "") : content;
  const pageText = rawText.replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (pageText.length < 200) {
    throw new Error("La page ne contient pas 200 caractères de texte exploitable. Ouvrez la source originale et vérifiez son contenu avant l'enregistrement.");
  }
  if (pageText.length > 500_000) {
    throw new Error("La page dépasse la limite de 500 000 caractères. Aucun contenu tronqué ne sera enregistré.");
  }

  const linkLines = Array.from(parsed?.body.querySelectorAll("a[href]") || []).flatMap((anchor) => {
    const label = (anchor.textContent || "").replace(/\s+/g, " ").trim();
    try {
      const target = new URL(anchor.getAttribute("href") || "", sourceUrl);
      return /^https?:$/.test(target.protocol)
        ? [((label || "Lien") + " — " + target.toString()).slice(0, 2_000)]
        : [];
    } catch {
      return [];
    }
  }).slice(0, 500);
  const imageLines = Array.from(parsed?.body.querySelectorAll("img[alt]") || []).map((image) => {
    const alt = (image.getAttribute("alt") || "").replace(/\s+/g, " ").trim();
    return alt ? "Illustration : " + alt.slice(0, 500) : "";
  }).filter(Boolean).slice(0, 200);
  const metaLines = ["description", "author", "date", "article:published_time", "article:modified_time"].flatMap((key) => {
    const value = parsed?.querySelector('meta[name="' + key + '"],meta[property="' + key + '"]')
      ?.getAttribute("content")?.trim();
    return value ? [key + " : " + value.slice(0, 500)] : [];
  });

  const paragraphs = [
    new Paragraph({ children: [new TextRun({ text: title || parsed?.title || "Publication Web", bold: true, size: 32 })] }),
    new Paragraph({ children: [new TextRun({ text: "Source originale : " + sourceUrl, italics: true, size: 18 })] }),
    new Paragraph({ children: [new TextRun({ text: "Capture BERSA-LM : " + new Date().toISOString(), size: 16 })] }),
    ...metaLines.map((line) => new Paragraph({ children: [new TextRun({ text: line, italics: true })] })),
    new Paragraph({ children: [new TextRun({ text: "CONTENU DE LA PAGE", bold: true })] }),
    ...pageText.split(/\r?\n/).map((line) => new Paragraph({ children: [new TextRun({ text: line || " " })] })),
    ...(imageLines.length
      ? [new Paragraph({ children: [new TextRun({ text: "ILLUSTRATIONS ET DESCRIPTIONS", bold: true })] }),
        ...imageLines.map((line) => new Paragraph({ children: [new TextRun({ text: line })] }))]
      : []),
    ...(linkLines.length
      ? [new Paragraph({ children: [new TextRun({ text: "LIENS PRÉSENTS SUR LA PAGE", bold: true })] }),
        ...linkLines.map((line) => new Paragraph({ children: [new TextRun({ text: line })] }))]
      : []),
  ];
  return Packer.toBlob(new Document({ sections: [{ properties: {}, children: paragraphs }] }));
}
