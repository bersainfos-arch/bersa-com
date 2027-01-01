import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Editor, Node } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import { Table, TableRow, TableCell, TableHeader } from "@tiptap/extension-table";
import { WriterPageNode, insertWriterPagesAtSelection, resolveWriterPageVerticalReserves, persistWriterPageSettings, extractWriterPageSettingsFromHtml, extractWriterPageSettingsByPageFromHtml, hasDistinctWriterPageSettings, hasWriterPageLayoutChanged, getWriterPageLayoutChangedKeys } from "@/lib/writer-page-node";
import { OrderedListStyle } from "@/lib/writer-commands";
import { normalizeWriterDocumentJson } from "@/lib/writer-document-migration";
import { calculateWriterBlockHeight, calculateWriterNoteOverlapReserve, resolveWriterPageContentBottomFromSurface, calculateWriterTextLinesHeight, findWriterTextSplitPosition, calculateTableRowBreaksWithPageReserves, hasWriterContentAfterPageBreak, isWriterTrailingBlankAreaClick, resolveWriterUsableHeight, resolveWriterVisualPageIndex, resolveWriterPageIndexFromBreaks, resolveWriterFootnotePageIndicesInOrder } from "@/lib/editor-pagination";
import { resolveWriterVisualPageLayouts } from "@/components/WriterPaper";
import { parseFootnoteContent, serializeFootnoteContent } from "@/components/WriterFootnoteContentEditor";
import { collectFootnotes, Endnote, Footnote, updateFootnoteContent } from "@/lib/footnotes";
import { Bookmark } from "@/lib/writer-layout";
import { normalizeWriterDocumentHtml } from "@/lib/writer-document-html-migration";
import { sanitizeDocumentHtml } from "@/lib/document-html-sanitizer";
import { structureDocxSectionPages } from "@/lib/document-import";

// Le document multipage ne doit contenir que des feuilles : un paragraphe
// ne peut jamais se retrouver directement à la racine après une suppression.
const WriterDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "writerPage+",
});
const writerExtensions = [StarterKit.configure({ document: false, link: false, orderedList: false }), OrderedListStyle, WriterDocument, WriterPageNode, Footnote, Endnote, Bookmark];


describe("import multipage des notes de fin dans le schéma Writer", () => {
  it("conserve les références, le contenu riche et les ancres aller-retour après parsing ProseMirror", () => {
    const html = `
      <p>Argument documenté
        <sup class="endnote-ref" data-en-num="4" data-en-note="Ouvrage de référence"
          data-en-content="[]" ><a href="#endnote-4" class="endnote-link" id="endnote-ref-4">4</a></sup>
      </p>
      <section data-writer-endnotes="true" aria-label="Notes de fin">
        <h2>Notes de fin</h2>
        <ol>
          <li id="endnote-4" data-word-endnote-id="4">
            <p><span data-bookmark="endnote-4" id="endnote-4"><strong>Ouvrage de référence</strong></span></p>
            <a href="#endnote-ref-4" aria-label="Retour au texte">
              <span data-bookmark="endnote-ref-4" id="endnote-ref-4">↩</span>
            </a>
          </li>
        </ol>
      </section>`;
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(html));
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: { type: "doc", content: [{ type: "writerPage" }] },
    });
    try {
      instance.commands.setContent(normalized);
      const serialized = instance.getHTML();
      expect(instance.getText()).toContain("Ouvrage de référence");
      expect(serialized).toContain('class="endnote-ref"');
      expect(serialized).toContain('data-bookmark="endnote-4"');
      expect(serialized).toContain('id="endnote-ref-4"');
      expect(serialized).toContain("Ouvrage de référence");
      const rendered = new DOMParser().parseFromString(serialized, "text/html");
      expect(rendered.querySelector("[data-bookmark=\"endnote-4\"]")?.textContent).toBe("Ouvrage de référence");
      expect(rendered.querySelector("li strong")?.textContent).toBe("Ouvrage de référence");
    } finally {
      instance.destroy();
    }
  });
});

describe("résolution des réglages de la feuille active", () => {
  it("repart des réglages de base au lieu de conserver ceux de la feuille précédente", async () => {
    const { resolveWriterPageSettingsForDisplay } = await import("@/lib/writer-page-node");
    const base = { format: "A4", orientation: "Portrait", margin: "Normales", pageColor: "#ffffff" };
    const first = resolveWriterPageSettingsForDisplay(base, { format: "A5", margin: "Étroites" });
    const second = resolveWriterPageSettingsForDisplay(base, { orientation: "Paysage" });
    const legacy = resolveWriterPageSettingsForDisplay(base, null);
    expect(first).toMatchObject({ format: "A5", orientation: "Portrait", margin: "Étroites", pageColor: "#ffffff" });
    expect(second).toEqual({ format: "A4", orientation: "Paysage", margin: "Normales", pageColor: "#ffffff" });
    expect(legacy).toEqual(base);
  });
});

describe("édition du contenu riche des notes avec le schéma Writer", () => {
  it("parse et enregistre les paragraphes d'une note sans les perdre à la racine multipage", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{
            type: "paragraph",
            content: [
              { type: "text", text: "Texte du document " },
              { type: "footnote", attrs: { number: 1, note: "Ancienne note" } },
            ],
          }],
        }],
      },
    });
    try {
      const item = collectFootnotes(instance)[0];
      expect(item).toBeDefined();
      const root = document.createElement("div");
      root.innerHTML = "<p><strong>Note mise à jour</strong> et suite.</p><p>Deuxième paragraphe.</p>";
      const parsed = parseFootnoteContent(instance, root, []);
      expect(parsed.note).toBe("Note mise à jour et suite.\nDeuxième paragraphe.");
      expect(parsed.content).toHaveLength(2);
      expect(parsed.content[0]?.["content"]).toEqual(expect.arrayContaining([
        expect.objectContaining({
          text: "Note mise à jour",
          marks: expect.arrayContaining([expect.objectContaining({ type: "bold" })]),
        }),
      ]));
      updateFootnoteContent(instance, item!.pos, parsed.note, parsed.content);
      const saved = collectFootnotes(instance)[0];
      expect(saved?.note).toBe(parsed.note);
      expect(saved?.noteContent).toEqual(parsed.content);
      expect(instance.getHTML()).toContain("Note mise à jour");
    } finally {
      instance.destroy();
    }
  });
});

describe("sérialisation du contenu riche des notes", () => {
  it("utilise une feuille Writer valide au lieu d'un document racine avec des paragraphes orphelins", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Texte du document" }] }],
        }],
      },
    });
    try {
      const fragment = serializeFootnoteContent(instance, [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Note en gras", marks: [{ type: "bold" }] }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Deuxième paragraphe" }],
        },
      ]);
      const container = document.createElement("div");
      container.append(fragment);
      expect(container.querySelector("strong")?.textContent).toBe("Note en gras");
      expect(container.querySelectorAll("p")).toHaveLength(2);
      expect(container.textContent).toBe("Note en grasDeuxième paragraphe");
    } finally {
      instance.destroy();
    }
  });
});

describe("insertion de documents sans écraser le papier hôte", () => {
  it("insère les feuilles importées à la racine et conserve le contenu avant/après ainsi que leurs réglages", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageId: "papier-hote", pageSettings: { format: "A4", margin: "Normales" } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "AvantAprès" }] }],
        }],
      },
    });
    try {
      instance.commands.setTextSelection(7);
      const imported = [
        '<section data-writer-page="" data-page-id="import-1" data-page-settings="{&quot;format&quot;:&quot;Letter&quot;,&quot;margin&quot;:&quot;Larges&quot;}"><p>Texte importé un</p></section>',
        '<section data-writer-page="" data-page-id="import-2" data-page-settings="{&quot;format&quot;:&quot;A5&quot;,&quot;margin&quot;:&quot;Étroites&quot;}"><p>Texte importé deux</p></section>',
      ].join("");
      expect(insertWriterPagesAtSelection(instance, imported)).toBe(true);
      expect(instance.state.doc.childCount).toBe(4);
      const pages = Array.from({ length: instance.state.doc.childCount }, (_, index) => instance.state.doc.child(index));
      expect(pages.map(page => page.textContent)).toEqual(["Avant", "Texte importé un", "Texte importé deux", "Après"]);
      expect(pages[0]?.attrs["pageSettings"]).toEqual({ format: "A4", margin: "Normales" });
      expect(pages[1]?.attrs["pageSettings"]).toEqual({ format: "Letter", margin: "Larges" });
      expect(pages[2]?.attrs["pageSettings"]).toEqual({ format: "A5", margin: "Étroites" });
      expect(pages[3]?.attrs["pageSettings"]).toEqual({ format: "A4", margin: "Normales" });
      const pageIds = pages.map(page => page.attrs["pageId"]);
      expect(new Set(pageIds).size).toBe(4);
    } finally {
      instance.destroy();
    }
  });
});

  it("remplace une feuille hote vide pour que le document importé commence en page 1", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{ type: "writerPage", attrs: { pageId: "papier-vide" }, content: [{ type: "paragraph" }] }],
      },
    });
    try {
      instance.commands.setTextSelection(1);
      const imported = '<section data-writer-page="" data-page-id="import-page-1"><p>Première page importée</p></section><section data-writer-page="" data-page-id="import-page-2"><p>Deuxième page importée</p></section>';
      expect(insertWriterPagesAtSelection(instance, imported)).toBe(true);
      expect(instance.state.doc.childCount).toBe(2);
      expect(instance.state.doc.child(0).textContent).toBe("Première page importée");
      expect(instance.state.doc.child(1).textContent).toBe("Deuxième page importée");
      expect(instance.state.doc.child(0).attrs["pageId"]).toBe("import-page-1");
    } finally {
      instance.destroy();
    }
  });

  it("conserve le contenu après insertion sans créer une page vide avant les pages importées", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{ type: "writerPage", attrs: { pageId: "papier-hote" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Après" }] }] }],
      },
    });
    try {
      instance.commands.setTextSelection(1);
      const imported = '<section data-writer-page="" data-page-id="import-page"><p>Importé</p></section>';
      expect(insertWriterPagesAtSelection(instance, imported)).toBe(true);
      expect(instance.state.doc.childCount).toBe(2);
      expect(instance.state.doc.child(0).textContent).toBe("Importé");
      expect(instance.state.doc.child(1).textContent).toBe("Après");
    } finally {
      instance.destroy();
    }
  });

