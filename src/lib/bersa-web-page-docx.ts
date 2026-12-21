import { Document, Packer, Paragraph, TextRun } from "docx";\nimport { BERSA_MAX_DOCUMENT_CHARACTERS } from "../../bersa-ai/model/document-limits";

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
  const structuredDataLines: string[] = [];
  const structuredKeys = new Set(["headline", "articleBody", "description", "abstract", "name", "datePublished", "dateModified", "author", "publisher", "keywords", "inLanguage"]);
  const addStructuredValue = (key: string, value: unknown, depth = 0): void => {
    if (depth > 5 || structuredDataLines.length >= 300 || !structuredKeys.has(key)) return;
    if (typeof value === "string" || typeof value === "number") {
      const normalized = String(value).replace(/\s+/g, " ").trim();
      if (normalized) structuredDataLines.push(key + " : " + normalized.slice(0, 100_000));
    } else if (Array.isArray(value)) {
      for (const item of value.slice(0, 30)) {
        if (typeof item === "string" || typeof item === "number") addStructuredValue(key, item, depth + 1);
        else if (item && typeof item === "object" && "name" in item) addStructuredValue(key, (item as { name?: unknown }).name, depth + 1);
      }
    } else if (value && typeof value === "object" && "name" in value) {
      addStructuredValue(key, (value as { name?: unknown }).name, depth + 1);
    }
  };
  parsed?.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
    try {
      const visit = (value: unknown, depth = 0): void => {
        if (depth > 5 || !value || typeof value !== "object") return;
        if (Array.isArray(value)) { for (const item of value.slice(0, 50)) visit(item, depth + 1); return; }
        for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
          if (structuredKeys.has(key)) addStructuredValue(key, item, depth + 1);
          if (key === "@graph" || key === "mainEntity" || key === "mainEntityOfPage") visit(item, depth + 1);
        }
      };
      visit(JSON.parse(script.textContent || ""));
    } catch { /* Ignore malformed JSON-LD without blocking page capture. */ }
  });
  parsed?.querySelectorAll("script,style,noscript,svg,form,iframe,template,[hidden],[aria-hidden='true']")
    .forEach((node) => node.remove());
  const root = parsed?.body;
  const rawText = root ? ((root as HTMLElement).innerText || root.textContent || "") : content;
  const pageText = rawText.replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const totalExtractedCharacters = pageText.length + structuredDataLines.join("\n").length;
  if (totalExtractedCharacters < 200) {
    throw new Error("La page ne contient pas 200 caractères de texte exploitable. Ouvrez la source originale et vérifiez son contenu avant l'enregistrement.");
  }
  if (totalExtractedCharacters > BERSA_MAX_DOCUMENT_CHARACTERS) {
    throw new Error("La page dépasse la limite de 10 000 000 caractères. Aucun contenu tronqué ne sera enregistré.");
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
  // Le plafond porte sur tout le texte réellement écrit dans le DOCX, y compris
  // les liens et les descriptions d’images, pas seulement le corps de l’article.
  const completeCaptureText = [
    title || parsed?.title || "Publication Web", "Source originale : " + sourceUrl,
    ...metaLines, ...structuredDataLines, pageText, ...imageLines, ...linkLines,
  ].join("\n");
  if (completeCaptureText.length > BERSA_MAX_DOCUMENT_CHARACTERS) {
    throw new Error("La page et ses éléments annexes dépassent 10 000 000 caractères. Aucun contenu tronqué ne sera enregistré.");
  }

  const paragraphs = [
    new Paragraph({ children: [new TextRun({ text: title || parsed?.title || "Publication Web", bold: true, size: 32 })] }),
    new Paragraph({ children: [new TextRun({ text: "Source originale : " + sourceUrl, italics: true, size: 18 })] }),
    new Paragraph({ children: [new TextRun({ text: "Capture BERSA-LM : " + new Date().toISOString(), size: 16 })] }),
    ...metaLines.map((line) => new Paragraph({ children: [new TextRun({ text: line, italics: true })] })),
    ...(structuredDataLines.length ? [new Paragraph({ children: [new TextRun({ text: "DONNÉES STRUCTURÉES DE LA PUBLICATION", bold: true })] }), ...structuredDataLines.map((line) => new Paragraph({ children: [new TextRun({ text: line })] }))] : []),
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
