import { describe, expect, it } from "vitest";
import { sanitizeDocumentHtml } from "@/lib/document-import";

describe("préservation de la mise en forme importée", () => {
  it("conserve les propriétés typographiques et de page sûres", () => {
    const html = '<p style="font-family: &quot;Times New Roman&quot;; font-size: 12pt; color: #123456; text-align: justify; text-decoration: underline; line-height: 1.5; letter-spacing: 0.2px; margin-top: 12pt; background-color: #ffff00">Texte</p>';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    const paragraph = parsed.querySelector("p");
    expect(paragraph?.textContent).toBe("Texte");
    const style = paragraph?.getAttribute("style") || "";
    for (const property of ["font-family", "font-size", "color", "text-align", "text-decoration", "line-height", "letter-spacing", "margin-top", "background-color"]) {
      expect(style).toContain(property);
    }
  });

  it("retire les scripts, gestionnaires et styles CSS actifs sans supprimer le texte", () => {
    const html = '<script>alert(1)</script><style>@import url(https://bad.test/x)</style><p onclick="alert(2)" style="font-weight:bold; background-image:url(https://bad.test/x); position:fixed; color:#222">Conservé</p><a href="javascript:alert(3)">Lien</a>';
    const safe = sanitizeDocumentHtml(html);
    const parsed = new DOMParser().parseFromString(safe, "text/html");
    expect(parsed.querySelector("script")).toBeNull();
    expect(parsed.querySelector("style")).toBeNull();
    expect(parsed.querySelector("p")?.getAttribute("onclick")).toBeNull();
    expect(parsed.querySelector("p")?.getAttribute("style")).toContain("font-weight");
    expect(parsed.querySelector("p")?.getAttribute("style")).toContain("color");
    expect(parsed.querySelector("p")?.getAttribute("style")).not.toContain("background-image");
    expect(parsed.querySelector("p")?.getAttribute("style")).not.toContain("position");
    expect(parsed.querySelector("a")?.hasAttribute("href")).toBe(false);
    expect(parsed.body.textContent).toContain("Conservé");
    expect(parsed.body.textContent).toContain("Lien");
  });

  it("refuse les images SVG intégrées actives tout en gardant les images raster sûres", () => {
    const html = '<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="svg"><img src="data:image/png;base64,AAAA" alt="png">';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    expect(parsed.querySelector('img[alt="svg"]')?.hasAttribute("src")).toBe(false);
    expect(parsed.querySelector('img[alt="png"]')?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });

  it("conserve les liens HTTPS et les images incorporées prises en charge", () => {
    const html = '<a href="https://example.test/doc">Source</a><img src="data:image/png;base64,AAAA" alt="image">';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    expect(parsed.querySelector("a")?.getAttribute("href")).toBe("https://example.test/doc");
    expect(parsed.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });
});