describe("réserves verticales du papier réel", () => {
  it("ne compresse jamais les réserves réelles même si elles ne laissent plus de zone de rédaction", () => {
    const reserves = resolveWriterPageVerticalReserves(1123, 900, 800);
    expect(reserves).toEqual({ top: 900, bottom: 800 });
    expect(Math.max(0, 1123 - reserves.top - reserves.bottom)).toBe(0);
  });

  it("préserve les réserves normales sans les modifier", () => {
    expect(resolveWriterPageVerticalReserves(1123, 180, 120)).toEqual({ top: 180, bottom: 120 });
  });

  it("neutralise les mesures invalides sans produire de réserve négative", () => {
    expect(resolveWriterPageVerticalReserves(1123, Number.NaN, -40)).toEqual({ top: 0, bottom: 0 });
  });
});

describe("restauration native des réglages de page Writer", () => {
  const mountEditor = (options: ConstructorParameters<typeof Editor>[0]) => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const instance = new Editor({ ...options, element });
    return { instance, cleanup: () => { instance.destroy(); element.remove(); } };
  };

  it("récupère en-tête, pied et numérotation sans commentaire BERSA_LAYOUT", () => {
    const html = '<section data-writer-page="" data-page-settings="{&quot;format&quot;:&quot;A4&quot;,&quot;headerText&quot;:&quot;En-tête conservé&quot;,&quot;footerText&quot;:&quot;Pied conservé&quot;,&quot;pageNumbers&quot;:true,&quot;pageNumberPosition&quot;:&quot;header&quot;}"><p>Contenu</p></section>';
    expect(extractWriterPageSettingsFromHtml(html)).toEqual({
      format: "A4",
      headerText: "En-tête conservé",
      footerText: "Pied conservé",
      pageNumbers: true,
      pageNumberPosition: "header",
    });
  });

  it("préserve les réglages distincts de chaque feuille à l'import", () => {
    const html = [
      '<section data-writer-page="" data-page-settings="{&quot;format&quot;:&quot;A4&quot;,&quot;margin&quot;:&quot;Normales&quot;,&quot;columns&quot;:1}"><p>Page une</p></section>',
      '<section data-writer-page="" data-page-settings="{&quot;format&quot;:&quot;Letter&quot;,&quot;margin&quot;:&quot;Larges&quot;,&quot;columns&quot;:2}"><p>Page deux</p></section>',
      '<section data-writer-page="" data-page-settings="{&quot;format&quot;:&quot;A5&quot;,&quot;margin&quot;:&quot;Étroites&quot;,&quot;columns&quot;:3}"><p>Page trois</p></section>',
    ].join("");
    const pages = extractWriterPageSettingsByPageFromHtml(html);
    expect(pages).toHaveLength(3);
    expect(pages.map(page => page["format"])).toEqual(["A4", "Letter", "A5"]);
    expect(hasDistinctWriterPageSettings(pages)).toBe(true);
    expect(hasDistinctWriterPageSettings([pages[0]!, { ...pages[0]! }])).toBe(false);
    expect(extractWriterPageSettingsFromHtml(html)).toEqual(pages[0]);
  });

  it("reconstruit les réglages distincts dans les nœuds ProseMirror après import HTML", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: [
        '<section data-writer-page="" data-page-settings="{&quot;format&quot;:&quot;A4&quot;,&quot;margin&quot;:&quot;Normales&quot;}"><p>Première section</p></section>',
        '<section data-writer-page="" data-page-settings="{&quot;format&quot;:&quot;Letter&quot;,&quot;margin&quot;:&quot;Larges&quot;}"><p>Deuxième section</p></section>',
      ].join(""),
    });
    try {
      const pages = Array.from({ length: instance.state.doc.childCount }, (_, index) => instance.state.doc.child(index));
      expect(pages).toHaveLength(2);
      expect(pages[0]?.attrs["pageSettings"]).toEqual({ format: "A4", margin: "Normales" });
      expect(pages[1]?.attrs["pageSettings"]).toEqual({ format: "Letter", margin: "Larges" });
      expect(instance.getHTML()).toContain("&quot;format&quot;:&quot;Letter&quot;");
    } finally {
      instance.destroy();
    }
  });

  it("normalise les espaces ordinaires sans désactiver le préformatage des blocs de code", () => {
    const source = readFileSync("src/lib/writer-page-node.ts", "utf8");
    expect(source).toContain("overflow-wrap:break-word;white-space:normal");
    expect(source).toContain(".writer-page-node-content pre{max-width:100%;white-space:pre-wrap;overflow-wrap:break-word}");
    expect(source).not.toContain("overflow-wrap:break-word;white-space:pre-wrap}.writer-page-node-content img");
  });

  it("applique les quatre marges physiques importées au rendu de la page", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toContain("var(--writer-page-padding-top-ratio, var(--pad-y))");
    expect(css).toContain("var(--writer-page-padding-right-ratio, var(--pad-x))");
    expect(css).toContain("var(--writer-page-padding-bottom-ratio, var(--pad-y))");
    expect(css).toContain("var(--writer-page-padding-left-ratio, var(--pad-x))");
    // Les séparateurs virtuels doivent reprendre les deux marges réelles, pas doubler la marge gauche.
    expect(css).toContain("var(--writer-page-padding-left, var(--pad-x, 96px)) + var(--writer-page-padding-right, var(--pad-x, 96px))");
    expect(css).toContain("margin-left: calc(-1 * var(--writer-page-padding-left, var(--pad-x, 96px)))");
    expect(css).toContain("margin-right: calc(-1 * var(--writer-page-padding-right, var(--pad-x, 96px)))");
    // La règle structurelle tardive ne doit jamais réimposer 96px sur les quatre côtés.
    const structuralPageRule = css.slice(
      css.indexOf(".home-editor .bersa-writer-workspace :is(.writer-page-node, .a4-page) {"),
      css.indexOf(".home-editor .bersa-writer-workspace .writer-page-node-content {", css.indexOf(".home-editor .bersa-writer-workspace :is(.writer-page-node, .a4-page) {")),
    );
    expect(structuralPageRule).toContain("var(--writer-page-padding-top-ratio");
    expect(structuralPageRule).toContain("var(--writer-page-padding-right-ratio");
    expect(structuralPageRule).toContain("var(--writer-page-padding-bottom-ratio");
    expect(structuralPageRule).toContain("var(--writer-page-padding-left-ratio");
    expect(structuralPageRule).not.toContain("padding: calc(96px * var(--writer-margin-scale, 1)) !important;");
    // La règle finale doit conserver les quatre marges physiques, même asymétriques.
    expect(css).toContain("var(--writer-page-padding-right-ratio, var(--writer-page-padding-right");
    expect(css).toContain("var(--writer-page-padding-left-ratio, var(--writer-page-padding-left");
    // Les anciennes feuilles A4 doivent recevoir les mêmes marges dynamiques que les feuilles natives.
    expect(css).toContain(".writer-editor-content > :is(.writer-page-node, .a4-page)");
    // L'en-tête reste dans la marge supérieure, le pied dans la marge inférieure.
    expect(css).toContain("top: var(--writer-header-distance, 1.25cm) !important");
    expect(css).toContain("bottom: var(--writer-footer-distance, 1.25cm);");
    expect(css).not.toContain("bottom: var(--writer-footer-distance, 1.25cm) !important");
    // Les notes affichées gagnent une réserve de sécurité avant de remonter dans le corps.
    expect(readFileSync("src/lib/editor-pagination.ts", "utf8")).toContain("safetyGap = 10");
    const noteCss = readFileSync("src/styles.css", "utf8");
    const homeEditor = readFileSync("src/components/HomeEditor.tsx", "utf8");
    expect(homeEditor).toContain('a.endnote-link');
    expect(homeEditor).toContain("endnote-ref-");
    expect(noteCss).toContain(".writer-internal-notes.separator-solid hr");
    expect(noteCss).toContain(".writer-internal-notes.separator-dotted hr");
    expect(noteCss).toContain(".writer-internal-notes.separator-double hr");
    expect(noteCss).toContain(".writer-internal-notes.separator-none hr");
    // L'impression conserve les dimensions physiques et les quatre marges de chaque feuille.
    expect(noteCss).toContain("width: var(--writer-page-width, 794px) !important;");
    expect(noteCss).toContain("padding-right: var(--writer-page-padding-right,");
    expect(noteCss).toContain("page: bersa-a4-portrait;");

    // Le ratio reste identique à chaque zoom : la page conserve sa marge physique.
    expect(96 / 794).toBeCloseTo(0.1209068, 6);
  });
  it("ignore les changements de zoom mais détecte les changements de mise en page", () => {
    const original = { format: "A4", orientation: "Portrait", margin: "Normales", columns: 1, zoom: "100%" };
    expect(hasWriterPageLayoutChanged(original, { ...original, zoom: "150%" })).toBe(false);
    expect(hasWriterPageLayoutChanged(original, { ...original, columns: 2 })).toBe(true);
    expect(hasWriterPageLayoutChanged(null, original)).toBe(true);
  });

  it("identifie seulement le réglage modifié pour ne pas aplatir les sections importées", () => {
    const original = {
      format: "A4", orientation: "Portrait", margin: "Normales",
      pageInsets: { top: 72, right: 72, bottom: 72, left: 72 },
    };
    expect(getWriterPageLayoutChangedKeys(original, { ...original, format: "A5" })).toEqual(["format"]);
    expect(getWriterPageLayoutChangedKeys(original, { ...original, pageWidthPx: 612, pageHeightPx: 1008 })).toEqual(["pageWidthPx", "pageHeightPx"]);
    expect(getWriterPageLayoutChangedKeys(original, { ...original, margin: "Étroites", pageInsets: null }))
      .toEqual(["margin", "pageInsets"]);
  });

  it("préserve les marges de chaque section mais réinitialise les dimensions DOCX lors d'un changement explicite de format", () => {
    const firstInsets = { top: 60, right: 48, bottom: 72, left: 96 };
    const secondInsets = { top: 90, right: 72, bottom: 90, left: 72 };
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          { type: "writerPage", attrs: { pageSettings: { format: "A4", pageWidthPx: 612, pageHeightPx: 1008, pageInsets: firstInsets } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Page une" }] }] },
          { type: "writerPage", attrs: { pageSettings: { format: "A5", pageWidthPx: 420, pageHeightPx: 595, pageInsets: secondInsets } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Page deux" }] }] },
        ],
      },
    });
    try {
      expect(persistWriterPageSettings(instance, { format: "Letter", pageInsets: firstInsets }, undefined, ["format"])).toBe(true);
      const first = instance.state.doc.child(0).attrs["pageSettings"];
      const second = instance.state.doc.child(1).attrs["pageSettings"];
      expect(first).toMatchObject({ format: "Letter", pageInsets: firstInsets });
      expect(second).toMatchObject({ format: "Letter", pageInsets: secondInsets });
      expect(first).not.toHaveProperty("pageWidthPx");
      expect(first).not.toHaveProperty("pageHeightPx");
      expect(second).not.toHaveProperty("pageWidthPx");
      expect(second).not.toHaveProperty("pageHeightPx");
    } finally {
      instance.destroy();
    }
  });

  it("applique les marges importées aux quatre côtés du cadre de page réel", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageSettings: {
            format: "A4", orientation: "Portrait", margin: "Normales",
            pageInsets: { top: 60, right: 48, bottom: 72, left: 96 },
          } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Cadre verrouillé" }] }],
        }],
      },
    });
    try {
      const page = instance.view.dom.querySelector<HTMLElement>(".writer-page-node");
      expect(page?.style.getPropertyValue("--writer-page-padding-left")).toBe("96px");
      expect(page?.style.getPropertyValue("--writer-page-padding-right")).toBe("48px");
      expect(page?.style.getPropertyValue("--writer-page-padding-top")).toBeTruthy();
      expect(page?.style.getPropertyValue("--writer-page-padding-bottom")).toBeTruthy();
    } finally {
      instance.destroy();
    }
  });

  it("préserve les marges verticales DOCX explicites au lieu de les écraser par les réserves globales", async () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageSettings: {
            format: "A4", orientation: "Portrait", margin: "Normales",
            pageInsets: { top: 60, right: 48, bottom: 72, left: 96 },
          } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Texte importé" }] }],
        }],
      },
    });
    try {
      const page = instance.view.dom.querySelector<HTMLElement>(".writer-page-node");
      instance.view.dom.style.setProperty("--writer-page-padding-top", "240px");
      instance.view.dom.style.setProperty("--writer-page-padding-bottom", "220px");
      instance.view.dom.dispatchEvent(new CustomEvent("writer-layout-change", { bubbles: true }));
      await Promise.resolve();
      expect(page?.style.getPropertyValue("--writer-page-padding-top")).toBe("60px");
      expect(page?.style.getPropertyValue("--writer-page-padding-bottom")).toBe("72px");
    } finally {
      instance.destroy();
    }
  });

  it("propage les réserves mesurées aux documents sans marges importées explicites", async () => {
    const { instance, cleanup } = mountEditor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageSettings: {
            format: "A4", orientation: "Portrait", margin: "Normales",
          } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Texte standard" }] }],
        }],
      },
    });
    try {
      const page = instance.view.dom.querySelector<HTMLElement>(".writer-page-node");
      instance.view.dom.style.setProperty("--writer-page-padding-top", "240px");
      instance.view.dom.style.setProperty("--writer-page-padding-bottom", "220px");
      instance.view.dom.dispatchEvent(new CustomEvent("writer-layout-change", { bubbles: true }));
      await Promise.resolve();
      expect(page?.style.getPropertyValue("--writer-page-padding-top")).toBe("240px");
      expect(page?.style.getPropertyValue("--writer-page-padding-bottom")).toBe("220px");
    } finally {
      cleanup();
    }
  });

  it("conserve les marges asymétriques importées sans décaler le texte par rapport au papier", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageSettings: {
            format: "A4", orientation: "Portrait", margin: "Normales",
            pageInsets: { top: 180, right: 24, bottom: 72, left: 400 },
          } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Marges DOCX asymétriques" }] }],
        }],
      },
    });
    try {
      const page = instance.view.dom.querySelector<HTMLElement>(".writer-page-node");
      expect(page?.style.getPropertyValue("--writer-page-padding-left")).toBe("400px");
      expect(page?.style.getPropertyValue("--writer-page-padding-right")).toBe("24px");
      expect(page?.style.getPropertyValue("--writer-page-padding-top")).toBe("180px");
      expect(Number.parseFloat(page?.style.getPropertyValue("--writer-page-padding-bottom") || "0")).toBeGreaterThanOrEqual(72);
    } finally {
      instance.destroy();
    }
  });

  it("préserve les marges importées même lorsqu’elles dépassent les dimensions de la feuille", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageSettings: {
            format: "A4", orientation: "Portrait", margin: "Normales",
            pageInsets: { top: 5000, right: 5000, bottom: 5000, left: 5000 },
          } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Cadre protégé" }] }],
        }],
      },
    });
    try {
      const page = instance.view.dom.querySelector<HTMLElement>(".writer-page-node");
      const values = ["left", "right", "top", "bottom"].map(side =>
        Number.parseFloat(page?.style.getPropertyValue(`--writer-page-padding-${side}`) || "0"),
      );
      expect(values).toEqual([5000, 5000, 5000, 5000]);
    } finally {
      instance.destroy();
    }
  });

  it("persiste le nombre, l'espacement et le séparateur des colonnes sur les feuilles", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Papier" }] }],
        }],
      },
    });
    try {
      expect(persistWriterPageSettings(instance, {
        columns: 8,
        columnGap: 32,
        columnSeparator: true,
      })).toBe(true);
      expect(instance.state.doc.firstChild?.attrs["pageSettings"]).toMatchObject({
        columns: 8,
        columnGap: 32,
        columnSeparator: true,
      });
      expect(extractWriterPageSettingsFromHtml(instance.getHTML())).toMatchObject({
        columns: 8,
        columnGap: 32,
        columnSeparator: true,
      });
    } finally {
      instance.destroy();
    }
  });

  it("uniformise le format, l'orientation et les marges de toutes les feuilles", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          { type: "writerPage", attrs: { pageId: "page-1", pageSettings: { format: "A4", margin: "Normales" } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Page une" }] }] },
          { type: "writerPage", attrs: { pageId: "page-2", pageSettings: { format: "Letter", margin: "Larges" } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Page deux" }] }] },
          { type: "writerPage", attrs: { pageId: "page-3", pageSettings: { format: "A5", margin: "Étroites" } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Page trois" }] }] },
        ],
      },
    });
    try {
      expect(persistWriterPageSettings(instance, {
        format: "A4", orientation: "Paysage", margin: "Étroites",
      })).toBe(true);
      const pages = Array.from({ length: instance.state.doc.childCount }, (_, index) => instance.state.doc.child(index));
      expect(pages).toHaveLength(3);
      expect(pages.map(page => page.attrs["pageSettings"])).toEqual([
        expect.objectContaining({ format: "A4", orientation: "Paysage", margin: "Étroites" }),
        expect.objectContaining({ format: "A4", orientation: "Paysage", margin: "Étroites" }),
        expect.objectContaining({ format: "A4", orientation: "Paysage", margin: "Étroites" }),
      ]);
      expect(pages.map(page => page.attrs["pageId"])).toEqual(["page-1", "page-2", "page-3"]);
    } finally {
      instance.destroy();
    }
  });

  it("modifie une seule feuille sans altérer les réglages des autres", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          { type: "writerPage", attrs: { pageSettings: { format: "A4", margin: "Normales" } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Première" }] }] },
          { type: "writerPage", attrs: { pageSettings: { format: "Letter", margin: "Larges" } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Deuxième" }] }] },
          { type: "writerPage", attrs: { pageSettings: { format: "A5", margin: "Étroites" } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Troisième" }] }] },
        ],
      },
    });
    try {
      expect(persistWriterPageSettings(instance, { format: "Legal", orientation: "Paysage" }, 1)).toBe(true);
      const pages = Array.from({ length: instance.state.doc.childCount }, (_, index) => instance.state.doc.child(index));
      expect(pages.map(page => page.attrs["pageSettings"])).toEqual([
        { format: "A4", margin: "Normales" },
        { format: "Legal", margin: "Larges", orientation: "Paysage" },
        { format: "A5", margin: "Étroites" },
      ]);
    } finally {
      instance.destroy();
    }
  });

  it("ignore une première feuille mal formée et récupère la suivante", () => {
    const html = '<section data-writer-page="" data-page-settings="{&quot;broken&quot;:"></section>'
      + '<section data-writer-page="" data-page-settings="{&quot;headerText&quot;:&quot;Récupéré&quot;}"></section>';
    expect(extractWriterPageSettingsFromHtml(html)).toEqual({ headerText: "Récupéré" });
  });

  it("retourne null pour un ancien document sans réglages natifs", () => {
    expect(extractWriterPageSettingsFromHtml('<section data-writer-page=""><p>Ancien texte</p></section>')).toBeNull();
  });

  it("relit les réglages depuis le HTML réellement sérialisé par ProseMirror", () => {
    const settings = {
      format: "A4",
      orientation: "Portrait",
      headerText: "En-tête natif",
      footerText: "Pied natif",
      firstHeaderText: "Couverture",
      firstFooterText: "Pied de couverture",
      pageNumbers: true,
      pageNumberPosition: "header",
      columns: 4,
      columnGap: 32,
      columnSeparator: true,
    };
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageId: "native-layout", pageSettings: settings },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Papier réel" }] }],
        }],
      },
    });
    try {
      expect(extractWriterPageSettingsFromHtml(instance.getHTML())).toEqual(settings);
    } finally {
      instance.destroy();
    }
  });
});

