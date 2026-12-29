const SAFE_DOCUMENT_STYLE_PROPERTIES = new Set([
  "color", "background-color",
  "font-family", "font-size", "font-weight", "font-style", "font-variant",
  "text-align", "text-indent", "text-decoration", "text-decoration-line", "text-decoration-style", "text-transform",
  "line-height", "letter-spacing", "word-spacing", "white-space",
  "vertical-align", "float", "clear", "object-position",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border", "border-top", "border-right", "border-bottom", "border-left",
  "border-width", "border-style", "border-color", "border-collapse", "border-spacing",
  "width", "min-width", "max-width", "height", "min-height", "max-height",
  "list-style", "list-style-type", "list-style-position",
  "table-layout", "object-fit",
  "direction", "unicode-bidi", "text-align-last", "tab-size", "hyphens",
  "font-stretch", "font-variant-caps", "font-kerning", "font-feature-settings",
  "break-inside", "break-before", "break-after", "orphans", "widows",
]);

function sanitizeInlineStyle(value: string): string {
  const safe: string[] = [];
  for (const declaration of value.split(";")) {
    const separator = declaration.indexOf(":");
    if (separator <= 0) continue;
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const cssValue = declaration.slice(separator + 1).trim();
    if (!SAFE_DOCUMENT_STYLE_PROPERTIES.has(property) || !cssValue) continue;
    // Refuser les mécanismes CSS actifs et les URL, même sur une propriété autorisée.
    if (/(?:url\s*\(|expression\s*\(|javascript:|vbscript:|@import|behavior\s*:|-moz-binding|var\s*\()/i.test(cssValue)) continue;
    if (/[{}<>]/.test(cssValue)) continue;
    safe.push(`${property}: ${cssValue}`);
  }
  return safe.join("; ");
}

export function sanitizeDocumentHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Les contenus actifs sont retirés ; les structures et styles typographiques sûrs restent.
  doc.querySelectorAll("script,style,iframe,object,embed,form,input,button,link,meta,base,applet").forEach(el => el.remove());

  for (const el of doc.body.querySelectorAll("*")) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "srcset" || name === "formaction" || name === "xlink:href") {
        el.removeAttribute(attr.name);
      } else if (name === "style") {
        const safeStyles = sanitizeInlineStyle(attr.value);
        if (safeStyles) el.setAttribute("style", safeStyles);
        else el.removeAttribute("style");
      } else if (name === "href") {
        const href = attr.value.trim();
        const safeLink = /^(https?:|mailto:|tel:|#)/i.test(href);
        const safeSvgRaster = el.localName.toLowerCase() === "image" && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(href);
        if (!safeLink && !safeSvgRaster) el.removeAttribute(attr.name);
      } else if (name === "src") {
        const source = attr.value.trim().toLowerCase();
        const embeddedImage = ["data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,", "data:image/gif;base64,"].some(prefix => source.startsWith(prefix));
        if (!(source.startsWith("http:") || source.startsWith("https:") || embeddedImage)) el.removeAttribute(attr.name);
      }
    }
  }
  return doc.body.innerHTML;
}
