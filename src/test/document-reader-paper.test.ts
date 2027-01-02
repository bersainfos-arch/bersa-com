import { describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { buildReaderPaper, readerPageGeometry, readerPageLayoutSignature } from "@/lib/document-reader-paper";
import { attachLayout } from "@/lib/writer-layout";
import { WriterPageNode, insertWriterPagesAtSelection } from "@/lib/writer-page-node";

describe("fidélité du papier importé", () => {
  it("conserve des dimensions personnalisées et les quatre marges, y compris zéro", () => {
    expect(readerPageGeometry({ pageWidthPx: 900, pageHeightPx: 600, pageInsets: { top: 0, right: 32, bottom: 45, left: 64 } }))
      .toEqual({ width: 900, height: 600, top: 0, right: 32, bottom: 45, left: 64 });
  });
  it("ne change pas les dimensions physiques ni les styles lorsque le lecteur est ajusté au téléphone", () => {
    const raw = attachLayout('<h1 style="font-family:Georgia;font-size:24pt;color:#a00000">Titre</h1><p>Un   texte\tconservé</p>',
      { version: 2, fontFamily: "Georgia", fontSize: "12pt", pageInsets: { top: 20, right: 30, bottom: 40, left: 50 } });
    const desktop = new DOMParser().parseFromString(buildReaderPaper(raw, "Exemple", 1280), "text/html");
    const mobile = new DOMParser().parseFromString(buildReaderPaper(raw, "Exemple", 360), "text/html");
    expect(mobile.querySelector<HTMLElement>(".reader-paper")?.style.width)
      .toBe(desktop.querySelector<HTMLElement>(".reader-paper")?.style.width);
    expect(mobile.querySelector<HTMLElement>(".reader-paper")?.style.padding).toBe("20px 30px 40px 50px");
    expect(mobile.querySelector("p")?.textContent).toBe("Un   texte\tconservé");
    expect(mobile.querySelector<HTMLElement>("h1")?.style.fontSize).toBe("24pt");
    expect(mobile.querySelector<HTMLElement>(".reader-paper-stack")?.style.getPropertyValue("zoom")).not.toBe("1");
  });
  it("respecte chaque section et ne réapplique pas la première mise en page aux suivantes", () => {
    const doc = document.createElement("div");
    for (const width of [900, 500]) {
      const section = document.createElement("section");
      section.setAttribute("data-writer-page", "");
      section.setAttribute("data-page-settings", JSON.stringify({ pageWidthPx: width, pageHeightPx: 600 }));
      section.innerHTML = '<table style="width:240px"><tr><td style="border:0px solid transparent;padding:0">Cellule</td></tr></table>';
      doc.append(section);
    }
    const parsed = new DOMParser().parseFromString(buildReaderPaper(doc.innerHTML, "Sections"), "text/html");
    expect(Array.from(parsed.querySelectorAll<HTMLElement>(".reader-paper")).map(el => el.style.width)).toEqual(["900px", "500px"]);
    expect(parsed.querySelector<HTMLTableElement>("table")?.style.width).toBe("240px");
    expect(parsed.querySelector<HTMLTableCellElement>("td")?.style.borderWidth).toBe("0px");
  });
  it("repagine une section structurelle unique au lieu de la figer en une seule feuille", () => {
    const longText = "Contenu long à répartir automatiquement. ".repeat(900);
    const html = buildReaderPaper(`<section data-writer-page=""><p>${longText}</p></section>`, "Section longue");
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const page = parsed.querySelector<HTMLElement>(".reader-paper");
    expect(page?.hasAttribute("data-reader-generated")).toBe(true);
    expect(parsed.querySelector("script[data-bersa-reader-pagination]")?.textContent)
      .toContain('stack.children.length === 1 && first.hasAttribute("data-reader-generated")');
  });

  it("positionne les en-têtes et pieds selon leurs distances physiques", () => {
    const raw = attachLayout("<p>Corps</p>", {
      version: 2, headerText: "En-tête", footerText: "Pied",
      headerDistance: "2cm", footerDistance: "3cm",
    });
    const parsed = new DOMParser().parseFromString(buildReaderPaper(raw, "Distances"), "text/html");
    expect(Number.parseFloat(parsed.querySelector<HTMLElement>(".reader-header")?.style.top || "0")).toBeCloseTo(75.5906, 3);
    expect(Number.parseFloat(parsed.querySelector<HTMLElement>(".reader-footer")?.style.bottom || "0")).toBeCloseTo(113.386, 3);
  });

  it("reconstruit les en-têtes, pieds et numéros selon la première page et la parité des feuilles", () => {
    const raw = attachLayout("<p>Contenu</p>", {
      version: 2,
      headerText: "En-tête impair",
      footerText: "Pied impair",
      evenHeaderText: "En-tête pair",
      evenFooterText: "Pied pair",
      firstHeaderText: "Couverture",
      firstFooterText: "Pied de couverture",
      differentFirstPage: true,
      differentOddEvenPages: true,
      pageNumbers: true,
      pageNumberPosition: "footer",
      pageNumberFormat: "roman",
      pageNumberAlign: "right",
      pageNumberStart: 3,
    });
    const parsed = new DOMParser().parseFromString(buildReaderPaper(raw, "Parité"), "text/html");
    const page = parsed.querySelector<HTMLElement>(".reader-paper");
    expect(JSON.parse(page?.dataset["readerPageSettings"] || "{}")).toMatchObject({
      differentFirstPage: true,
      differentOddEvenPages: true,
      evenHeaderText: "En-tête pair",
      evenFooterText: "Pied pair",
      pageNumbers: true,
      pageNumberStart: 3,
    });
    const pagination = parsed.querySelector<HTMLScriptElement>("script[data-bersa-reader-pagination]")?.textContent || "";
    expect(pagination).toContain("refreshMarginContent");
    expect(pagination).toContain("differentOddEvenPages");
    expect(pagination).toContain("evenHeaderText");
    expect(pagination).toContain("firstHeaderText");
    expect(pagination).toContain("pageNumberText");
    expect(pagination).toContain('settings.pageNumberPosition === "footer"');
  });

  it("redémarre la numérotation uniquement aux frontières de section et continue si w:start est absent", () => {
    const raw = '<section data-writer-page="" data-section-index="0" data-page-settings="' +
      JSON.stringify({ pageNumbers: true, pageNumberStart: 1, differentFirstPage: true, firstHeaderText: "Couverture" }).replace(/"/g, "&quot;") +
      '"><p>Section 1</p></section><section data-writer-page="" data-section-index="1" data-page-settings="' +
      JSON.stringify({ pageNumbers: true }).replace(/"/g, "&quot;") +
      '"><p>Section 2</p></section>';
    const parsed = new DOMParser().parseFromString(buildReaderPaper(raw, "Numérotation par section"), "text/html");
    const pages = Array.from(parsed.querySelectorAll<HTMLElement>(".reader-paper"));
    expect(pages.map(page => page.dataset["readerSectionIndex"])).toEqual(["0", "1"]);
    const pagination = parsed.querySelector<HTMLScriptElement>("script[data-bersa-reader-pagination]")?.textContent || "";
    expect(pagination).toContain("let nextPageNumber = 1");
    expect(pagination).toContain("const sectionStart = index === 0 || sectionKey !== previousSectionKey");
    expect(pagination).toContain("if (sectionStart && Number.isInteger(rawStart)");
    expect(pagination).toContain("const firstPage = sectionStart && settings.differentFirstPage === true");
    expect(pagination).toContain("const evenPage = pageNumber % 2 === 0");
    expect(pagination).toContain('page.dataset["readerSectionIndex"] === first.dataset["readerSectionIndex"]');
  });

  it("restitue les notes de bas de page au bas de leur feuille et réserve leur hauteur dans la pagination", () => {
    const noteContent = [{
      type: "paragraph",
      attrs: { textAlign: "justify", fontSize: "9pt" },
      content: [
        { type: "text", text: "Note " },
        { type: "text", text: "importante", marks: [{ type: "bold" }] },
      ],
    }];
    const html = '<p>Texte principal<sup class="footnote-ref" id="fnref-docx-4-0" data-fn-id="docx-4-0" data-fn-num="4" data-note="Note importante" data-note-content="' +
      JSON.stringify(noteContent).replace(/&/g, "&amp;").replace(/"/g, "&quot;") +
      '"><a class="footnote-link" href="#fn-docx-4-0">4</a></sup></p>';
    const parsed = new DOMParser().parseFromString(buildReaderPaper(html, "Notes de bas de page"), "text/html");
    const pagination = parsed.querySelector<HTMLScriptElement>("script[data-bersa-reader-pagination]")?.textContent || "";
    expect(parsed.querySelector<HTMLElement>("sup.footnote-ref")?.dataset["note"]).toBe("Note importante");
    expect(parsed.querySelector("style")?.textContent).toContain(".reader-footnotes");
    expect(pagination).toContain('className = "reader-footnotes"');
    expect(pagination).toContain('aria-label", "Notes de bas de page"');
    expect(pagination).toContain("data-note-content");
    expect(pagination).toContain("appendFootnoteNodes");
    expect(pagination).toContain("footnotes.getBoundingClientRect().height");
    expect(pagination).toContain("getBoundingClientRect() already includes the mobile zoom scale");
    expect(pagination).toContain("footnoteHeight - 8 * scale");
    // A page split must never clone a superscript reference or duplicate its note ID.
    expect(pagination).toContain('block.querySelector("sup.footnote-ref")');
    expect(pagination).toContain("Keep the whole paragraph together; move it to the next page instead.");
    expect(pagination).toContain("readerFootnotesSignature");
    expect(pagination).toContain('item.id = entry.target || "fn-" + entry.id');
    expect(pagination).toContain('node.classList.contains("reader-footnotes")');
    expect(pagination).toContain("const splitFootnoteItem");
    expect(pagination).toContain("const paginateFootnoteContinuations");
    expect(pagination).toContain("const groups = []");
    expect(pagination).toContain("followingGroupPage");
    expect(pagination).toContain("area.style.maxHeight");
    expect(pagination).toContain("footnoteContinuationOf");
    expect(pagination).toContain("Suite des notes de bas de page");
    expect(pagination).toContain("paginateFootnoteContinuations();");
    expect(() => new Function(pagination)).not.toThrow();
  });

  it("prépare des cadres de continuation pour les notes riches trop longues sans perdre leurs marques", () => {
    const rich = [{
      type: "paragraph",
      content: [
        { type: "text", text: "Début " },
        { type: "text", text: "gras", marks: [{ type: "bold" }] },
        { type: "text", text: " puis lien", marks: [{ type: "link", attrs: { href: "https://example.test" } }] },
      ],
    }];
    const html = '<p>Appel<sup class="footnote-ref" id="fnref-long-1" data-fn-id="long-1" data-fn-num="1" data-note="Note longue" data-note-content="' +
      JSON.stringify(rich).replace(/&/g, "&amp;").replace(/"/g, "&quot;") +
      '"><a class="footnote-link" href="#fn-long-1">1</a></sup></p>';
    const parsed = new DOMParser().parseFromString(buildReaderPaper(html, "Note longue"), "text/html");
    const pagination = parsed.querySelector<HTMLScriptElement>("script[data-bersa-reader-pagination]")?.textContent || "";
    expect(pagination).toContain("const first = item.cloneNode(true)");
    expect(pagination).toContain("const follow = item.cloneNode(true)");
    expect(pagination).not.toContain("const first = item.cloneNode(false)");
    expect(pagination).toContain('follow.removeAttribute("id")');
    expect(pagination).toContain('follow.dataset["footnoteContinuationOf"]');
    expect(pagination).toContain('followContent.replaceChildren(after.cloneContents())');
    expect(pagination).toContain('followNumber.textContent.replace');
    expect(pagination).toContain('stack.insertBefore(next, followingGroupPage)');
    expect(pagination).toContain('const reservedHeights = new Map()');
    expect(pagination).toContain('const placeQueue = (queue, area, capacity)');
    expect(pagination).toContain('exact note-frame height that their body pagination already reserved');
    expect(pagination).toContain('area.style.maxHeight = "none"');
    expect(() => new Function(pagination)).not.toThrow();
  });

  it("fractionne réellement une note longue en feuilles de continuation sans perdre son texte", async () => {
    const noteText = "Texte de note riche conservé. ".repeat(180);
    const secondNoteText = "Deuxième note à préserver également. ".repeat(150);
    const noteHtml = (id: string, num: string, text: string) => {
      const rich = [{ type: "paragraph", content: [{ type: "text", text, marks: [{ type: "bold" }] }] }];
      return '<sup class="footnote-ref" id="fnref-' + id + '" data-fn-id="' + id + '" data-fn-num="' + num + '" data-note="Note longue" data-note-content="' +
        JSON.stringify(rich).replace(/&/g, "&amp;").replace(/"/g, "&quot;") +
        '"><a class="footnote-link" href="#fn-' + id + '">' + num + '</a></sup>';
    };
    const html = '<p>Appel 1' + noteHtml("runtime-1", "1", noteText) +
      ' et appel 2' + noteHtml("runtime-2", "2", secondNoteText) + '</p>';
    const parsed = new DOMParser().parseFromString(buildReaderPaper(html, "Continuation réelle"), "text/html");
    const pagination = parsed.querySelector<HTMLScriptElement>("script[data-bersa-reader-pagination]")?.textContent || "";
    const stack = parsed.querySelector<HTMLElement>(".reader-paper-stack");
    const style = parsed.querySelector("style");
    expect(stack).not.toBeNull();
    if (!stack) return;
    const injectedStyle = style?.cloneNode(true) || null;
    if (injectedStyle) document.head.append(injectedStyle);
    document.body.append(stack);
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    const originalScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    const originalRaf = window.requestAnimationFrame;
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0),
    });
    Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
      configurable: true,
      value: function (this: HTMLElement) {
        const rect = (height: number, top = 0): DOMRect => ({
          x: 0, y: top, top, left: 0, right: 794, bottom: top + height,
          width: 794, height, toJSON: () => ({}),
        } as DOMRect);
        if (this.classList.contains("reader-paper")) return rect(Number.parseFloat(this.style.height) || 1123);
        if (this.classList.contains("reader-footnotes")) {
          const measured = Math.ceil((this.textContent || "").length / 70) * 12 + this.children.length * 6 + 8;
          const max = Number.parseFloat(this.style.maxHeight) || measured;
          return rect(Math.min(measured, max));
        }
        if (this.closest(".reader-paper") && !this.closest(".reader-footnotes")) return rect(20, 100);
        return rect(0);
      },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get: function (this: HTMLElement) {
        if (this.classList.contains("reader-footnotes")) {
          return Math.ceil((this.textContent || "").length / 70) * 12 + this.children.length * 6 + 8;
        }
        return 0;
      },
    });
    try {
      await new Function("return " + pagination)();
      const areas = Array.from(stack.querySelectorAll<HTMLElement>(".reader-footnotes"));
      const fragments = areas.flatMap(area => Array.from(area.querySelectorAll<HTMLElement>(".reader-footnote-content")));
      expect(fragments.length).toBeGreaterThan(3);
      expect(fragments.map(fragment => fragment.textContent || "").join("")).toBe(noteText + secondNoteText);
      expect(stack.querySelectorAll("#fn-runtime-1")).toHaveLength(1);
      expect(stack.querySelectorAll("#fn-runtime-2")).toHaveLength(1);
      const items = areas.flatMap(area => Array.from(area.querySelectorAll<HTMLElement>(".reader-footnote-item")));
      const fragmentIds = items.map(item => item.id).filter(Boolean);
      expect(new Set(fragmentIds).size).toBe(fragmentIds.length);
      const chainedItems = items.filter(item => item.dataset["footnoteMasterId"]);
      expect(chainedItems.length).toBeGreaterThan(3);
      for (const item of chainedItems) {
        const followId = item.dataset["footnoteFollowId"];
        if (followId) {
          const follow = items.find(candidate => candidate.id === followId);
          expect(follow).toBeDefined();
          expect(follow?.dataset["footnoteMasterId"]).toBe(item.dataset["footnoteMasterId"]);
          expect(Number(follow?.dataset["footnotePart"])).toBe(Number(item.dataset["footnotePart"]) + 1);
        }
      }
      const continuations = areas.flatMap(area => Array.from(area.querySelectorAll<HTMLElement>("[data-footnote-continuation-of]")));
      expect(continuations.some(item => item.dataset["footnoteContinuationOf"] === "fn-runtime-1")).toBe(true);
      expect(continuations.some(item => item.dataset["footnoteContinuationOf"] === "fn-runtime-2")).toBe(true);
      expect(areas.every(area => area.getAttribute("aria-label")?.includes("notes de bas de page") || area.getAttribute("aria-label")?.includes("Notes de bas de page"))).toBe(true);
    } finally {
      stack.remove();
      injectedStyle?.parentNode?.removeChild(injectedStyle);
      Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", { configurable: true, value: originalRect });
      if (originalScrollHeight) Object.defineProperty(HTMLElement.prototype, "scrollHeight", originalScrollHeight);
      else delete (HTMLElement.prototype as unknown as { scrollHeight?: number }).scrollHeight;
      Object.defineProperty(window, "requestAnimationFrame", { configurable: true, value: originalRaf });
    }
  });

  it("ne répète pas l’en-tête réservé à la première page sur les feuilles suivantes", () => {
    const raw = attachLayout("<p>Contenu</p>", { version: 2, differentFirstPage: true, firstHeaderText: "En-tête de première page", headerText: "En-tête courant" });
    const parsed = new DOMParser().parseFromString(buildReaderPaper(raw, "En-têtes"), "text/html");
    expect(parsed.querySelector(".reader-header")?.getAttribute("data-first-page-only")).toBe("true");
    expect(parsed.querySelector("script[data-bersa-reader-pagination]")?.textContent).toContain('node.dataset["firstPageOnly"]');
  });
  it("ne regroupe pour la repagination que les feuilles qui partagent réellement leur mise en page", () => {
    const base = { format: "A4", pageWidthPx: 794, pageHeightPx: 1123, pageInsets: { top: 72, right: 72, bottom: 72, left: 72 }, headerText: "BERSA", footerText: "Page" };
    expect(readerPageLayoutSignature(base)).toBe(readerPageLayoutSignature({ ...base, pageInsets: { left: 72, bottom: 72, right: 72, top: 72 } }));
    expect(readerPageLayoutSignature(base)).not.toBe(readerPageLayoutSignature({ ...base, pageWidthPx: 900 }));
    expect(readerPageLayoutSignature(base)).not.toBe(readerPageLayoutSignature({ ...base, headerText: "Autre section" }));
    expect(readerPageLayoutSignature(base)).not.toBe(readerPageLayoutSignature({ ...base, headerDistance: "2cm" }));
    expect(readerPageLayoutSignature(base)).not.toBe(readerPageLayoutSignature({ ...base, firstHeaderText: "Première page" }));
    expect(readerPageLayoutSignature(base)).not.toBe(readerPageLayoutSignature({ ...base, differentOddEvenPages: true }));
    const html = buildReaderPaper('<section data-writer-page=""><p>Première feuille</p></section><section data-writer-page=""><p>Deuxième feuille</p></section>', "Pages identiques");
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.querySelectorAll(".reader-paper")).toHaveLength(2);
    const pagination = parsed.querySelector("script[data-bersa-reader-pagination]")?.textContent || "";
    expect(pagination).toContain("sharedGeometry");
    expect(pagination).toContain("bodyNodes");
    expect(pagination).toContain("Heterogeneous Word sections must paginate independently");
    expect(pagination).toContain("sectionRepeatBands");
    expect(pagination).toContain("makeSectionPage");
    expect(pagination).toContain("sectionInsertionAnchor");
    expect(pagination).toContain("stack.insertBefore(next, sectionInsertionAnchor.nextSibling)");
    expect(pagination).toContain("geometry(currentSectionPage)");
  });
  it("transmet la hauteur totale réelle de toutes les feuilles au conteneur du lecteur", () => {
    const parsed = new DOMParser().parseFromString(buildReaderPaper("<p>Texte</p>", "Hauteur"), "text/html");
    const script = parsed.querySelector<HTMLScriptElement>("script[data-bersa-reader-pagination]")?.textContent || "";
    expect(script).toContain("bersa-reader-document-height");
    expect(script).toContain("stack.getBoundingClientRect()");
    expect(script).toContain("bersa-reader-page-count");
    expect(script).toContain("new ResizeObserver(reportHeight)");
    expect(script).toContain('document.fonts?.addEventListener?.("loadingdone", reportHeight)');
  });
  it("attend les polices et les images avant de mesurer les limites physiques des pages", () => {
    const parsed = new DOMParser().parseFromString(buildReaderPaper('<p>Texte</p><img src="https://example.test/image.png">', "Chargement"), "text/html");
    const script = parsed.querySelector<HTMLScriptElement>("script[data-bersa-reader-pagination]")?.textContent || "";
    expect(script).toContain("document.fonts?.ready");
    expect(script).toContain("pendingImages");
    expect(script).toContain("requestAnimationFrame");
    expect(Number.parseFloat(parsed.querySelector<HTMLElement>(".reader-paper")?.style.getPropertyValue("--reader-content-height") || "0")).toBeCloseTo(930.52, 1);
    expect(parsed.querySelector("style")?.textContent).toContain("max-height:var(--reader-content-height,100%)");
  });
  it("prépare le découpage des longs paragraphes et les commandes de recherche dans le lecteur", () => {
    const parsed = new DOMParser().parseFromString(buildReaderPaper("<p>" + "Un paragraphe très long. ".repeat(1200) + "</p>", "Long"), "text/html");
    const pagination = parsed.querySelector<HTMLScriptElement>("script[data-bersa-reader-pagination]");
    expect(pagination?.textContent).toContain("splitBlock");
    expect(pagination?.textContent).toContain("makePage");
    expect(pagination?.textContent).toContain("splitTableAtPage");
    expect(pagination?.textContent).toContain("headerSections");
    expect(pagination?.textContent).toContain("repeatedHeader");
    expect(pagination?.textContent).toContain("headerSection.cloneNode(true)");
    expect(pagination?.textContent).toContain("reportHeight();");
    expect(pagination?.textContent).not.toContain("height: documentHeight");
    expect(pagination?.textContent).toContain("Math.ceil(rect.height + gap)");
    expect(pagination?.textContent).toContain("nextGroup.append(row.cloneNode(true))");
    expect(pagination?.textContent).toContain("bersa-reader-search");
    expect(Number.parseFloat(parsed.querySelector<HTMLElement>(".reader-paper")?.style.height || "0")).toBeCloseTo(1122.52, 1);
  });
  it("retire le contenu actif avant d’afficher le document", () => {
    const parsed = new DOMParser().parseFromString(buildReaderPaper('<script>alert(1)</script><p onclick="alert(1)">Texte</p><img src="javascript:alert(1)">', "Titre"), "text/html");
    expect(parsed.querySelectorAll("script:not([data-bersa-reader-pagination])").length).toBe(0);
    expect(parsed.querySelector("script[data-bersa-reader-pagination]")).not.toBeNull();
    expect(parsed.querySelector("p")?.hasAttribute("onclick")).toBe(false);
    expect(parsed.querySelector("img")?.hasAttribute("src")).toBe(false);
    expect(parsed.querySelector("p")?.textContent).toBe("Texte");
  });
  it("insère les espaces multiples et les tabulations sans les condenser dans Writer", () => {
    const root = Node.create({ name: "doc", topNode: true, content: "writerPage+" });
    const editor = new Editor({
      extensions: [StarterKit.configure({ document: false }), root, WriterPageNode],
      content: '<section data-writer-page=""><p></p></section>',
    });
    try {
      expect(insertWriterPagesAtSelection(editor, '<section data-writer-page=""><p>Un   texte\tconservé</p></section>')).toBe(true);
      expect(editor.state.doc.textContent).toBe("Un   texte\tconservé");
    } finally { editor.destroy(); }
  });
});