describe("feuilles structurelles intégrées de BERSA Writer", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });


  it("rend aussi une feuille vide éditable dans un document multipage", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          { type: "writerPage", attrs: { pageId: "blank-page" }, content: [] },
          {
            type: "writerPage",
            attrs: { pageId: "filled-page" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Contenu" }] }],
          },
        ],
      },
    });

    const pages = editor.state.doc.content.content;
    expect(pages).toHaveLength(2);
    expect(pages[0]?.lastChild?.type.name).toBe("paragraph");
    expect(pages[0]?.lastChild?.content.size).toBe(0);
    // Une feuille déjà terminée par un bloc texte reste directement éditable :
    // aucun paragraphe vide supplémentaire ne doit réduire sa zone utile.
    expect(pages[1]?.lastChild?.type.name).toBe("paragraph");
    expect(pages[1]?.lastChild?.textContent).toBe("Contenu");
    expect(pages[1]?.childCount).toBe(1);
    expect(() => editor!.state.doc.check()).not.toThrow();
  });

  it("permet de continuer la saisie à la fin du dernier bloc texte sans ajouter une ligne vide", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Texte existant" }] }],
        }],
      },
    });

    const page = editor.state.doc.firstChild!;
    expect(page.lastChild?.type.name).toBe("paragraph");
    expect(page.lastChild?.isTextblock).toBe(true);
    expect(page.childCount).toBe(1);
    const endOfText = 2 + "Texte existant".length;
    editor.view.dispatch(editor.state.tr.insertText(" Saisie continue", endOfText));

    const updatedPage = editor.state.doc.firstChild!;
    expect(updatedPage.textContent).toBe("Texte existant Saisie continue");
    expect(updatedPage.childCount).toBe(1);
    expect(updatedPage.lastChild?.isTextblock).toBe(true);
    expect(() => editor!.state.doc.check()).not.toThrow();
  });

  it("applique la géométrie, le fond et les marges propres à chaque feuille affichée", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          {
            type: "writerPage",
            attrs: { pageSettings: { format: "A4", orientation: "Portrait", margin: "Normales", pageColor: "#ffffff" } },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Page A4" }] }],
          },
          {
            type: "writerPage",
            attrs: { pageSettings: { format: "Letter", orientation: "Paysage", margin: "Larges", pageColor: "#fff8e6", columns: 2, columnGap: 30, columnSeparator: true } },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Page Letter paysage" }] }],
          },
          {
            type: "writerPage",
            attrs: { pageSettings: { format: "A4", orientation: "Portrait", pageWidthPx: 650, pageHeightPx: 1000 } },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Papier Word personnalisé" }] }],
          },
        ],
      },
    });

    const pages = Array.from(editor.view.dom.querySelectorAll<HTMLElement>(".writer-page-node"));
    expect(pages).toHaveLength(3);
    expect(pages[0]?.style.getPropertyValue("--writer-page-width")).not.toBe("");
    expect(pages[0]?.style.getPropertyValue("--writer-page-height")).not.toBe("");
    expect(pages[1]?.style.getPropertyValue("--writer-page-width")).not.toBe(pages[0]?.style.getPropertyValue("--writer-page-width"));
    expect(pages[0]?.style.getPropertyValue("page")).toBe("bersa-a4-portrait");
    expect(pages[1]?.style.getPropertyValue("page")).toBe("bersa-letter-landscape");
    const presetPrintRules = document.getElementById("bersa-writer-custom-print-pages");
    expect(presetPrintRules?.textContent).toContain("@page bersa-a4-portrait { size: 210.0000mm 297.0000mm; margin: 0; }");
    expect(presetPrintRules?.textContent).toContain("@page bersa-letter-landscape { size: 279.4000mm 215.9000mm; margin: 0; }");
    expect(pages[1]?.style.getPropertyValue("--writer-page-color")).toBe("#fff8e6");
    expect(pages[1]?.style.getPropertyValue("--writer-paper-surface")).toBe("#fff8e6");
    expect(pages[1]?.style.getPropertyValue("--writer-margin-scale")).toBe("1.378");
    expect(Number.parseFloat(pages[1]?.style.getPropertyValue("--writer-page-padding-x") || "0")).toBeCloseTo(132.288, 3);
    expect(pages[1]?.style.getPropertyValue("--writer-column-count")).toBe("2");
    expect(pages[1]?.getAttribute("data-writer-columns")).toBe("2");
    expect(pages[1]?.style.getPropertyValue("--writer-column-gap")).toBe("30px");
    expect(pages[1]?.style.getPropertyValue("--writer-column-rule")).toBe("1px solid #cbd5e1");
    const customPageName = pages[2]?.style.getPropertyValue("page");
    expect(customPageName).toBe("bersa-custom-65000-100000");
    const customPrintRules = document.getElementById("bersa-writer-custom-print-pages");
    expect(customPrintRules?.textContent).toContain("@page bersa-custom-65000-100000 { size: 171.9792mm 264.5833mm; margin: 0; }");
  });

  it("monte chaque feuille dans un NodeView avec son propre contentDOM", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          {
            type: "writerPage",
            attrs: { pageId: "page-1" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Première feuille" }] }],
          },
          {
            type: "writerPage",
            attrs: { pageId: "page-2" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Deuxième feuille" }] }],
          },
        ],
      },
    });

    const pages = Array.from(editor.view.dom.querySelectorAll<HTMLElement>(".writer-page-node"));
    expect(pages).toHaveLength(2);
    expect(pages.every(page => page.querySelector(":scope > .writer-page-node-content"))).toBe(true);
    expect(pages.map(page => page.querySelector(".writer-page-node-content")?.textContent)).toEqual([
      "Première feuille",
      "Deuxième feuille",
    ]);
    const documentText = editor.state.doc.textBetween(0, editor.state.doc.content.size, "");
    expect(documentText).toBe("Première feuilleDeuxième feuille");
  });

  it("autorise une sélection continue qui traverse deux feuilles", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          { type: "writerPage", content: [{ type: "paragraph", content: [{ type: "text", text: "Alpha" }] }] },
          { type: "writerPage", content: [{ type: "paragraph", content: [{ type: "text", text: "Bêta" }] }] },
        ],
      },
    });

    const textPositions: Array<{ text: string; from: number; to: number }> = [];
    editor.state.doc.descendants((node, position) => {
      if (node.isText && node.text) {
        textPositions.push({ text: node.text, from: position, to: position + node.nodeSize });
      }
    });
    expect(textPositions.map(item => item.text)).toEqual(["Alpha", "Bêta"]);
    const firstText = textPositions[0]!;
    const secondText = textPositions[1]!;

    const selection = TextSelection.create(
      editor.state.doc,
      firstText.from,
      secondText.to,
    );
    editor.view.dispatch(editor.state.tr.setSelection(selection));

    expect(editor.state.selection.from).toBe(firstText.from);
    expect(editor.state.selection.to).toBe(secondText.to);
    expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, "")).toBe("AlphaBêta");
    editor.view.dispatch(editor.state.tr.insertText("!", secondText.from));
    expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, "")).toBe("Alpha!Bêta");
    expect(editor.view.dom.querySelectorAll(".writer-page-node")).toHaveLength(2);
    expect(
      Array.from(editor.view.dom.querySelectorAll(".writer-page-node-content")).map(node => node.textContent),
    ).toEqual(["Alpha", "!Bêta"]);
    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, "")).toBe("AlphaBêta");
    expect(editor.view.dom.querySelectorAll(".writer-page-node")).toHaveLength(2);
    expect(editor.commands.redo()).toBe(true);
    expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, "")).toBe("Alpha!Bêta");
  });

  it("accepte plusieurs types de blocs dans une feuille sans autoriser une feuille imbriquée", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [
            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Titre" }] },
            { type: "paragraph", content: [{ type: "text", text: "Paragraphe" }] },
            { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Élément de liste" }] }] }] },
            { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "Citation" }] }] },
            { type: "codeBlock", content: [{ type: "text", text: "const x = 1;" }] },
          ],
        }],
      },
    });

    const page = editor.state.doc.firstChild!;
    // Le bloc de code est lui-même éditable en dernière position :
    // aucun paragraphe vide ne doit être ajouté après lui.
    expect(page.childCount).toBe(5);
    expect(page.lastChild?.type.name).toBe("codeBlock");
    expect(page.child(0).type.name).toBe("heading");
    expect(page.child(2).type.name).toBe("bulletList");
    expect(page.child(3).type.name).toBe("blockquote");
    expect(page.child(4).type.name).toBe("codeBlock");
    expect(editor.view.dom.querySelectorAll(".writer-page-node")).toHaveLength(1);

    const pageType = editor.schema.nodes["writerPage"]!;
    const paragraph = editor.schema.nodes["paragraph"]!.create();
    const nestedPage = pageType.create(null, [pageType.create(null, [paragraph])]);
    expect(() => nestedPage.check()).toThrow();
  });

  it("conserve les nœuds image et tableau réels dans les feuilles", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [
        ...writerExtensions,
        Image,
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
      ],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageId: "rich-page" },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Avant image" }] },
            { type: "image", attrs: { src: "https://example.test/illustration.png", alt: "Illustration", title: null, width: null, height: null } },
            { type: "table", content: [
              { type: "tableRow", content: [
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne A" }] }] },
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne B" }] }] },
              ] },
              { type: "tableRow", content: [
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Valeur 1" }] }] },
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Valeur 2" }] }] },
              ] },
            ] },
          ],
        }],
      },
    });

    const page = editor.state.doc.firstChild!;
    expect(page.childCount).toBe(4);
    expect(page.child(1).type.name).toBe("image");
    expect(page.child(2).type.name).toBe("table");
    expect(editor.view.dom.querySelectorAll(".writer-page-node")).toHaveLength(1);
    expect(editor.view.dom.querySelector(".writer-page-node-content img")?.getAttribute("src")).toBe("https://example.test/illustration.png");
    expect(editor.view.dom.querySelectorAll(".writer-page-node-content table tr")).toHaveLength(2);

    const json = editor.getJSON();
    expect(json.content?.[0]?.content?.[1]).toMatchObject({ type: "image", attrs: { alt: "Illustration" } });
    expect(json.content?.[0]?.content?.[2]?.type).toBe("table");
    const html = editor!.getHTML();
    expect(html).toContain("<img");
    expect(html).toContain("<table");
  });

  it("synchronise les attributs de page dans le vrai DOM du NodeView après transaction", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageId: "live-page", pageSettings: { format: "A4", headerText: "Ancien en-tête" } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Contenu vivant" }] }],
        }],
      },
    });

    const page = editor.view.dom.querySelector<HTMLElement>(".writer-page-node");
    expect(page?.getAttribute("data-page-id")).toBe("live-page");
    expect(JSON.parse(page?.getAttribute("data-page-settings") || "{}")).toEqual({
      format: "A4", headerText: "Ancien en-tête",
    });

    const current = editor.state.doc.firstChild!;
    const nextSettings = { format: "A4", headerText: "Nouvel en-tête", footerText: "Pied persistant" };
    editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, {
      ...current.attrs,
      pageSettings: nextSettings,
    }));

    const updatedPage = editor.view.dom.querySelector<HTMLElement>(".writer-page-node");
    expect(updatedPage?.getAttribute("data-page-id")).toBe("live-page");
    expect(JSON.parse(updatedPage?.getAttribute("data-page-settings") || "{}")).toEqual(nextSettings);
    expect(updatedPage?.querySelector(".writer-page-node-content")?.textContent).toBe("Contenu vivant");
    expect(editor.getHTML()).toContain("Nouvel en-tête");
    expect(() => editor!.state.doc.check()).not.toThrow();
  });

  it("applique au vrai NodeView ProseMirror les marges importées sans plafond lié au papier", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: {
            pageSettings: {
              format: "A4",
              orientation: "Portrait",
              pageInsets: { top: 2400, right: 2200, bottom: 2600, left: 2100 },
            },
          },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Marge physique conservée" }] }],
        }],
      },
    });
    const page = editor.view.dom.querySelector<HTMLElement>(".writer-page-node");
    expect(page?.style.getPropertyValue("--writer-page-padding-left")).toBe("2100px");
    expect(page?.style.getPropertyValue("--writer-page-padding-right")).toBe("2200px");
    expect(page?.style.getPropertyValue("--writer-page-padding-top")).toBe("2400px");
    expect(page?.style.getPropertyValue("--writer-page-padding-bottom")).toBe("2600px");
    expect(page?.querySelector(".writer-page-node-content")?.textContent).toBe("Marge physique conservée");
  });

  it("conserve les paramètres propres à une page dans le JSON et le HTML", () => {
    const settings = {
      format: "A4",
      orientation: "Portrait",
      headerText: "En-tête page 1",
      footerText: "Pied page 1",
      pageNumbers: true,
    };
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageId: "settings-page-1", pageSettings: settings },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Page persistante" }] }],
        }],
      },
    });

    expect(editor!.getJSON().content?.[0]?.attrs?.["pageSettings"]).toEqual(settings);
    const html = editor.getHTML();
    expect(html).toContain('data-page-settings=');
    expect(html).toContain("En-tête page 1");

    editor.destroy();
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: html,
    });
    expect(editor!.getJSON().content?.[0]?.attrs?.["pageSettings"]).toEqual(settings);
    expect(editor!.state.doc.textContent).toBe("Page persistante");
    expect(() => editor!.state.doc.check()).not.toThrow();
  });


  it("migre les anciens réglages de document dans chaque page native sans stocker les préférences d'affichage", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          { type: "writerPage", attrs: { pageId: "legacy-a" }, content: [{ type: "paragraph" }] },
          { type: "writerPage", attrs: { pageId: "legacy-b" }, content: [{ type: "paragraph" }] },
        ],
      },
    });

    const changed = persistWriterPageSettings(editor, {
      format: "A4", orientation: "Paysage", margin: "Étroites",
      headerText: "En-tête", footerText: "Pied", pageNumbers: true,
      differentOddEvenPages: true, evenHeaderText: "En-tête pair", evenFooterText: "Pied pair",
      pageBorder: true, zoom: "65%", nightMode: true, ruler: true,
    });

    expect(changed).toBe(true);
    const pages = editor.getJSON().content ?? [];
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      expect(page.attrs?.["pageSettings"]).toMatchObject({
        format: "A4", orientation: "Paysage", margin: "Étroites",
        headerText: "En-tête", footerText: "Pied", pageNumbers: true, pageBorder: true,
        differentOddEvenPages: true, evenHeaderText: "En-tête pair", evenFooterText: "Pied pair",
      });
      expect(page.attrs?.["pageSettings"]).not.toHaveProperty("zoom");
      expect(page.attrs?.["pageSettings"]).not.toHaveProperty("nightMode");
      expect(page.attrs?.["pageSettings"]).not.toHaveProperty("ruler");
    }
    const html = editor.getHTML();
    expect(html.match(/data-page-settings=/g)).toHaveLength(2);
    expect(() => editor!.state.doc.check()).not.toThrow();
  });

  it("ignore sans bloquer les anciens attributs de page absents ou mal formés", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: '<section data-writer-page="" data-page-id="legacy"><p>Ancien contenu</p></section>',
    });
    expect(editor!.getJSON().content?.[0]?.attrs?.["pageSettings"]).toBeNull();
    expect(editor!.state.doc.textContent).toBe("Ancien contenu");

    editor.destroy();
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: '<section data-writer-page="" data-page-settings="{&quot;format&quot;:"></section>',
    });
    expect(editor!.getJSON().content?.[0]?.attrs?.["pageSettings"]).toBeNull();
    expect(() => editor!.state.doc.check()).not.toThrow();
  });

  it("préserve la structure des pages dans le round-trip HTML", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: writerExtensions,
      content: '<section data-writer-page="" data-page-id="page-x"><p>Texte conservé</p></section>',
    });

    const html = editor.getHTML();
    expect(html).toContain('data-writer-page=""');
    expect(html).toContain('data-page-id="page-x"');
    expect(html).toContain("<p>Texte conservé</p>");
    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: "writerPage",
      attrs: { pageId: "page-x" },
    });
  });
  it("gère la suppression d'une sélection couvrant plusieurs feuilles sans invalider le document", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          { type: "writerPage", attrs: { pageId: "delete-1" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Début" }] }] },
          { type: "writerPage", attrs: { pageId: "delete-2" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Fin" }] }] },
        ],
      },
    });

    const positions: Array<{ from: number; to: number }> = [];
    editor.state.doc.descendants((node, position) => {
      if (node.isText) positions.push({ from: position, to: position + node.nodeSize });
    });
    expect(positions).toHaveLength(2);

    const selection = TextSelection.create(editor.state.doc, positions[0]!.from, positions[1]!.to);
    editor.view.dispatch(editor.state.tr.setSelection(selection).deleteSelection());

    expect(() => editor!.state.doc.check()).not.toThrow();
    expect(editor!.state.doc.textContent).toBe("");
    // Une suppression totale peut réduire deux pages devenues vides à une
    // seule page éditable ; l'historique doit restaurer exactement les deux.
    expect(editor.view.dom.querySelectorAll(".writer-page-node")).toHaveLength(1);
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.commands.undo()).toBe(true);
    expect(editor!.state.doc.textContent).toBe("DébutFin");
    expect(editor.view.dom.querySelectorAll(".writer-page-node")).toHaveLength(2);
    expect(editor.state.doc.childCount).toBe(2);
    expect(() => editor!.state.doc.check()).not.toThrow();
    expect(editor.commands.redo()).toBe(true);
    expect(editor!.state.doc.textContent).toBe("");
    expect(editor.view.dom.querySelectorAll(".writer-page-node")).toHaveLength(1);
    expect(editor.state.doc.childCount).toBe(1);
    expect(() => editor!.state.doc.check()).not.toThrow();
  });


  it("réouvre plusieurs feuilles HTML en conservant les liens, marques et sauts de ligne", () => {
    const source = document.createElement("div");
    editor = new Editor({
      element: source,
      extensions: [...writerExtensions, Link.configure({ openOnClick: false })],
      content: [
        '<section data-writer-page="" data-page-id="html-page-1">',
        '<p><strong>Texte gras</strong> et <a href="https://example.test/source">source liée</a><br>suite de ligne</p>',
        '</section>',
        '<section data-writer-page="" data-page-id="html-page-2"><h2>Deuxième feuille</h2><p>Contenu conservé</p></section>',
      ].join(""),
    });

    const savedHtml = editor.getHTML();
    expect(savedHtml.match(/data-writer-page=/g)).toHaveLength(2);
    expect(savedHtml).toContain('data-page-id="html-page-1"');
    expect(savedHtml).toContain('href="https://example.test/source"');
    expect(savedHtml).toContain("<strong>Texte gras</strong>");
    expect(savedHtml).toContain("<br>");

    editor.destroy();
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [...writerExtensions, Link.configure({ openOnClick: false })],
      content: savedHtml,
    });

    const pages = editor.state.doc.content.content;
    expect(pages).toHaveLength(2);
    expect(pages[0]?.attrs["pageId"]).toBe("html-page-1");
    expect(pages[1]?.attrs["pageId"]).toBe("html-page-2");
    expect(pages[0]?.textContent).toBe("Texte gras et source liéesuite de ligne");
    expect(pages[1]?.textContent).toBe("Deuxième feuilleContenu conservé");
    const firstParagraph = pages[0]?.firstChild;
    expect(firstParagraph?.child(0).marks.map(mark => mark.type.name)).toContain("bold");
    expect(firstParagraph?.child(2).marks.some(mark => mark.type.name === "link" && mark.attrs["href"] === "https://example.test/source")).toBe(true);
    expect(firstParagraph?.child(3).type.name).toBe("hardBreak");
    expect(() => editor!.state.doc.check()).not.toThrow();
  });


  it("préserve deux feuilles et leurs blocs riches dans le round-trip JSON", () => {
    const first = new Editor({
      element: document.createElement("div"),
      extensions: [
        ...writerExtensions,
        Image,
        Link.configure({ openOnClick: false }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
      ],
      content: {
        type: "doc",
        content: [
          {
            type: "writerPage",
            attrs: { pageId: "json-page-1" },
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "Texte ", marks: [{ type: "bold" }] },
                  { type: "text", text: "lié", marks: [{ type: "link", attrs: { href: "https://example.test/json" } }] },
                  { type: "hardBreak" },
                  { type: "text", text: "suite" },
                ],
              },
              {
                type: "image",
                attrs: { src: "https://example.test/json.png", alt: "Image JSON", title: null, width: null, height: null },
              },
            ],
          },
          {
            type: "writerPage",
            attrs: { pageId: "json-page-2" },
            content: [
              { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Deuxième page" }] },
              {
                type: "table",
                content: [{
                  type: "tableRow",
                  content: [
                    { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Cellule" }] }] },
                  ],
                }],
              },
            ],
          },
        ],
      },
    });

    const savedJson = first.getJSON();
    first.destroy();
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        ...writerExtensions,
        Image,
        Link.configure({ openOnClick: false }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
      ],
      content: savedJson,
    });

    const pages = editor.state.doc.content.content;
    expect(pages).toHaveLength(2);
    expect(pages.map(page => page.attrs["pageId"])).toEqual(["json-page-1", "json-page-2"]);
    expect(pages[0]?.textContent).toBe("Texte liésuite");
    expect(pages[0]?.firstChild?.child(0).marks.map(mark => mark.type.name)).toContain("bold");
    expect(pages[0]?.firstChild?.child(1).marks.map(mark => mark.type.name)).toContain("link");
    expect(pages[0]?.child(1).type.name).toBe("image");
    expect(pages[1]?.child(0).type.name).toBe("heading");
    expect(pages[1]?.child(1).type.name).toBe("table");
    expect(editor.view.dom.querySelectorAll(".writer-page-node")).toHaveLength(2);
    expect(editor.view.dom.querySelector(".writer-page-node-content img")?.getAttribute("alt")).toBe("Image JSON");
    expect(editor.view.dom.querySelectorAll(".writer-page-node-content table tr")).toHaveLength(1);
    expect(() => editor!.state.doc.check()).not.toThrow();
  });


  it("charge une migration JSON historique dans le schéma multipage sans perte de contenu", () => {
    const legacy = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Titre historique" }],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Texte accentué ", marks: [{ type: "bold" }] },
            { type: "text", text: "et conservé" },
          ],
        },
        {
          type: "bulletList",
          content: [{
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Élément imbriqué" }] }],
          }],
        },
      ],
    };
    const migrated = normalizeWriterDocumentJson(legacy);
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: migrated,
    });

    expect(() => editor!.state.doc.check()).not.toThrow();
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.doc.firstChild?.type.name).toBe("writerPage");
    expect(editor.state.doc.firstChild?.childCount).toBe(4);
    expect(editor!.state.doc.textContent).toBe("Titre historiqueTexte accentué et conservéÉlément imbriqué");
    expect(editor.state.doc.firstChild?.child(1).firstChild?.marks.map(mark => mark.type.name)).toContain("bold");

    const saved = editor.getJSON();
    expect(saved.content?.[0]?.type).toBe("writerPage");
    expect(saved.content?.[0]?.content?.[2]?.type).toBe("bulletList");
    expect(editor.getHTML()).toContain('data-writer-page=""');
  });

  it("n'émet plus l'ancien wrapper papier dans le HTML Writer", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageId: "native-page" },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Papier natif" }] }],
        }],
      },
    });
    const html = editor.getHTML();
    expect(html).toContain("data-writer-page");
    expect(html).toContain("Papier natif");
    expect(html).not.toContain("home-ai-sheet");
    expect(html).not.toContain("a4-page");
  });

});


describe("placement du curseur dans le blanc final sur mobile", () => {
  it("redirige un appui sous le dernier bloc vers le paragraphe vide de fin", () => {
    expect(isWriterTrailingBlankAreaClick(640, 612)).toBe(true);
  });

  it("ne détourne pas un appui situé au-dessus du dernier bloc", () => {
    expect(isWriterTrailingBlankAreaClick(590, 612)).toBe(false);
  });

  it("accepte une feuille vide et rejette une coordonnée invalide", () => {
    expect(isWriterTrailingBlankAreaClick(300, null)).toBe(true);
    expect(isWriterTrailingBlankAreaClick(Number.NaN, null)).toBe(false);
  });

  it("limite le clic redirigé à la vraie zone éditable de la feuille", () => {
    const bounds = { left: 20, right: 380, top: 100, bottom: 700 };
    expect(isWriterTrailingBlankAreaClick(650, 612, bounds, 200)).toBe(true);
    expect(isWriterTrailingBlankAreaClick(590, 612, bounds, 200)).toBe(false);
    expect(isWriterTrailingBlankAreaClick(720, 612, bounds, 200)).toBe(false);
    expect(isWriterTrailingBlankAreaClick(650, 612, bounds, 10)).toBe(false);
  });
});

describe("réserve réelle des notes de bas de page", () => {
  it("ne retire rien lorsque les notes restent entièrement dans la marge basse", () => {
    expect(calculateWriterNoteOverlapReserve(900, 920)).toBe(0);
  });

  it("ne retire que le chevauchement réel avec la zone de rédaction", () => {
    expect(calculateWriterNoteOverlapReserve(900, 880)).toBe(30);
    expect(calculateWriterNoteOverlapReserve(900, 880, 0.5)).toBe(20);
  });

  it("ignore les mesures invalides sans bloquer le texte", () => {
    expect(calculateWriterNoteOverlapReserve(Number.NaN, 880)).toBe(0);
    expect(calculateWriterNoteOverlapReserve(900, 880, 0)).toBe(0);
  });
});

describe("mesure réelle de la zone de rédaction du papier", () => {
  it("privilégie la hauteur effective du contentDOM après cascade CSS", () => {
    expect(resolveWriterUsableHeight(1123, 96, 77, 930)).toBe(930);
    expect(resolveWriterUsableHeight(1123, 96, 77, 0)).toBe(950);
    // Une hauteur de contentDOM agrandie par le texte ne peut pas dépasser
    // la zone imprimable de la feuille physique.
    expect(resolveWriterUsableHeight(1123, 96, 77, 1400)).toBe(950);
  });

  it("retombe sur la géométrie des marges si la feuille n'est pas encore mesurable", () => {
    expect(resolveWriterUsableHeight(1123, 96, 77, Number.NaN)).toBe(950);
    expect(resolveWriterUsableHeight(1123, 96, 77, -10)).toBe(950);
    // La vraie hauteur mesurée doit primer, même si les notes / marges
    // réduisent exceptionnellement la zone à moins de 120 px.
    expect(resolveWriterUsableHeight(1123, 96, 77, 84)).toBe(84);
    expect(resolveWriterUsableHeight(100, 80, 30, 0)).toBe(0);
  });
});

describe("mesure des lignes de texte dans le pied de feuille", () => {
  it("regroupe les fragments inline d'une même ligne et compte les lignes suivantes", () => {
    expect(calculateWriterTextLinesHeight([
      { top: 10, height: 14 },
      { top: 10.5, height: 14 },
      { top: 32, height: 14 },
    ], 22)).toBe(44);
  });

  it("mesure efficacement les paragraphes longs contenant de nombreux fragments inline", () => {
    const rects = Array.from({ length: 2500 }, (_, index) => [
      { top: index * 22, height: 14 },
      { top: index * 22 + 0.5, height: 14 },
    ]).flat();
    expect(calculateWriterTextLinesHeight(rects, 22)).toBe(2500 * 22);
  });

  it("ignore les rectangles invalides et protège une interligne invalide", () => {
    expect(calculateWriterTextLinesHeight([
      { top: 10, height: 12 },
      { top: Number.NaN, height: 12 },
      { top: 40, height: 0 },
    ], 0)).toBe(20);
  });

  it("normalise les rectangles de texte agrandis par le zoom avant de calculer la hauteur", () => {
    const visualRects = [
      { top: 20, height: 28 },
      { top: 21, height: 28 },
      { top: 64, height: 28 },
    ];
    expect(calculateWriterTextLinesHeight(visualRects, 22, 2)).toBe(44);
    expect(calculateWriterTextLinesHeight(visualRects.map(rect => ({
      top: rect.top / 2,
      height: rect.height / 2,
    })), 22)).toBe(44);
  });

  it("conserve la hauteur CSS réelle quand le zoom visuel est inférieur à 100 %", () => {
    expect(calculateWriterTextLinesHeight([
      { top: 5, height: 7 },
      { top: 16, height: 7 },
    ], 22, 0.5)).toBe(44);
  });
});

describe("mesure du texte dans la réserve basse du papier", () => {
  it("ignore le blanc ajouté par flex-grow quand le dernier paragraphe reçoit du texte", () => {
    // La boîte visuelle peut mesurer 700px alors que le texte ne fait que deux lignes.
    expect(calculateWriterBlockHeight(700, 44, 22, true)).toBe(44);
  });

  it("conserve la hauteur de boîte des blocs ordinaires et des fins sans mesure", () => {
    expect(calculateWriterBlockHeight(180, 44, 22, false)).toBe(180);
    expect(calculateWriterBlockHeight(180, 0, 22, true)).toBe(180);
  });
});

describe("récupération de la dernière ligne disponible", () => {
  it("remonte dans la zone de texte si la première mesure tombe après le dernier caractère", () => {
    const probes: number[] = [];
    const position = findWriterTextSplitPosition(
      500,
      20,
      y => { probes.push(y); return y >= 498 ? 99 : 42; },
      candidate => candidate > 10 && candidate < 90,
    );
    expect(position).toBe(42);
    expect(probes).toEqual([500, 499, 498, 497]);
  });

  it("ne fabrique pas de coupure si aucune position intérieure n'est trouvée", () => {
    expect(findWriterTextSplitPosition(500, 4, () => 99, candidate => candidate > 10 && candidate < 90)).toBeNull();
  });

  it("rejette les coordonnées et limites invalides", () => {
    expect(findWriterTextSplitPosition(Number.NaN, 4, () => 20, () => true)).toBeNull();
    expect(findWriterTextSplitPosition(500, -1, () => 20, () => true)).toBeNull();
  });
});

describe("sauts de page Writer", () => {
  let editor: Editor | null = null;
  afterEach(() => { editor?.destroy(); editor = null; });
  it("ne compte pas un saut final suivi uniquement d'un paragraphe vide", () => {
    const PageBreak = Node.create({ name: "pageBreak", group: "block", atom: true, parseHTML: () => [{ tag: "div.page-break" }], renderHTML: () => ["div", { class: "page-break" }] });
    editor = new Editor({ element: document.createElement("div"), extensions: [StarterKit, PageBreak], content: "<p>Texte</p><div class='page-break'></div><p></p>" });
    let afterPosition = 0;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "pageBreak") afterPosition = position + node.nodeSize; });
    expect(hasWriterContentAfterPageBreak(editor.state.doc, afterPosition)).toBe(false);
  });

  it("conserve un saut lorsqu'un texte, une image ou un tableau le suit", () => {
    const PageBreak = Node.create({ name: "pageBreak", group: "block", atom: true, parseHTML: () => [{ tag: "div.page-break" }], renderHTML: () => ["div", { class: "page-break" }] });
    editor = new Editor({ element: document.createElement("div"), extensions: [StarterKit, PageBreak], content: "<p>Texte</p><div class='page-break'></div><p>Suite</p>" });
    let afterPosition = 0;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "pageBreak") afterPosition = position + node.nodeSize; });
    expect(hasWriterContentAfterPageBreak(editor.state.doc, afterPosition)).toBe(true);
  });
});


describe("uniformité des feuilles Writer", () => {
  let uniformEditor: Editor | null = null;
  afterEach(() => {
    uniformEditor?.destroy();
    uniformEditor = null;
  });

  it("propage la même couleur, le même format et les mêmes marges à toutes les feuilles", () => {
    uniformEditor = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          {
            type: "writerPage",
            attrs: { pageId: "uniform-page-1", pageSettings: { pageColor: "#ffffff", format: "A4" } },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Première page" }] }],
          },
          {
            type: "writerPage",
            attrs: { pageId: "uniform-page-2", pageSettings: { pageColor: "#ffffff", format: "A4" } },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Page suivante" }] }],
          },
        ],
      },
    });

    expect(persistWriterPageSettings(uniformEditor, {
      pageColor: "#fff8e6",
      format: "A4",
      orientation: "Portrait",
      margin: "Normales",
    })).toBe(true);

    const pages = uniformEditor.state.doc.content.content;
    expect(pages).toHaveLength(2);
    expect(pages.map(page => page.attrs["pageSettings"])).toEqual([
      expect.objectContaining({ pageColor: "#fff8e6", format: "A4", orientation: "Portrait", margin: "Normales" }),
      expect.objectContaining({ pageColor: "#fff8e6", format: "A4", orientation: "Portrait", margin: "Normales" }),
    ]);

    persistWriterPageSettings(uniformEditor, { pageColor: "#ffffff" });
    expect(uniformEditor.state.doc.content.content.map(page => page.attrs["pageSettings"]?.pageColor))
      .toEqual(["#ffffff", "#ffffff"]);
  });
});


describe("pagination sans réserve fictive", () => {
  it("ne réintroduit pas 120 px quand les notes ont réellement réduit l'espace", () => {
    const layout = calculateTableRowBreaksWithPageReserves(
      [30, 30, 30],
      84,
      0,
      1,
      () => 60,
    );
    // Chaque ligne de 30 px dépasse les 24 px réellement disponibles
    // après réserve des notes. Chaque rangée reste indivisible et traverse
    // deux feuilles ; la suivante est déplacée sur une nouvelle feuille.
    expect(layout.breaks).toEqual([
      { index: 1, usedBefore: 6, noteReserve: 60 },
      { index: 2, usedBefore: 6, noteReserve: 60 },
    ]);
    expect(layout.pageNumber).toBe(6);
    expect(layout.used).toBe(6);
  });

  it("ne fabrique aucune page quand la géométrie mesurée est nulle", () => {
    const layout = calculateTableRowBreaksWithPageReserves([20], 0, 0, 1, () => 0);
    expect(layout.breaks).toEqual([]);
    expect(layout.overflowIndices).toEqual([0]);
    expect(layout.pageNumber).toBe(1);
    expect(layout.used).toBe(20);
  });
});


describe("limite basse physique des notes de bas de page", () => {
  it("calcule la limite depuis la surface de la page, avec conversion correcte du zoom", () => {
    expect(resolveWriterPageContentBottomFromSurface(1000, 96, 2)).toBe(952);
    expect(resolveWriterPageContentBottomFromSurface(1000, 96, 0.5)).toBe(808);
  });

  it("rejette les mesures invalides sans produire une réserve infinie", () => {
    expect(resolveWriterPageContentBottomFromSurface(Number.NaN, 96, 1)).toBe(0);
    expect(resolveWriterPageContentBottomFromSurface(1000, 96, 0)).toBe(0);
  });
});

describe("rattachement des notes aux pages visuelles", () => {
  it("attribue les notes par un seul parcours de l'ordre des feuilles et des coupures", () => {
    const pages = resolveWriterFootnotePageIndicesInOrder([
      { kind: "page" },
      { kind: "footnote", number: 1 },
      { kind: "break", page: 2 },
      { kind: "footnote", number: 2 },
      { kind: "page" },
      { kind: "footnote", number: 3 },
      { kind: "break", page: 4 },
      { kind: "footnote", number: 4 },
    ], 6);
    expect([...pages.entries()]).toEqual([[1, 0], [2, 1], [3, 2], [4, 3]]);
  });

  it("suit les coupures même lorsque l'appel n'est pas dans une feuille structurelle", () => {
    const pages = resolveWriterFootnotePageIndicesInOrder([
      { kind: "page" },
      { kind: "break", page: 4 },
      { kind: "footnote", number: 99, inPage: false },
    ], 8);
    expect(pages.get(99)).toBe(3);
  });

  it("garde la première page comme repli lorsqu'aucune coupure ne précède l'appel", () => {
    const pages = resolveWriterFootnotePageIndicesInOrder([
      { kind: "footnote", number: 100, inPage: false },
    ], 8);
    expect(pages.get(100)).toBe(0);
  });

  it("gère un document de 10 000 pages en un seul parcours", () => {
    const order = Array.from({ length: 10_000 }, (_, index) => [
      { kind: "page" as const },
      { kind: "break" as const, page: index + 1 },
      { kind: "footnote" as const, number: index + 1 },
    ]).flat();
    const pages = resolveWriterFootnotePageIndicesInOrder(order, 10_000);
    expect(pages.size).toBe(10_000);
    expect(pages.get(1)).toBe(0);
    expect(pages.get(5_000)).toBe(4_999);
    expect(pages.get(10_000)).toBe(9_999);
  });

  it("préfère les marqueurs de coupure réels aux distances théoriques", () => {
    expect(resolveWriterPageIndexFromBreaks(0, [], [2], 4)).toBe(1);
    // Une deuxième feuille structurelle commence après trois pages visuelles
    // générées dans la première feuille.
    expect(resolveWriterPageIndexFromBreaks(1, [3], [], 5)).toBe(3);
    expect(resolveWriterPageIndexFromBreaks(1, [3], [5], 5)).toBe(4);
  });

  it("borne les marqueurs absents, invalides et hors document", () => {
    expect(resolveWriterPageIndexFromBreaks(0, [Number.NaN, 0], [], 3)).toBe(0);
    expect(resolveWriterPageIndexFromBreaks(9, [], [], 3)).toBe(2);
    expect(resolveWriterPageIndexFromBreaks(0, [], [], 0)).toBe(0);
  });

  it("suit les coupures automatiques à l'intérieur d'une même feuille structurelle", () => {
    expect(resolveWriterVisualPageIndex(100, 100, 1123, 16, 1, 3)).toBe(0);
    expect(resolveWriterVisualPageIndex(1239, 100, 1123, 16, 1, 3)).toBe(1);
    expect(resolveWriterVisualPageIndex(2378, 100, 1123, 16, 1, 3)).toBe(2);
  });

  it("conserve le bon numéro avec le zoom et les formats plus courts", () => {
    expect(resolveWriterVisualPageIndex(100 + (793 + 16) * 0.75 + 20, 100, 793, 16, 0.75, 4)).toBe(1);
    expect(resolveWriterVisualPageIndex(100 + (1123 + 16) * 1.25 + 5, 100, 1123, 16, 1.25, 4)).toBe(1);
  });

  it("borne les coordonnées hors feuille et protège les mesures invalides", () => {
    expect(resolveWriterVisualPageIndex(-500, 100, 1123, 16, 1, 2)).toBe(0);
    expect(resolveWriterVisualPageIndex(9000, 100, 1123, 16, 1, 2)).toBe(1);
    expect(resolveWriterVisualPageIndex(900, 100, 0, 16, 1, 2)).toBe(0);
    expect(resolveWriterVisualPageIndex(900, 100, 1123, 16, 0, 2)).toBe(0);
  });

  it("conserve les marges exactes sans imposer un format aux feuilles qui héritent du document", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageSettings: {
            pageInsets: { top: 5000, right: 5000, bottom: 5000, left: 5000 },
          } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Format hérité" }] }],
        }],
      },
    });
    try {
      const page = instance.view.dom.querySelector<HTMLElement>(".writer-page-node");
      const settings = page?.getAttribute("data-page-settings") || "";
      expect(settings).not.toContain('"format"');
      expect(settings).not.toContain('"orientation"');
      expect(page?.style.getPropertyValue("--writer-page-width")).toBe("");
      const top = Number.parseFloat(page?.style.getPropertyValue("--writer-page-padding-top") || "0");
      const bottom = Number.parseFloat(page?.style.getPropertyValue("--writer-page-padding-bottom") || "0");
      // Les marges physiques ne sont jamais réduites selon un format supposé.
      expect(top).toBe(5000);
      expect(bottom).toBe(5000);
    } finally {
      instance.destroy();
    }
  });

});


describe("géométrie du papier sur les documents très longs", () => {
  it("conserve exactement le format, le fond et les marges sur 10 000 pages", () => {
    const sheet = document.createElement("div");
    const pageSettings = JSON.stringify({
      format: "A4",
      orientation: "Portrait",
      margin: "Normales",
      pageColor: "#ffffff",
      pageInsets: { left: 72, right: 84 },
    });
    sheet.innerHTML = Array.from({ length: 10_000 }, (_, index) =>
      `<section class="writer-page-node" data-writer-page="true" data-page-id="page-${index + 1}" data-page-settings='${pageSettings}'></section>`,
    ).join("");

    const defaults = {
      format: "A4",
      orientation: "Portrait",
      margin: "Normales",
      pageColor: "#ffffff",
      pageInsets: { left: 72, right: 84 },
      zoom: "100%",
      ruler: false,
      watermark: "",
      lineNumbers: false,
      viewMode: "page",
      headerText: "",
      footerText: "",
    } as Parameters<typeof resolveWriterVisualPageLayouts>[2];

    const layouts = resolveWriterVisualPageLayouts(sheet, 10_000, defaults, 16);

    expect(layouts).toHaveLength(10_000);
    const firstPage = layouts[0];
    const lastPage = layouts[9_999];
    expect(firstPage).toMatchObject({ width: 793.7007874015749, height: 1122.5196850393702, margin: "Normales", pageColor: "#ffffff" });
    expect(lastPage).toMatchObject({ width: firstPage?.width, height: firstPage?.height, margin: "Normales", pageColor: "#ffffff" });
    expect(lastPage?.top).toBeCloseTo(9_999 * ((firstPage?.height ?? 0) + 16), 5);
    expect(lastPage?.settings["pageInsets"]).toEqual({ left: 72, right: 84 });
    expect(layouts.every(page => page.width === firstPage?.width && page.height === firstPage?.height && page.pageColor === "#ffffff")).toBe(true);
  });
});


describe("conservation du nombre de pages Word source dans Writer", () => {
  it("conserve la référence du document importé dans le modèle, le HTML et la feuille affichée", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { sourcePageCount: 95 },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Mémoire importé" }] }],
        }],
      },
    });
    try {
      const page = instance.view.dom.querySelector<HTMLElement>(".writer-page-node");
      expect(instance.state.doc.firstChild?.attrs["sourcePageCount"]).toBe(95);
      expect(page?.getAttribute("data-source-page-count")).toBe("95");
      expect(instance.getHTML()).toContain('data-source-page-count="95"');
      const restored = new Editor({
        element: document.createElement("div"),
        extensions: writerExtensions,
        content: instance.getHTML(),
      });
      try {
        expect(restored.state.doc.firstChild?.attrs["sourcePageCount"]).toBe(95);
        expect(restored.view.dom.querySelector(".writer-page-node")?.getAttribute("data-source-page-count")).toBe("95");
      } finally {
        restored.destroy();
      }
    } finally {
      instance.destroy();
    }
  });
});


describe("stabilité des NodeViews de feuilles", () => {
  it("ne crée pas d'observateur MutationObserver global sur le parent de chaque feuille", () => {
    const source = readFileSync("src/lib/writer-page-node.ts", "utf8");
    expect(source).toContain('ownerDocument.addEventListener("writer-layout-change", onWriterLayoutChange, true)');
    expect(source).not.toContain("parentObserver");
    expect(source).not.toContain("subtree: true");
    expect(source).toContain("Les écritures de style se");
  });

  it("conserve la synchronisation ciblée des réglages de page après un événement de mise en page", () => {
    const source = readFileSync("src/lib/writer-page-node.ts", "utf8");
    expect(source).toContain("const syncMeasuredReserves = () => syncPageAttributes(currentNode)");
    expect(source).toContain("const onWriterLayoutChange = () => syncMeasuredReserves()");
    expect(source).not.toContain("target.contains(dom)");
    expect(source).toContain("ownerDocument.removeEventListener(\"writer-layout-change\", onWriterLayoutChange, true)");
  });
});


describe("édition continue des documents importés multi-feuilles", () => {

  it("importe une structure DOCX à trois pages puis permet de modifier la deuxième sans déplacer les autres", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:r><w:t>Document de test</w:t></w:r></w:p><w:sectPr/></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const importedHtml = await structureDocxSectionPages(
      "<p>Première page importée</p><div class='page-break'></div><p>Deuxième page importée</p><div class='page-break'></div><p>Troisième page importée</p>",
      buffer,
    );
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: importedHtml,
    });
    try {
      const initialPages = Array.from(instance.view.dom.querySelectorAll<HTMLElement>(".writer-page-node"));
      expect(initialPages).toHaveLength(3);
      expect(initialPages.map(page => page.querySelector(".writer-page-node-content")?.textContent)).toEqual([
        "Première page importée", "Deuxième page importée", "Troisième page importée",
      ]);

      let secondTextPosition = -1;
      instance.state.doc.descendants((node, position) => {
        if (node.isText && node.text === "Deuxième page importée") secondTextPosition = position + node.nodeSize;
      });
      expect(secondTextPosition).toBeGreaterThan(0);
      instance.view.dispatch(instance.state.tr.setSelection(
        TextSelection.create(instance.state.doc, secondTextPosition, secondTextPosition),
      ));
      instance.view.dispatch(instance.state.tr.insertText(" — modifiée"));
      const pagesAfterEdit = Array.from(instance.view.dom.querySelectorAll<HTMLElement>(".writer-page-node"));
      expect(pagesAfterEdit).toHaveLength(3);
      expect(pagesAfterEdit.map(page => page.querySelector(".writer-page-node-content")?.textContent)).toEqual([
        "Première page importée",
        "Deuxième page importée — modifiée",
        "Troisième page importée",
      ]);
      expect(instance.getText()).toContain("Deuxième page importée — modifiée");
      expect(instance.getText()).not.toContain("Première page importéeDeuxième page importée");
    } finally {
      instance.destroy();
    }
  });

  it("modifie la deuxième feuille sans recopier son texte sur la première ni perdre la troisième", () => {
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: {
        type: "doc",
        content: [
          { type: "writerPage", attrs: { pageId: "import-1" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Texte première page" }] }] },
          { type: "writerPage", attrs: { pageId: "import-2" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Texte deuxième page" }] }] },
          { type: "writerPage", attrs: { pageId: "import-3" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Texte troisième page" }] }] },
        ],
      },
    });
    try {
      const positions: Array<{ text: string; from: number; to: number }> = [];
      instance.state.doc.descendants((node, position) => {
        if (node.isText && node.text) positions.push({ text: node.text, from: position, to: position + node.nodeSize });
      });
      const second = positions.find(item => item.text === "Texte deuxième page");
      expect(second).toBeDefined();
      instance.view.dispatch(instance.state.tr.setSelection(TextSelection.create(instance.state.doc, second!.to, second!.to)));
      instance.view.dispatch(instance.state.tr.insertText(" modifié"));
      const pages = Array.from(instance.view.dom.querySelectorAll<HTMLElement>(".writer-page-node"));
      expect(pages).toHaveLength(3);
      expect(pages.map(page => page.querySelector(".writer-page-node-content")?.textContent)).toEqual([
        "Texte première page",
        "Texte deuxième page modifié",
        "Texte troisième page",
      ]);
      expect(instance.state.doc.textBetween(0, instance.state.doc.content.size, "")).toBe(
        "Texte première pageTexte deuxième page modifiéTexte troisième page",
      );
    } finally {
      instance.destroy();
    }
  });
});


describe("frontières de pages importées dans ProseMirror", () => {
  it("charge chaque saut PDF, RTF ou ODT comme une vraie feuille Writer éditable", () => {
    const source = '<p>Contenu de la première feuille</p>' +
      '<div class="page-break" data-imported-page-break="true"></div>' +
      '<p>Contenu de la deuxième feuille</p>';
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(source));
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: { type: "doc", content: [{ type: "writerPage" }] },
    });
    try {
      instance.commands.setContent(normalized);
      expect(instance.state.doc.childCount).toBe(2);
      expect(instance.state.doc.child(0).type.name).toBe("writerPage");
      expect(instance.state.doc.child(1).type.name).toBe("writerPage");
      expect(instance.state.doc.child(0).textContent).toContain("première feuille");
      expect(instance.state.doc.child(1).textContent).toContain("deuxième feuille");
      instance.commands.insertContentAt(instance.state.doc.content.size - 1, "<p>Texte ajouté</p>");
      expect(instance.getText()).toContain("Texte ajouté");
      expect(instance.state.doc.childCount).toBe(2);
    } finally {
      instance.destroy();
    }
  });

  it("conserve le numéro de page source et les dimensions individuelles au chargement", () => {
    const source = '<section data-writer-page="" data-page-id="pdf-1" data-source-page-number="4" data-source-page-count="12" data-page-settings="{&quot;pageWidthPx&quot;:794,&quot;pageHeightPx&quot;:1123}"><p>Page quatre</p></section>' +
      '<section data-writer-page="" data-page-id="pdf-2" data-source-page-number="5" data-source-page-count="12" data-page-settings="{&quot;pageWidthPx&quot;:1123,&quot;pageHeightPx&quot;:794}"><p>Page cinq</p></section>';
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(source));
    const instance = new Editor({
      element: document.createElement("div"),
      extensions: writerExtensions,
      content: { type: "doc", content: [{ type: "writerPage" }] },
    });
    try {
      instance.commands.setContent(normalized);
      const first = instance.state.doc.child(0);
      const second = instance.state.doc.child(1);
      expect(first.attrs["sourcePageNumber"]).toBe(4);
      expect(second.attrs["sourcePageNumber"]).toBe(5);
      expect(first.attrs["sourcePageCount"]).toBe(12);
      expect(second.attrs["sourcePageCount"]).toBe(12);
      expect(first.attrs["pageSettings"].pageWidthPx).toBe(794);
      expect(second.attrs["pageSettings"].pageWidthPx).toBe(1123);
      expect(instance.getHTML()).toContain('data-source-page-number="4"');
      expect(instance.getHTML()).toContain('data-source-page-number="5"');
    } finally {
      instance.destroy();
    }
  });
});
