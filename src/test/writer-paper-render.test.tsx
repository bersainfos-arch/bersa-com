import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, waitFor } from "@testing-library/react";
import type { PageSettings } from "@/components/EditorRibbon";
import { WriterPaper, resolveWriterPageHorizontalInsets, resolveWriterPageInsets, resolveWriterSectionPageOrdinals, resolveWriterVisualPageDimensions, resolveWriterVisualPageLayouts, resolveWriterVisualPageTops } from "@/components/WriterPaper";
import { WriterPaperControls } from "@/components/WriterPaperControls";
import { isWriterVerticalScrollContainer, resolveWriterVisiblePage } from "@/lib/writer-visible-page";
import { WRITER_PAGE_SEPARATOR_GAP } from "@/lib/editor-pagination";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const settings = {
  margin: "Normales",
  orientation: "Portrait",
  format: "A4",
  zoom: "100%",
  ruler: false,
  watermark: "",
  lineNumbers: false,
  viewMode: "page",
  headerText: "",
  footerText: "",
  pageNumbers: false,
} satisfies PageSettings;

describe("dimensions physiques importées", () => {
  it("utilise les dimensions DOCX personnalisées au lieu du preset A4 de l'interface", () => {
    expect(resolveWriterVisualPageDimensions({
      format: "A4",
      orientation: "Portrait",
      pageWidthPx: 612,
      pageHeightPx: 1008,
    }, "A4", "Portrait")).toEqual({ width: 612, height: 1008 });
  });

  it("conserve le format et l'orientation standard lorsqu'aucune dimension personnalisée n'existe", () => {
    const size = resolveWriterVisualPageDimensions({
      format: "A5",
      orientation: "Paysage",
    }, "A4", "Portrait");
    expect(size.width).toBeGreaterThan(size.height);
  });

  it("ignore une paire de dimensions personnalisées incomplète ou invalide", () => {
    const size = resolveWriterVisualPageDimensions({
      format: "A5",
      orientation: "Portrait",
      pageWidthPx: 612,
      pageHeightPx: 0,
    }, "A4", "Portrait");
    expect(size.width).toBeLessThan(size.height);
  });
});

describe("identification des vraies pages visuelles", () => {
  it("reconstruit les continuations depuis les coupures même si data-pages est en retard", () => {
    const sheet = document.createElement("div");
    const first = document.createElement("section");
    first.setAttribute("data-writer-page", "");
    first.setAttribute("data-page-id", "couverture");
    first.dataset["pageSettings"] = JSON.stringify({
      format: "A4", orientation: "Portrait", margin: "Normales", pageColor: "#fff7ed",
    });
    const automaticBreak = document.createElement("div");
    automaticBreak.className = "auto-page-gap";
    automaticBreak.dataset["nextPage"] = "4";
    first.append(automaticBreak);

    const second = document.createElement("section");
    second.className = "writer-page-node";
    second.setAttribute("data-writer-page", "");
    second.setAttribute("data-page-id", "annexe");
    second.dataset["pageSettings"] = JSON.stringify({
      format: "A5", orientation: "Paysage", margin: "Étroites", pageColor: "#eff6ff",
    });
    sheet.append(first, second);

    // data-pages vaut encore 1, mais le document et le marqueur attestent 4 pages.
    const pages = resolveWriterVisualPageLayouts(sheet, 1, settings);
    expect(pages).toHaveLength(4);
    expect(pages.map(page => page.pageId)).toEqual([
      "couverture", "couverture", "couverture", "annexe",
    ]);
    expect(pages.map(page => page.structuralPageIndex)).toEqual([0, 0, 0, 1]);
    expect(pages.every(page => page.pageColor === "#ffffff")).toBe(true);
    expect(pages[3]).toMatchObject({
      pageColor: "#ffffff",
      margin: "Étroites",
      structuralPageIndex: 1,
    });
    expect(pages[3]!.height).not.toBe(pages[2]!.height);
  });

  it("n'empêche pas une nouvelle vraie feuille après un marqueur de coupure périmé", () => {
    const sheet = document.createElement("div");
    const first = document.createElement("section");
    first.setAttribute("data-writer-page", "");
    first.append(Object.assign(document.createElement("div"), {
      className: "auto-page-gap",
    }));
    first.firstElementChild!.setAttribute("data-next-page", "2");

    const second = document.createElement("section");
    second.setAttribute("data-writer-page", "");
    second.setAttribute("data-page-id", "page-2");
    const staleBreak = document.createElement("div");
    staleBreak.className = "auto-page-gap";
    staleBreak.dataset["nextPage"] = "2";
    second.append(staleBreak);

    const third = document.createElement("section");
    third.setAttribute("data-writer-page", "");
    third.setAttribute("data-page-id", "page-3");
    sheet.append(first, second, third);

    const pages = resolveWriterVisualPageLayouts(sheet, 3, settings);
    expect(pages).toHaveLength(3);
    expect(pages.map(page => page.pageId)).toEqual([null, "page-2", "page-3"]);
    expect(pages.map(page => page.structuralPageIndex)).toEqual([0, 1, 2]);
  });

  it("ignore une coupure orpheline avant la première feuille et conserve le contenu en page 1", () => {
    const sheet = document.createElement("div");
    const leadingBreak = document.createElement("div");
    leadingBreak.className = "auto-page-gap";
    leadingBreak.dataset["nextPage"] = "2";
    const first = document.createElement("section");
    first.className = "writer-page-node";
    first.setAttribute("data-writer-page", "");
    first.setAttribute("data-page-id", "premiere-page");
    first.dataset["pageSettings"] = JSON.stringify({ format: "A4", orientation: "Portrait" });
    sheet.append(leadingBreak, first);

    const pages = resolveWriterVisualPageLayouts(sheet, 1, settings);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ pageId: "premiere-page", structuralPageIndex: 0 });
  });

  it("ignore les numéros de coupure mal formés au lieu de créer de fausses pages", () => {
    const sheet = document.createElement("div");
    const page = document.createElement("section");
    page.setAttribute("data-writer-page", "");
    const invalidBreak = document.createElement("div");
    invalidBreak.className = "auto-page-gap";
    invalidBreak.dataset["nextPage"] = "4.5";
    page.append(invalidBreak);
    sheet.append(page);
    expect(resolveWriterVisualPageLayouts(sheet, 1, settings)).toHaveLength(1);
  });
});

describe("compteur de page visible au défilement", () => {
  it("ignore les ancêtres qui débordent sans être de vrais conteneurs de défilement", () => {
    expect(isWriterVerticalScrollContainer("visible")).toBe(false);
    expect(isWriterVerticalScrollContainer("hidden")).toBe(false);
    expect(isWriterVerticalScrollContainer("auto")).toBe(true);
    expect(isWriterVerticalScrollContainer("scroll")).toBe(true);
  });

  it("sélectionne la feuille qui traverse la ligne de lecture et ignore les marqueurs invalides", () => {
    expect(resolveWriterVisiblePage(79, 420, [
      { nextPage: 2, top: 600 },
      { nextPage: 3, top: 390 },
      { nextPage: 4, top: 100 },
      { nextPage: 80, top: 50 },
      { nextPage: 5, top: Number.NaN },
    ])).toBe(4);
  });
});

describe("positionnement des fonds sur les vraies feuilles", () => {
  it("indexe efficacement les ancres structurelles de 10 000 pages", () => {
    const count = 10_000;
    const pages = Array.from({ length: count }, (_, index) => ({
      height: 1000,
      structuralPageIndex: index,
      pageId: `section-${index}`,
    }));
    const structuralPages = Array.from({ length: count }, (_, index) => ({
      structuralPageIndex: index,
      pageId: `section-${index}`,
      top: index * 1200,
      scale: 1,
    }));

    const tops = resolveWriterVisualPageTops(pages, [], structuralPages, 16);

    expect(tops).toHaveLength(count);
    expect(tops[0]).toBe(0);
    expect(tops[1]).toBe(1200);
    expect(tops[count - 1]).toBe((count - 1) * 1200);
  });

  it("résout en temps constant les ancres de 10 000 pages d'une même section", () => {
    const count = 10_000;
    const pages = Array.from({ length: count }, (_, index) => ({
      height: 1000,
      structuralPageIndex: 0,
      pageId: `long-section-page-${index}`,
    }));
    const structuralPages = Array.from({ length: count }, (_, index) => ({
      structuralPageIndex: 0,
      pageId: `long-section-page-${index}`,
      top: index * 1200,
      scale: 1,
    }));

    const tops = resolveWriterVisualPageTops(pages, [], structuralPages, 16);

    expect(tops).toHaveLength(count);
    expect(tops[0]).toBe(0);
    expect(tops[1]).toBe(1200);
    expect(tops[count - 1]).toBe((count - 1) * 1200);
  });

  it("utilise les coupures DOM mesurées et les frontières de section au lieu d'un pas fixe", () => {
    const pages = [
      { height: 1000, structuralPageIndex: 0, pageId: "section-a" },
      { height: 1000, structuralPageIndex: 0, pageId: "section-a" },
      { height: 900, structuralPageIndex: 1, pageId: "section-b" },
      { height: 900, structuralPageIndex: 1, pageId: "section-b" },
    ];
    const tops = resolveWriterVisualPageTops(
      pages,
      [{ nextPage: 2, top: 360, scale: 1.5, separatorEnd: 760 }],
      [{ structuralPageIndex: 0, pageId: "section-a", top: 0, scale: 1.5 }, { structuralPageIndex: 1, pageId: "section-b", top: 3300, scale: 1.5 }],
      16,
    );

    // Page 2 : (360 / 1,5) + 760 = 1 000px, selon la vraie coupure.
    // Page 3 : 3 300 / 1,5 = 2 200px, selon la vraie section DOCX.
    // Seule la page 4, sans ancre mesurée, utilise le secours géométrique.
    expect(tops).toEqual([0, 1000, 2200, 3116]);
  });

  it("rejette une ancre située à l'intérieur de la feuille précédente", () => {
    const pages = [
      { height: 1000, structuralPageIndex: 0, pageId: "section-a" },
      { height: 900, structuralPageIndex: 0, pageId: "section-a" },
      { height: 800, structuralPageIndex: 0, pageId: "section-a" },
    ];
    const tops = resolveWriterVisualPageTops(
      pages,
      [
        { nextPage: 2, top: 360, scale: 1.5, separatorEnd: 760 },
        // Cette mesure tombe dans la page 2 (1000–1900) : elle ne peut
        // pas servir de début à la page 3 et doit déclencher le secours.
        { nextPage: 3, top: 1200, scale: 1, separatorEnd: 0 },
      ],
      [],
      16,
    );
    expect(tops).toEqual([0, 1000, 1916]);
  });

  it("rejette une ancre qui réduit l'interstice bleu sous 16px", () => {
    const pages = [
      { height: 1000, structuralPageIndex: 0, pageId: "section-a" },
      { height: 900, structuralPageIndex: 0, pageId: "section-a" },
      { height: 800, structuralPageIndex: 0, pageId: "section-a" },
    ];
    const tops = resolveWriterVisualPageTops(
      pages,
      [
        { nextPage: 2, top: 1000, scale: 1, separatorEnd: 0 },
        // La page 3 commence à 1910 : seulement 10px après la page 2.
        { nextPage: 3, top: 1910, scale: 1, separatorEnd: 0 },
      ],
      [],
      16,
    );
    expect(tops).toEqual([0, 1000, 1916]);
  });

  it("normalise le zoom et écarte une mesure qui ferait remonter une feuille", () => {
    const pages = [
      { height: 1000, structuralPageIndex: 0, pageId: "section-a" },
      { height: 1000, structuralPageIndex: 0, pageId: "section-a" },
      { height: 1000, structuralPageIndex: 0, pageId: "section-a" },
    ];
    const tops = resolveWriterVisualPageTops(
      pages,
      [
        { nextPage: 2, top: 1500, scale: 1.5, separatorEnd: 500 },
        { nextPage: 3, top: 100, scale: 1, separatorEnd: 20 },
      ],
      [],
      16,
    );
    expect(tops).toEqual([0, 1500, 2516]);
  });
});

describe("géométrie et réglages du papier par feuille", () => {
  it("conserve les réglages de section mais impose un fond de papier commun", () => {
    const sheet = document.createElement("div");
    const first = document.createElement("section");
    first.className = "writer-page-node";
    first.setAttribute("data-writer-page", "");
    first.dataset["pageSettings"] = JSON.stringify({
      format: "A4", orientation: "Portrait", margin: "Larges",
      pageInsets: { top: 60, right: 48, bottom: 72, left: 96 },
      pageColor: "#fff7ed", pageBorder: true, watermark: "CONFIDENTIEL",
      headerText: "En-tête de la première section", footerText: "Pied de la première section",
      pageNumbers: true, pageNumberPosition: "header", pageNumberFormat: "roman",
      pageNumberAlign: "right", headerAlign: "left", footerAlign: "right",
    });
    const second = document.createElement("section");
    second.className = "writer-page-node";
    second.setAttribute("data-writer-page", "");
    second.dataset["pageSettings"] = JSON.stringify({
      format: "A5", orientation: "Paysage", margin: "Étroites",
      pageColor: "#eff6ff", pageBorder: false, watermark: "",
      headerText: "En-tête de la deuxième section", footerText: "Pied de la deuxième section",
      pageNumbers: false,
    });
    sheet.append(first, second);

    const pages = resolveWriterVisualPageLayouts(sheet, 2, settings);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({
      margin: "Larges", pageColor: "#ffffff",
      settings: {
        pageInsets: { top: 60, right: 48, bottom: 72, left: 96 },
        headerText: "En-tête de la première section",
        footerText: "Pied de la première section",
        pageBorder: true, watermark: "CONFIDENTIEL",
        pageNumberPosition: "header", pageNumberFormat: "roman",
        pageNumberAlign: "right", headerAlign: "left", footerAlign: "right",
      },
    });
    expect(pages[1]).toMatchObject({
      pageColor: "#ffffff",
      settings: {
        format: "A5", orientation: "Paysage", margin: "Étroites",
        headerText: "En-tête de la deuxième section",
        footerText: "Pied de la deuxième section",
        pageBorder: false, pageNumbers: false,
      },
    });
    expect(pages[0]!.width).toBe(pages[1]!.width);
    expect(pages[0]!.height).not.toBe(pages[1]!.height);
  });

  it("applique aussi une couleur globale personnalisée à toutes les feuilles sans exception", () => {
    const sheet = document.createElement("div");
    const first = document.createElement("section");
    first.className = "writer-page-node";
    first.dataset["pageSettings"] = JSON.stringify({ pageColor: "#fff7ed" });
    const second = document.createElement("section");
    second.className = "writer-page-node";
    second.dataset["pageSettings"] = JSON.stringify({ pageColor: "#eff6ff" });
    sheet.append(first, second);

    const pages = resolveWriterVisualPageLayouts(sheet, 2, {
      ...settings,
      pageColor: "#f8fafc",
    } as PageSettings);
    expect(pages.map(page => page.pageColor)).toEqual(["#f8fafc", "#f8fafc"]);
  });

  it("fait hériter les réglages de la feuille précédente aux continuations automatiques", () => {
    const sheet = document.createElement("div");
    const first = document.createElement("section");
    first.className = "writer-page-node";
    first.dataset["pageSettings"] = JSON.stringify({
      format: "A4", orientation: "Portrait", margin: "Larges",
      pageColor: "#fff7ed", headerText: "Section 1",
    });
    const continuation = document.createElement("div");
    continuation.className = "auto-page-gap";
    continuation.dataset["nextPage"] = "3";
    const second = document.createElement("section");
    second.className = "writer-page-node";
    second.dataset["pageSettings"] = JSON.stringify({
      format: "A5", orientation: "Paysage", margin: "Étroites",
      pageColor: "#eff6ff", headerText: "Section 2",
    });
    sheet.append(first, continuation, second);

    const pages = resolveWriterVisualPageLayouts(sheet, 3, settings);
    expect(pages).toHaveLength(3);
    expect(pages[0]?.settings["headerText"]).toBe("Section 1");
    expect(pages[1]).toMatchObject({
      pageColor: "#ffffff",
      margin: "Larges",
      structuralPageIndex: 0,
      settings: { headerText: "Section 1" },
    });
    expect(pages[2]).toMatchObject({
      pageColor: "#ffffff",
      margin: "Étroites",
      structuralPageIndex: 1,
      settings: { headerText: "Section 2" },
    });
  });


  it("conserve strictement la géométrie et les quatre marges sur chaque continuation automatique", () => {
    const sheet = document.createElement("div");
    const first = document.createElement("section");
    first.className = "writer-page-node";
    first.setAttribute("data-writer-page", "");
    first.dataset["pageSettings"] = JSON.stringify({
      format: "A4",
      orientation: "Portrait",
      margin: "Normales",
      pageInsets: { top: 84, right: 66, bottom: 102, left: 78 },
      pageColor: "#ffffff",
    });
    const automaticBreak = document.createElement("div");
    automaticBreak.className = "auto-page-gap";
    automaticBreak.dataset["nextPage"] = "8";
    first.append(automaticBreak);
    sheet.append(first);

    // Une seule feuille structurelle produit huit pages visuelles :
    // les continuations ne doivent pas recalculer ni dériver leur géométrie.
    const pages = resolveWriterVisualPageLayouts(sheet, 1, settings);
    expect(pages).toHaveLength(8);
    const firstPage = pages[0]!;
    for (const page of pages) {
      expect(page.width).toBe(firstPage.width);
      expect(page.height).toBe(firstPage.height);
      expect(page.pageColor).toBe("#ffffff");
      expect(page.margin).toBe("Normales");
      expect(page.settings["pageInsets"]).toEqual({
        top: 84, right: 66, bottom: 102, left: 78,
      });
      expect(page.settings["format"]).toBe("A4");
      expect(page.settings["orientation"]).toBe("Portrait");
      expect(page.structuralPageIndex).toBe(0);
    }
    expect(pages[7]!.top).toBeCloseTo(7 * (firstPage.height + WRITER_PAGE_SEPARATOR_GAP), 8);
    expect(pages[7]!.printTop).toBeCloseTo(7 * firstPage.height, 8);
  });
});


describe("sécurisation des attributs physiques du papier", () => {
  it("normalise les attributs de chaque section avant de calculer sa géométrie", () => {
    const sheet = document.createElement("div");
    const validPage = document.createElement("section");
    validPage.setAttribute("data-writer-page", "");
    validPage.dataset["pageSettings"] = JSON.stringify({
      format: "A5",
      orientation: "Paysage",
      margin: "Étroites",
      pageInsets: { top: 48, right: 42, bottom: 50, left: 44 },
      pageColor: "#f8fafc",
      importedSectionMarker: "section-valide",
    });

    const malformedPage = document.createElement("section");
    malformedPage.setAttribute("data-writer-page", "");
    malformedPage.dataset["pageSettings"] = JSON.stringify({
      format: "FORMAT-INCONNU",
      orientation: "diagonal",
      margin: "MARGE-INCONNUE",
      pageInsets: { top: "invalide", right: 42, bottom: 50, left: 44 },
      pageColor: "javascript:alert(1)",
      importedSectionMarker: "metadata-conservee",
    });
    sheet.append(validPage, malformedPage);

    const pages = resolveWriterVisualPageLayouts(sheet, 2, settings);
    expect(pages).toHaveLength(2);
    expect(pages[0]!.width).toBeGreaterThan(pages[0]!.height);
    expect(pages[1]!.width).toBeLessThan(pages[1]!.height);
    expect(pages[1]).toMatchObject({
      margin: "Normales",
      pageColor: "#ffffff",
      settings: {
        format: "A4",
        orientation: "Portrait",
        importedSectionMarker: "metadata-conservee",
      },
    });
    expect(pages[1]!.settings).not.toHaveProperty("pageInsets");
  });
});

describe("fidélité des espacements Word importés", () => {
  it("n'ajoute pas les espacements natifs Writer quand Word ne les définit pas", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    expect(styles).toContain('[data-word-style]:not([style*="margin-top"])');
    expect(styles).toContain('[data-word-style]:not([style*="margin-bottom"])');
    expect(styles).toContain("margin-top: 0 !important");
    expect(styles).toContain("margin-bottom: 0 !important");
  });
});

describe("mode Lecture mobile de BERSA Writer", () => {
  it("recompose la lecture mobile à l’écran et masque les repères sans modifier le document sauvegardé", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const from = styles.indexOf("/* Modes de consultation du Writer");
    const to = styles.indexOf("/* Papier multipage BERSA Writer", from);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeGreaterThan(from);
    const mode = styles.slice(from, to);
    expect(mode).toContain(".writer-paper-host");
    expect(mode).toContain("width: 100% !important");
    expect(mode).toContain(".bersa-writer-ruler");
    expect(mode).toContain(".writer-margin-layer");
    expect(mode).toContain("display: none !important");
    expect(mode).toContain("view-lecture");
  });
});

describe("commandes de tableau ancrées aux quatre coins", () => {
  it("monte réellement les quatre boutons accessibles autour du tableau sélectionné", async () => {
    const editorRoot = document.createElement("div");
    const tableWrapper = document.createElement("div");
    tableWrapper.className = "tableWrapper";
    const table = document.createElement("table");
    table.innerHTML = "<tbody><tr><td>Cellule A</td><td>Cellule B</td></tr><tr><td>Cellule C</td><td>Cellule D</td></tr></tbody>";
    tableWrapper.append(table);
    editorRoot.append(tableWrapper);
    document.body.append(editorRoot);
    const cell = table.querySelector("td")!;
    // Simule des coordonnées viewport réelles : l'ancien test ne vérifiait
    // que la présence des boutons, pas leur ancrage géométrique au tableau.
    vi.spyOn(table, "getBoundingClientRect").mockReturnValue({
      x: 80, y: 120, top: 120, left: 80, right: 400, bottom: 280,
      width: 320, height: 160, toJSON: () => ({}),
    } as DOMRect);
    Array.from(table.rows).forEach((row, index) => {
      vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
        x: 80, y: 120 + index * 80, top: 120 + index * 80,
        left: 80, right: 400, bottom: 200 + index * 80,
        width: 320, height: 80, toJSON: () => ({}),
      } as DOMRect);
    });
    const chain = {
      focus: vi.fn().mockReturnThis(),
      setTextSelection: vi.fn().mockReturnThis(),
      addRowBefore: vi.fn().mockReturnThis(),
      addColumnAfter: vi.fn().mockReturnThis(),
      deleteRow: vi.fn().mockReturnThis(),
      deleteColumn: vi.fn().mockReturnThis(),
      run: vi.fn(() => true),
    };
    const selection = {
      from: 1,
      $from: {
        depth: 1,
        node: () => ({ type: { name: "table" } }),
        before: () => 0,
      },
    };
    const editor = {
      isDestroyed: false,
      isActive: vi.fn(() => true),
      state: { selection },
      view: {
        dom: editorRoot,
        nodeDOM: () => tableWrapper,
        domAtPos: () => ({ node: cell, offset: 0 }),
        posAtDOM: () => 1,
      },
      on: vi.fn(),
      off: vi.fn(),
      chain: () => chain,
    };

    render(<WriterPaperControls editor={editor as never} />);
    const controls = await waitFor(() =>
      document.querySelector('[aria-label="Commandes aux quatre coins du tableau"]'),
    );
    expect(controls).not.toBeNull();
    // Les coordonnées CSS du calque doivent reprendre exactement le rectangle
    // viewport du tableau, sans conversion depuis un parent transformé.
    expect((controls as HTMLElement).style.top).toBe("120px");
    expect((controls as HTMLElement).style.left).toBe("80px");
    expect((controls as HTMLElement).style.width).toBe("320px");
    expect((controls as HTMLElement).style.height).toBe("160px");
    expect(controls?.querySelector('[aria-label="Ajouter une ligne au début du tableau"]')).not.toBeNull();
    expect(controls?.querySelector('[aria-label="Ajouter une colonne à droite du tableau"]')).not.toBeNull();
    expect(controls?.querySelector('[aria-label="Supprimer la dernière ligne du tableau"]')).not.toBeNull();
    expect(controls?.querySelector('[aria-label="Supprimer la dernière colonne du tableau"]')).not.toBeNull();
    expect(controls?.querySelectorAll(".writer-table-corner")).toHaveLength(4);
    fireEvent.click(controls!.querySelector('[aria-label="Ajouter une ligne au début du tableau"]')!);
    expect(chain.addRowBefore).toHaveBeenCalledOnce();
    fireEvent.click(controls!.querySelector('[aria-label="Ajouter une colonne à droite du tableau"]')!);
    expect(chain.addColumnAfter).toHaveBeenCalledOnce();
    fireEvent.click(controls!.querySelector('[aria-label="Supprimer la dernière ligne du tableau"]')!);
    expect(chain.deleteRow).toHaveBeenCalledOnce();
    fireEvent.click(controls!.querySelector('[aria-label="Supprimer la dernière colonne du tableau"]')!);
    expect(chain.deleteColumn).toHaveBeenCalledOnce();
    editorRoot.remove();
  });
});

describe("régression des anciennes feuilles superposées", () => {
  it("interdit aux anciennes règles globales et mobiles de redessiner ou redimensionner la feuille", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    expect(styles).not.toContain("@page { size: A4; margin: 2cm; }");
    expect(styles).not.toContain("padding: 32px 20px; min-height: 70vh;");
    expect(styles).not.toContain("min-height: 780px;");
    expect(styles).not.toContain("min-height: calc((100vw - 16px) * 297 / 210)");
    expect(styles).not.toContain("background-color: var(--writer-page-color, #ffffff);");
    expect(styles).not.toContain("background-color: var(--writer-page-color, #fff) !important;");
    expect(styles).not.toContain("background: var(--writer-page-color, #fff) !important;");
    expect(styles).not.toContain("border: 1px solid var(--paper-border, #d8dee8) !important;");
    expect(styles).not.toContain("@page {\n    size: A4 portrait;");
    expect(styles).not.toContain("border-color: #d9dee6 !important;");
    expect(styles).not.toContain("margin: 24px -76px;");
    const viewPageStart = styles.indexOf("/* Le conteneur ProseMirror reste transparent");
    const viewPageEnd = styles.indexOf("/* Les marqueurs de pagination", viewPageStart);
    expect(viewPageStart).toBeGreaterThanOrEqual(0);
    expect(viewPageEnd).toBeGreaterThan(viewPageStart);
    const viewPage = styles.slice(viewPageStart, viewPageEnd);
    expect(viewPage).toContain("background: transparent !important;");
    expect(viewPage).toContain("box-shadow: none !important;");
    expect(viewPage).toContain("outline: 0 !important;");
  });
});

describe("verrou de la zone de rédaction et alignement des marges", () => {
  it("lie le corps éditable et les zones d’en-tête/pied aux marges de la feuille", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — verrou de la zone de rédaction");
    expect(start).toBeGreaterThanOrEqual(0);
    const locked = styles.slice(start);
    expect(locked).toContain(".writer-page-node-content");
    expect(locked).toContain("width: 100% !important;");
    expect(locked).toContain("resize: none !important;");
    expect(locked).toContain("transform: none !important;");
    expect(locked).toContain("padding-top: var(--writer-page-padding-top, 96px) !important;");
    expect(locked).toContain("padding-right: var(--writer-page-padding-right, var(--writer-page-padding-x, 96px)) !important;");
    expect(locked).toContain("padding-bottom: var(--writer-page-padding-bottom, 96px) !important;");
    expect(locked).toContain("padding-left: var(--writer-page-padding-left, var(--writer-page-padding-x, 96px)) !important;");
    expect(locked).toContain("left: var(--writer-page-margin-left, var(--writer-page-margin, 96px)) !important;");
    expect(locked).toContain("right: var(--writer-page-margin-right, var(--writer-page-margin, 96px)) !important;");
    expect(locked).toContain("width: auto !important;");
    expect(locked).toContain("max-width: 100% !important;");
    expect(locked).toContain("table-layout: fixed !important;");
    expect(locked).toContain("overflow-wrap: anywhere !important;");
    expect(locked).toContain('[style*="white-space: nowrap"]');
    expect(locked).toContain("white-space: pre-wrap !important;");
  });
});

describe("surfaces physiques des pages BERSA Writer", () => {
  it("remplace les anciennes feuilles pseudo-dessinées par des surfaces DOM mesurées", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf("/* BERSA Writer — surfaces physiques DOM");
    const end = styles.indexOf("/* Les documents importés conservent leur couleur", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const physicalPages = styles.slice(start, end);
    expect(physicalPages).toContain(".writer-page-surfaces");
    expect(physicalPages).toContain(".writer-page-surface");
    expect(physicalPages).toContain("position: absolute !important;");
    expect(physicalPages).toContain("zoom: var(--writer-zoom, 1) !important;");
    expect(physicalPages).toContain(".writer-page-surface .writer-page-border-edge");
    expect(physicalPages).toContain("display: block !important;");
    expect(physicalPages).toContain("pointer-events: none !important;");
    expect(physicalPages).toContain("box-shadow:");
    expect(physicalPages).toContain(".writer-editor-content");
    expect(physicalPages).toContain("z-index: 1 !important;");
    expect(physicalPages).toContain(".writer-page-node-content > .auto-page-gap::before");
    expect(physicalPages).toContain("content: none !important;");
    expect(physicalPages).not.toContain(".writer-page-margin-guides");
    expect(physicalPages).not.toContain("height: var(--writer-page-height, 1123px) !important;");
    expect(physicalPages).toContain(".writer-page-node-content > .writer-explicit-gap::before");
    expect(physicalPages).toContain("content: none !important;");
  });
});

describe("rendu des couches de marge BERSA Writer", () => {
  it("dessine toutes les couches de marge au-delà de 40 pages sans plafond fixe", async () => {
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
      unobserve() {}
    });
    const editor = { view: { dom: null as unknown as HTMLElement } };
    const attachSheet = (sheet: HTMLDivElement | null) => {
      if (!sheet) return;
      sheet.className = "home-ai-sheet";
      sheet.dataset["pages"] = "45";
      editor.view.dom = sheet;
    };
    const { container } = render(
      <div className="writer-paper-desk">
        <WriterPaper editor={editor as never} settings={{ ...settings, headerText: "BERSA" }} setSettings={vi.fn() as never} footnotes={[]}>
          <div ref={attachSheet} className="home-ai-sheet" />
        </WriterPaper>
      </div>,
    );
    await waitFor(() => expect(container.querySelectorAll(".writer-page-margins")).toHaveLength(45));
    await waitFor(() => expect(container.querySelectorAll(".writer-page-surface")).toHaveLength(45));
    const surfaces = Array.from(container.querySelectorAll<HTMLElement>(".writer-page-surface"));
    expect(surfaces[0]?.dataset["writerPageSurface"]).toBe("1");
    expect(surfaces[44]?.dataset["writerPageSurface"]).toBe("45");
    expect(surfaces.every(surface => surface.style.backgroundColor === "rgb(255, 255, 255)")).toBe(true);
    const physicalHeight = Number.parseFloat(surfaces[0]?.style.height || "0");
    expect(Number.parseFloat(surfaces[44]?.style.top || "0")).toBeCloseTo(44 * (physicalHeight + WRITER_PAGE_SEPARATOR_GAP), 5);
    const pages = Array.from(container.querySelectorAll<HTMLElement>(".writer-page-margins"));
    expect(pages[0]?.style.top).toBe("0px");
    expect(pages[0]?.style.getPropertyValue("--writer-page-margin")).toBe("96px");
    expect(new Set(pages.map(page => page.style.height)).size).toBe(1);
    const stride = Number.parseFloat(pages[1]?.style.top || "0") - Number.parseFloat(pages[0]?.style.top || "0");
    pages.forEach((page, index) => expect(Number.parseFloat(page.style.top || "0")).toBeCloseTo(index * stride, 6));
    expect(Number.parseFloat(pages[44]?.style.top || "0")).toBeGreaterThan(40 * 1100);
  });


  it("répartit les notes en un seul passage, même sur un document de 1 000 pages", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
    const sheet = document.createElement("div");
    sheet.dataset["pages"] = "1000";
    const querySpy = vi.spyOn(sheet, "querySelector");
    const editor = { view: { dom: sheet } };
    const footnotes = [
      { number: 1, displayNumber: "1", note: "Première note", pos: 1, separatorStyle: "solid" as const },
      { number: 2, displayNumber: "2", note: "Deuxième note", pos: 2, separatorStyle: "solid" as const },
    ];
    const { container } = render(
      <div className="writer-paper-desk">
        <WriterPaper editor={editor as never} settings={settings} setSettings={vi.fn() as never} footnotes={footnotes}>
          <div className="home-ai-sheet" />
        </WriterPaper>
      </div>,
    );
    await waitFor(() => expect(container.querySelectorAll(".writer-page-margins")).toHaveLength(1));
    // Deux notes × deux rendus (état initial puis mesure du papier), et non
    // 1 000 pages × deux notes à chaque rendu.
    expect(querySpy.mock.calls.length).toBeLessThan(10);
  });

  it("rend les 225 notes importées et les répartit sur leurs six pages", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
    const sheet = document.createElement("div");
    sheet.dataset["pages"] = "6";
    const footnotes = [];
    for (let pageIndex = 0; pageIndex < 6; pageIndex++) {
      const page = document.createElement("section");
      page.className = "writer-page-node";
      const start = pageIndex * 38 + 1;
      const end = Math.min(225, start + 37);
      for (let number = start; number <= end; number++) {
        const marker = document.createElement("sup");
        marker.className = "footnote-ref";
        marker.dataset["fnNum"] = String(number);
        marker.id = `fnref-${number}`;
        page.append(marker);
        footnotes.push({
          number,
          displayNumber: String(number),
          note: `Contenu complet de la note ${number}`,
          pos: number,
          separatorStyle: "solid" as const,
        });
      }
      sheet.append(page);
    }
    const editor = { view: { dom: sheet }, commands: { blur: vi.fn() }, schema: { nodes: {} } };
    const { container } = render(
      <div className="writer-paper-desk">
        <WriterPaper editor={editor as never} settings={settings} setSettings={vi.fn() as never} footnotes={footnotes}>
          <div className="home-ai-sheet" />
        </WriterPaper>
      </div>,
    );
    await waitFor(() => expect(container.querySelectorAll(".writer-note-row")).toHaveLength(225));
    expect(container.querySelectorAll(".writer-internal-notes")).toHaveLength(6);
    expect(container.textContent).toContain("Contenu complet de la note 225");
    expect(container.querySelectorAll('[aria-label^="Notes de bas de page de la page"]').length).toBe(6);
  });

  it("évite des milliers de champs de marge vides sur un document long sans en-têtes ni pieds", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
    const sheet = document.createElement("div");
    sheet.dataset["pages"] = "10000";
    const editor = { view: { dom: sheet } };
    const { container } = render(
      <div className="writer-paper-desk">
        <WriterPaper editor={editor as never} settings={settings} setSettings={vi.fn() as never} footnotes={[]}>
          <div className="home-ai-sheet" />
        </WriterPaper>
      </div>,
    );
    await waitFor(() => expect(container.querySelectorAll(".writer-page-margins")).toHaveLength(1));
    expect(container.querySelectorAll(".writer-page-surface")).toHaveLength(10000);
    expect(container.querySelectorAll(".writer-page-margin-guides")).toHaveLength(0);
    expect(container.querySelectorAll(".writer-internal-header")).toHaveLength(1);
    expect(container.querySelectorAll(".writer-footer-row textarea")).toHaveLength(1);
  }, 15000);

  it("retire le focus de l'ancien curseur du corps quand l'en-tête est activé", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
    const blur = vi.fn();
    const editor = {
      view: { dom: document.createElement("div") },
      commands: { blur },
    };
    const { container } = render(
      <WriterPaper editor={editor as never} settings={settings} setSettings={vi.fn() as never} footnotes={[]}>
        <div className="writer-test-content">Contenu du document</div>
      </WriterPaper>,
    );
    const header = container.querySelector<HTMLTextAreaElement>(".writer-internal-header");
    expect(header).toBeInTheDocument();
    fireEvent.pointerDown(header!);
    fireEvent.focus(header!);
    expect(blur).toHaveBeenCalled();
  });

  it("n'affiche jamais les séquences d'échappement littérales autour de l'en-tête et du pied de page", () => {
    const { container } = render(
      <WriterPaper
        editor={null}
        settings={settings}
        setSettings={vi.fn() as never}
        footnotes={[]}
      >
        <div className="writer-test-content">Contenu du document</div>
      </WriterPaper>,
    );

    expect(container.querySelector(".writer-internal-header")).toBeInTheDocument();
    expect(container.querySelector(".writer-internal-bottom")).toBeInTheDocument();
    expect(container.textContent).not.toContain("\n");

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const textNodes: string[] = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode.textContent ?? "");
    expect(textNodes).not.toContain("\n");
    expect(container.textContent).toContain("Contenu du document");
  });
});


describe("alignement des zones d'en-tête et de pied selon les marges du papier", () => {
  it.each([
    ["Étroites", 48],
    ["Normales", 96],
    ["Larges", 132.288],
  ] as const)("aligne l'en-tête et le pied avec les marges %s", (margin, inset) => {
    const { container } = render(
      <WriterPaper
        editor={null}
        settings={{ ...settings, margin }}
        setSettings={vi.fn() as never}
        footnotes={[]}
      >
        <div className="writer-test-content">Contenu</div>
      </WriterPaper>,
    );

    const header = container.querySelector<HTMLTextAreaElement>(".writer-internal-header");
    const footer = container.querySelector<HTMLElement>(".writer-internal-bottom");
    expect(Number.parseFloat(header?.style.left || "NaN")).toBeCloseTo(inset, 3);
    expect(Number.parseFloat(header?.style.width || "NaN")).toBeCloseTo(794 - inset * 2, 3);
    expect(Number.parseFloat(footer?.style.left || "NaN")).toBeCloseTo(inset, 3);
    expect(Number.parseFloat(footer?.style.right || "NaN")).toBeCloseTo(inset, 3);
  });
});


describe("saisie tactile des champs de marge", () => {
  it("transmet les modifications de l'en-tête et du pied aux réglages du document", () => {
    const setSettings = vi.fn();
    const { container } = render(
      <WriterPaper
        editor={null}
        settings={settings}
        setSettings={setSettings as never}
        footnotes={[]}
      >
        <div className="writer-test-content">Contenu</div>
      </WriterPaper>,
    );

    fireEvent.change(container.querySelector(".writer-internal-header")!, {
      target: { value: "En-tête modifié" },
    });
    fireEvent.change(container.querySelector(".writer-footer-row textarea")!, {
      target: { value: "Pied modifié" },
    });

    expect(setSettings).toHaveBeenCalledTimes(2);
    expect(typeof setSettings.mock.calls[0]?.[0]).toBe("function");
    expect(typeof setSettings.mock.calls[1]?.[0]).toBe("function");
  });
});


describe("commandes du tableau aux quatre coins", () => {
  it("remplace les commandes L+/L−/C+/C− par quatre actions accessibles aux coins", () => {
    const controls = readFileSync("src/components/WriterPaperControls.tsx", "utf8");
    expect(controls).toContain("writer-table-corner-top-left");
    expect(controls).toContain("writer-table-corner-top-right");
    expect(controls).toContain("writer-table-corner-bottom-left");
    expect(controls).toContain("writer-table-corner-bottom-right");
    expect(controls).toContain('document.body.append(host);');
    expect(controls).toContain("editor.view.dom.addEventListener(\"pointerup\", refresh);");
    expect(controls).toContain('target?.closest<HTMLTableCellElement>("td,th")');
    expect(controls).toContain('dispatchMouse("mousedown", cell, event, edgeX)');
    expect(controls).toContain("const edgeX = rect.right - 1;");
    expect(controls).toContain("startX: event.clientX, edgeX");
    expect(controls).toContain("if (touchColumnResize) return;");
    expect(controls).toContain("touchColumnResize.edgeX + (event.clientX - touchColumnResize.startX)");
    expect(controls).toContain('window.addEventListener("pointermove", onPointerMove, { capture: true, passive: false })');
    expect(controls).toContain('document.body.append(host);');
    expect(controls).toContain("if (!editor || !portalTarget || !anchor) return null;");
    expect(controls).toContain("document.body.append(host);");
    expect(controls).not.toContain("tableHost.append(host);");
    expect(controls).toContain("new ResizeObserver(() => refresh())");
    expect(controls).toContain("geometryObserver?.observe(editor.view.dom)");
    expect(controls).toContain("geometryObserver?.disconnect()");
    expect(controls).toContain("Ajouter une ligne au début du tableau");
    expect(controls).toContain("Ajouter une colonne à droite du tableau");
    expect(controls).toContain("Supprimer la dernière ligne du tableau");
    expect(controls).toContain("Supprimer la dernière colonne du tableau");
    expect(controls).toContain('from "lucide-react"');
    expect(controls).toContain("<Plus aria-hidden=\"true\" />");
    expect(controls).toContain("<Minus aria-hidden=\"true\" />");
    const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");
    expect(ribbon).not.toContain("Ligne + après");
    expect(ribbon).not.toContain("Ligne + avant");
    expect(ribbon).not.toContain("Colonne + après");
    expect(ribbon).not.toContain("Colonne + avant");
    expect(ribbon).not.toContain('"Ligne −"');
    expect(ribbon).not.toContain('"Colonne −"');
    expect(controls).not.toContain(">L+</button>");
    expect(controls).not.toContain(">L−</button>");
    expect(controls).not.toContain(">C+</button>");
    expect(controls).not.toContain(">C−</button>");
    const styles = readFileSync("src/styles.css", "utf8");
    expect(styles).toContain(".writer-table-corner-controls .writer-table-corner-top-left");
    expect(styles).toContain(".writer-table-corner-controls .writer-table-corner-bottom-right");
    expect(styles).toContain("top: 5px !important; left: 5px !important;");
    expect(styles).toContain("right: 5px !important; bottom: 5px !important;");
    expect(styles).toContain("position: fixed !important;");
    expect(styles).toContain(".writer-table-controls-host {");
    expect(styles.match(/\.writer-table-controls-host\s*\{/g)).toHaveLength(1);
    expect(styles).not.toContain("writer-table-context-controls");
    expect(styles).not.toContain("writer-table-row-move");
    expect(styles).not.toContain("writer-table-row-controls");
    expect(styles).not.toContain("writer-table-column-controls");
    expect(styles).not.toContain(".writer-paper-table-controls button");
    expect(styles).toContain(".home-editor .writer-editor-content .column-resize-handle");
    expect(styles).toContain("touch-action: none !important;");
    expect(styles).toContain(".home-editor .writer-editor-content .column-resize-handle::after");
    expect(styles).toContain(".home-editor .writer-editor-content .tableWrapper td::after");
    expect(styles).toContain("right: -12px;");
    expect(styles).toContain("cursor: col-resize;");
    expect(styles).toContain("inset: 0 !important;");
    expect(styles).toContain(".writer-table-corner-controls { display: none !important; }");
    expect(styles).toContain(".writer-tool-panel-table");
  });
});

describe("éléments du document destinés à la feuille imprimée", () => {
  it("rend les en-têtes distincts, les pieds, les numéros et les notes sur chaque page", async () => {
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
      unobserve() {}
    });
    const sheet = document.createElement("div");
    sheet.className = "home-ai-sheet";
    sheet.dataset["pages"] = "2";
    const firstPage = document.createElement("section");
    firstPage.className = "writer-page-node";
    firstPage.dataset["pageSettings"] = JSON.stringify({
      footnotePosition: "beneathText",
      footerDistance: "2cm",
      pageBorder: true,
      pageBorderColor: "#2563eb",
      pageInsets: { top: 96, right: 96, bottom: 96, left: 96 },
    });
    firstPage.innerHTML = '<sup data-fn-num="1"></sup>';
    const secondPage = document.createElement("section");
    secondPage.className = "writer-page-node";
    secondPage.dataset["pageSettings"] = JSON.stringify({ footnotePosition: "pageBottom", footerDistance: "3cm", pageBorder: false });
    secondPage.innerHTML = '<sup data-fn-num="2"></sup>';
    sheet.append(firstPage, secondPage);
    const editor = { view: { dom: sheet }, commands: { blur: vi.fn() } };

    const { container } = render(
      <div className="writer-paper-desk">
        <WriterPaper
          editor={editor as never}
          settings={{
            ...settings,
            pageNumbers: true,
            pageNumberPosition: "footer",
            pageNumberFormat: "arabic",
            pageNumberAlign: "right",
            differentFirstPage: true,
            differentOddEvenPages: true,
            firstHeaderText: "Couverture",
            headerText: "Rapport BERSA",
            evenHeaderText: "Pages paires",
            firstFooterText: "Document de présentation",
            footerText: "BERSA Writer",
            evenFooterText: "Pied pair",
            watermark: "CONFIDENTIEL",
          }}
          setSettings={vi.fn() as never}
          footnotes={[
            { number: 1, displayNumber: "1", note: "Référence de la note", pos: 1, separatorStyle: "solid" },
            { number: 2, displayNumber: "2", note: "Note en bas de page", pos: 2, separatorStyle: "solid" },
          ]}
        >
          <div ref={node => { if (node && !node.contains(sheet)) node.append(sheet); }} />
        </WriterPaper>
      </div>,
    );

    await waitFor(() => expect(container.querySelectorAll(".writer-page-margins")).toHaveLength(2));
    const pageSurfaces = Array.from(container.querySelectorAll<HTMLElement>(".writer-page-surface"));
    expect(pageSurfaces[0]?.style.getPropertyValue("--writer-screen-paper-edge")).toBe("1px solid #2563eb");
    expect(pageSurfaces[1]?.style.getPropertyValue("--writer-screen-paper-edge")).toBe("0px solid transparent");
    const headers = Array.from(container.querySelectorAll<HTMLTextAreaElement>(".writer-internal-header"));
    const footers = Array.from(container.querySelectorAll<HTMLTextAreaElement>(".writer-footer-row textarea"));
    expect(headers.map(field => field.value)).toEqual(["Couverture", "Pages paires"]);
    expect(footers.map(field => field.value)).toEqual(["Document de présentation", "Pied pair"]);
    expect(Array.from(container.querySelectorAll(".writer-page-number")).map(node => node.textContent)).toEqual(["1", "2"]);
    expect(container.querySelector('[aria-label="Notes de bas de page de la page 1"]')).toHaveTextContent("Référence de la note");
    expect(container.querySelector('[contenteditable="true"][data-fn-input="1"]')).toBeInTheDocument();
    expect(container.querySelector(".writer-page-watermark")).toHaveTextContent("CONFIDENTIEL");
    expect(container.querySelector(".writer-internal-notes.separator-solid hr")).toBeInTheDocument();
    const beneathTextNotes = container.querySelector<HTMLElement>('[data-footnote-position="beneathText"]');
    const pageBottomNotes = container.querySelector<HTMLElement>('[data-footnote-position="pageBottom"]');
    expect(beneathTextNotes).toBeInTheDocument();
    expect(beneathTextNotes?.style.position).toBe("absolute");
    expect(pageBottomNotes).toBeInTheDocument();
    expect(pageBottomNotes?.style.position).toBe("");
    const pageBottomLayers = Array.from(container.querySelectorAll<HTMLElement>(".writer-internal-bottom"));
    expect(Number.parseFloat(pageBottomLayers[0]?.style.bottom || "0")).toBeCloseTo(2 * 96 / 2.54, 2);
    expect(Number.parseFloat(pageBottomLayers[1]?.style.bottom || "0")).toBeCloseTo(3 * 96 / 2.54, 2);
    const marginLayer = container.querySelector<HTMLElement>(".writer-margin-layer");
    const marginPages = Array.from(container.querySelectorAll<HTMLElement>(".writer-page-margins"));
    const physicalPageHeight = Number.parseFloat(marginLayer?.style.getPropertyValue("--writer-page-height") || "0");
    expect(physicalPageHeight).toBeGreaterThan(0);
    expect(Number.parseFloat(marginPages[1]?.style.getPropertyValue("--writer-page-print-top") || "0"))
      .toBeCloseTo(physicalPageHeight, 4);
  });

  it("conserve le vrai index des réserves de notes lorsque des pages sans marge sont omises", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
    const sheet = document.createElement("div");
    sheet.className = "home-ai-sheet";
    sheet.dataset["pages"] = "4";
    const firstPage = document.createElement("section");
    firstPage.className = "writer-page-node";
    firstPage.innerHTML = '<div class="auto-page-gap" data-next-page="4"></div>';
    const fourthPage = document.createElement("section");
    fourthPage.className = "writer-page-node";
    fourthPage.innerHTML = '<div class="writer-page-node-content"><sup data-fn-num="1"></sup></div>';
    sheet.append(firstPage, fourthPage);
    const editor = { view: { dom: sheet }, commands: { blur: vi.fn() } };
    const { container } = render(
      <div className="writer-paper-desk">
        <WriterPaper editor={editor as never} settings={{ ...settings, footerText: "" }} setSettings={vi.fn() as never}
          footnotes={[{ number: 1, displayNumber: "1", note: "Note de la quatrième page", pos: 1, separatorStyle: "solid" }]}>
          <div className="writer-test-content">Contenu</div>
        </WriterPaper>
      </div>,
    );
    await waitFor(() => expect(container.querySelectorAll(".writer-page-margins")).toHaveLength(2));
    const marginPages = Array.from(container.querySelectorAll<HTMLElement>(".writer-page-margins"));
    expect(marginPages.map(page => page.dataset["writerPageIndex"])).toEqual(["0", "3"]);
    expect(container.querySelector('[aria-label="Notes de bas de page de la page 4"]')).toHaveTextContent("Note de la quatrième page");
  });

  it("respecte le format romain du numéro de page dans l'en-tête sans le laisser dans le flux du texte", () => {
    const { container } = render(
      <WriterPaper
        editor={null}
        settings={{
          ...settings,
          pageNumbers: true,
          pageNumberPosition: "header",
          pageNumberFormat: "roman",
          pageNumberAlign: "right",
          headerAlign: "left",
          headerText: "Rapport BERSA",
        }}
        setSettings={vi.fn() as never}
        footnotes={[]}
      >
        <div className="writer-test-content">Contenu</div>
      </WriterPaper>,
    );

    const number = container.querySelector<HTMLElement>(".writer-header-page-number");
    const header = container.querySelector<HTMLTextAreaElement>(".writer-internal-header");
    expect(number).toHaveTextContent("i");
    expect(number?.style.position).toBe("absolute");
    expect(number?.style.display).toBe("block");
    expect(number?.style.pointerEvents).toBe("none");
    expect(number?.style.whiteSpace).toBe("nowrap");
    expect(number?.style.textAlign).toBe("right");
    expect(header?.style.paddingRight).toBe("36px");
    expect(container.querySelector(".writer-page-number")).toBeNull();
  });

});

describe("pagination imprimée des tableaux Writer", () => {
  it("transfère la coupure de la ligne technique vers la première ligne de la page suivante", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const printRules = styles.slice(styles.lastIndexOf("/* BERSA Writer — pagination imprimée des tableaux."));
    expect(printRules).toContain("table tr.auto-table-page-gap + tr:not(.auto-table-page-gap)");
    expect(printRules).toContain("break-before: page !important;");
    expect(printRules).toContain(":is(ul, ol) > li.auto-list-page-gap");
    expect(printRules).toContain("li.auto-list-page-gap + li:not(.auto-list-page-gap)");
    expect(printRules).toContain("display: none !important;");
    expect(printRules).toContain(".writer-editor-content .tableWrapper");
    expect(printRules).toContain("overflow: visible !important;");
    expect(printRules).toContain(".writer-margin-layer {");
    expect(printRules).toContain("zoom: 1 !important;");
    expect(printRules).toContain("top: var(--writer-page-print-top, 0px) !important;");
    expect(printRules).toContain(".view-multiple > .writer-paper-host");
    expect(printRules).toContain("visibility: visible !important;");
    expect(printRules).toContain(".view-multiple > .writer-multipage-preview");
    expect(printRules).toContain("display: none !important;");
  });
  
  it("respecte la couleur d’encre calculée pour le fond du papier", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const homeEditor = readFileSync("src/components/HomeEditor.tsx", "utf8");
    const start = styles.indexOf("/* BERSA Writer — l'encre reste indépendante du thème, le fond est peint par la surface physique. */");
    const end = styles.indexOf("/* BERSA Writer — champs de page", start);
    const paperInkRules = styles.slice(start, end);
    expect(homeEditor).toContain('"--writer-ink" as string]: pageInk');
    expect(paperInkRules).toContain("color: var(--writer-ink, #111827) !important;");
    expect(paperInkRules).toContain("--paper-ink: var(--writer-ink, #111827);");
    expect(paperInkRules).not.toContain("color: #111827 !important;");
    expect(paperInkRules).toContain("caret-color: var(--writer-ink, #111827);");
    const contentTypographyStart = styles.indexOf("/* Typographie de base commune au papier");
    const contentTypographyEnd = styles.indexOf(".home-editor .bersa-writer-workspace .writer-page-node-content :is", contentTypographyStart);
    const contentTypography = styles.slice(contentTypographyStart, contentTypographyEnd);
    expect(contentTypography).toContain("color: var(--writer-ink, #111827);");
    expect(contentTypography).not.toContain("color: #111827;");
  });
  
});


describe("impression isolée du document BERSA Writer", () => {
  it("masque toute l'interface et ne réactive que le papier et ses marges éditoriales", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — impression isolée du document, sans interface de l’application. */");
    const printRules = styles.slice(start);
    expect(printRules).toContain("body * {");
    expect(printRules).toContain("visibility: hidden !important;");
    expect(printRules).toContain(".home-editor .writer-paper-host,");
    expect(printRules).toContain(".home-editor .writer-paper-host *");
    expect(printRules).toContain("visibility: visible !important;");
    expect(printRules).toContain(".home-editor .writer-editor-content");
    expect(printRules).toContain(".home-editor .writer-margin-layer");
    expect(printRules).toContain("zoom: 1 !important;");
    expect(printRules).toContain("overflow: visible !important;");
  });
});


describe("alignement du texte avec les fonds blancs des pages", () => {
  it("centre chaque feuille éditable comme sa surface physique, même si les formats diffèrent", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — le contenu et le fond blanc partagent le même axe.");
    const rules = styles.slice(start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(rules).toContain(".writer-editor-content > .writer-page-node");
    expect(rules).toContain("margin-left: auto !important;");
    expect(rules).toContain("margin-right: auto !important;");
  });
});

describe("géométrie du contenu identique à la surface physique par section", () => {
  it("utilise les dimensions propres à chaque feuille au lieu d'imposer A4 portrait à toutes", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf(".home-editor .writer-editor-content :is(.writer-page-node, .a4-page) {");
    const end = styles.indexOf("\n}", start);
    const pageRule = styles.slice(start, end);
    expect(pageRule).toContain("--sheet-w: min(100cqw, var(--writer-page-width, 794px));");
    expect(pageRule).toContain("min-height: var(--writer-page-height, calc(var(--sheet-w) * 297 / 210)) !important;");
  });
});

describe("limites physiques des fonds de page Writer", () => {
  it("dimensionne chaque fond sur sa feuille exacte, même avec des formats mélangés", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
    const sheet = document.createElement("div");
    sheet.className = "home-ai-sheet";
    sheet.dataset["pages"] = "2";
    const first = document.createElement("section");
    first.className = "writer-page-node";
    first.setAttribute("data-writer-page", "");
    first.dataset["pageSettings"] = JSON.stringify({ format: "A4", orientation: "Portrait", pageColor: "#ffffff" });
    const second = document.createElement("section");
    second.className = "writer-page-node";
    second.setAttribute("data-writer-page", "");
    second.dataset["pageSettings"] = JSON.stringify({ format: "A5", orientation: "Portrait", pageColor: "#eff6ff" });
    sheet.append(first, second);
    const editor = { view: { dom: sheet }, commands: { blur: vi.fn() } };

    const { container } = render(
      <div className="writer-paper-desk">
        <WriterPaper editor={editor as never} settings={settings} setSettings={vi.fn() as never} footnotes={[]}>
          <div className="writer-test-content">Contenu</div>
        </WriterPaper>
      </div>,
    );

    await waitFor(() => expect(container.querySelectorAll(".writer-page-surface")).toHaveLength(2));
    const surfaces = Array.from(container.querySelectorAll<HTMLElement>(".writer-page-surface"));
    const layouts = resolveWriterVisualPageLayouts(sheet, 2, settings);
    surfaces.forEach((surface, index) => {
      const page = layouts[index]!;
      expect(Number.parseFloat(surface.style.width)).toBeCloseTo(page.width, 4);
      expect(Number.parseFloat(surface.style.height)).toBeCloseTo(page.height, 4);
      expect(Number.parseFloat(surface.style.top)).toBeCloseTo(page.top, 4);
      expect(Number.parseFloat(surface.style.left)).toBeCloseTo((Math.max(...layouts.map(item => item.width)) - page.width) / 2, 4);
      expect(surface.style.backgroundColor).toBe("rgb(255, 255, 255)");
    });
    const paperHost = container.querySelector<HTMLElement>(".writer-paper-host");
    expect(Number.parseFloat(paperHost?.style.getPropertyValue("--writer-paper-layout-width") || "0")).toBeCloseTo(Math.max(...layouts.map(page => page.width)), 4);
  });

  it("verrouille le contour physique contre le redimensionnement et les transformations libres", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("verrou physique des quatre limites");
    const locked = styles.slice(start);
    expect(locked).toContain(".writer-page-surface");
    expect(locked).toContain("resize: none !important;");
    expect(locked).toContain("transform: none !important;");
    expect(locked).toContain("pointer-events: none !important;");
    expect(locked).toContain("user-select: none !important;");
    expect(locked).toContain(".writer-page-node");
    expect(locked).toContain("resize: none !important;");
  });

  it("applique le zoom une seule fois au parent commun du papier", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("une seule transformation de zoom pour toutes les couches du papier");
    const unified = styles.slice(start);
    expect(unified).toContain(".writer-paper-host");
    expect(unified).toContain("zoom: var(--writer-zoom, 1) !important;");
    expect(unified).toContain(".writer-page-surfaces");
    expect(unified).toContain(".writer-editor-content");
    expect(unified).toContain(".writer-margin-layer");
    expect(unified).toContain("zoom: 1 !important;");
  });

  it("interdit tout fond ou ombre de surface en dehors du rectangle bordé", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf("/* BERSA Writer — surfaces physiques DOM");
    const end = styles.indexOf("/* Les documents importés conservent", start);
    const physicalPages = styles.slice(start, end);
    const surfaceStart = physicalPages.indexOf(".home-editor .writer-page-surface {");
    const surfaceEnd = physicalPages.indexOf("\n  }", surfaceStart);
    const surface = physicalPages.slice(surfaceStart, surfaceEnd);
    expect(surface).toContain("box-sizing: border-box !important;");
    expect(surface).toContain("background-clip: border-box !important;");
    expect(surface).toContain("background-image: none !important;");
    expect(surface).toContain("box-shadow: none !important;");
  });
});

describe("proximité de la première feuille sous la rangée supérieure", () => {
  it("supprime les marges et l’intervalle verticaux parasites sans toucher à la géométrie de page", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* Petit espace entre la rangée Enregistrer et la première page physique.");
    expect(start).toBeGreaterThanOrEqual(0);
    const rules = styles.slice(start);
    expect(rules).toContain("margin-bottom: 0 !important;");
    expect(rules).toContain("margin-top: 16px !important;");
    expect(rules).toContain("gap: 0 !important;");
    expect(rules).toContain(".writer-paper-host");
    expect(rules).toContain("margin-top: 0 !important;");
    expect(rules).toContain(".bersa-writer-ruler");
    expect(rules).toContain("margin-bottom: 0 !important;");
  });
});


describe("géométrie horizontale réelle du papier Writer", () => {
  it("alimente la marge horizontale avec la même mesure que le réglage de marge", () => {
    const homeEditor = readFileSync("src/components/HomeEditor.tsx", "utf8");
    const styles = readFileSync("src/styles.css", "utf8");
    expect(homeEditor).toContain('["--writer-page-padding-x" as string]: `${marginPx}px`');
    expect(styles).toContain("var(--writer-page-padding-x, calc(96px * var(--writer-margin-scale, 1)))");
  });
});


describe("absence de pseudo-feuilles et d'espaces papier simulés", () => {
  it("laisse les surfaces DOM physiques dessiner seules les pages et leurs séparations", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — les surfaces physiques remplacent les pseudo-feuilles AutoPages.");
    expect(start).toBeGreaterThanOrEqual(0);
    const end = styles.indexOf("\n/*", start + 1);
    const physicalRules = styles.slice(start, end > start ? end : undefined);
    expect(styles).toContain(".writer-page-surface {");
    expect(physicalRules).toContain("background-image: none !important;");
    expect(physicalRules).toContain(".auto-page-gap");
    expect(physicalRules).toContain(".writer-explicit-gap");
    expect(physicalRules).toContain(".page-break");
    expect(physicalRules).not.toContain("linear-gradient(");
  });

  it("neutralise le dégradé mobile et la marge vide sous le bloc papier", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — audit complémentaire des espaces et fonds parasites.");
    expect(start).toBeGreaterThanOrEqual(0);
    const finalRules = styles.slice(start);
    expect(finalRules).toContain("background-image: none !important;");
    expect(finalRules).toContain("margin: 0 auto !important;");
    expect(finalRules).toContain("background: transparent !important;");
  });
});


describe("protection de la hauteur utile des objets paginés", () => {
  it("borne les images à la hauteur intérieure de la feuille et conserve leur ratio", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — une image indivisible ne peut pas dépasser la hauteur utile");
    expect(start).toBeGreaterThanOrEqual(0);
    const rules = styles.slice(start);
    expect(rules).toContain("--writer-page-height");
    expect(rules).toContain("--writer-page-padding-top");
    expect(rules).toContain("--writer-page-padding-bottom");
    expect(rules).toContain("max-height: max(1px, calc(");
    expect(rules).toContain("object-fit: contain !important;");
  });
});


describe("suppression définitive des repères en L", () => {
  it("ne crée plus de repères visuels de marge dans les surfaces de page", () => {
    const paper = readFileSync("src/components/WriterPaper.tsx", "utf8");
    const styles = readFileSync("src/styles.css", "utf8");
    expect(paper).not.toContain("writer-page-margin-guides");
    expect(styles).not.toContain(".home-editor .writer-page-margin-guides {");
    expect(styles).not.toContain("background-position: left -12px top");
  });
});

describe("conservation des marges horizontales importées", () => {
  it("préserve une marge asymétrique supérieure à 40 % lorsqu'elle laisse assez de place au texte", () => {
    expect(resolveWriterPageHorizontalInsets(794, { left: 400, right: 24 }, 96))
      .toEqual({ left: 400, right: 24 });
  });

  it("préserve les deux marges horizontales même si elles occupent presque toute la feuille", () => {
    expect(resolveWriterPageHorizontalInsets(794, { left: 700, right: 100 }, 96))
      .toEqual({ left: 700, right: 100 });
  });

  it("utilise les marges de secours pour les valeurs absentes ou invalides", () => {
    expect(resolveWriterPageHorizontalInsets(794, { left: -10, right: "invalide" }, 96))
      .toEqual({ left: 96, right: 96 });
  });

  it("partage le même résolveur canonique pour les marges horizontales et verticales", () => {
    const imported = { top: 42, right: 24, bottom: 60, left: 400 };
    const allInsets = resolveWriterPageInsets(imported, 96);
    expect(resolveWriterPageHorizontalInsets(794, imported, 96))
      .toEqual({ left: allInsets.left, right: allInsets.right });
    expect(allInsets).toEqual({ top: 42, right: 24, bottom: 60, left: 400 });
  });
});


describe("actualisation des anciennes pages après pagination", () => {
  it("réactualise les surfaces quand le numéro d'une coupure automatique change", () => {
    const source = readFileSync("src/components/WriterPaper.tsx", "utf8");
    expect(source).toContain('attributeFilter: ["data-pages", "data-page-settings", "data-next-page", "style"]');
    expect(source).toContain("characterData: true");
    expect(source).toContain("observePageGeometry();");
    expect(source).toContain("resolveWriterVisualPageTops");
  });

  it("regroupe les mesures DOM des grandes pages sur une seule frame", () => {
    const source = readFileSync("src/components/WriterPaper.tsx", "utf8");
    expect(source).toContain("window.requestAnimationFrame");
    expect(source).toContain("window.cancelAnimationFrame");
  });

  it("observe uniquement les nouveaux sous-arbres de pages sans rescanner tout le document", () => {
    const source = readFileSync("src/components/WriterPaper.tsx", "utf8");
    expect(source).toContain("observeAddedPageGeometry");
    expect(source).toContain("record.addedNodes.forEach");
    expect(source).toContain("node.querySelectorAll<HTMLElement>(geometrySelector)");
    expect(source).toContain("scheduleMeasure(false)");
  });
});

describe("fond et limites des surfaces physiques de page", () => {
  it("associe le fond à chaque rectangle réel et conserve les quatre limites de la feuille", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const paper = readFileSync("src/components/WriterPaper.tsx", "utf8");
    expect(paper).toContain('className="writer-page-surfaces"');
    expect(paper).toContain("WriterPageSurface");
    const physicalStart = styles.indexOf("/* BERSA Writer — surfaces physiques DOM");
    const physicalEnd = styles.indexOf("/* Les documents importés conservent", physicalStart);
    const surfaceRules = styles.slice(physicalStart, physicalEnd);
    const physicalBoundsStart = styles.lastIndexOf("/* BERSA Writer — fond strictement limité au rectangle physique de chaque page.");
    expect(physicalBoundsStart).toBeGreaterThanOrEqual(0);
    const physicalBounds = styles.slice(physicalBoundsStart);
    expect(physicalBounds).toContain("overflow: hidden !important;");
    expect(physicalBounds).toContain("background-clip: border-box !important;");
    expect(physicalBounds).toContain("contain: paint !important;");
    expect(surfaceRules).toContain(".writer-page-border-edge");
    expect(surfaceRules).toContain("pointer-events: none !important;");
    expect(styles).toContain(".writer-page-surface .writer-page-border-edge");
    expect(styles).toContain("border: 0 !important;");
    expect(styles).not.toContain(".writer-page-margin-guides {");
    const surfaceComponent = readFileSync("src/components/WriterPageSurface.tsx", "utf8");
    expect(surfaceComponent).toContain('className="writer-page-surface"');
    expect(surfaceComponent).toContain("backgroundColor: page.pageColor");
    expect(surfaceComponent).toContain("width: page.width");
    expect(surfaceComponent).toContain('"--writer-screen-paper-edge"');
    expect(surfaceComponent).toContain('writer-page-border-edge-top');
    expect(surfaceComponent).toContain('borderTop: border.edges.top');
    expect(surfaceComponent).toContain('top: offset');
    expect(surfaceComponent).toContain("resolveWriterPageSurfaceBorder(page.settings, documentSettings)");
    const surfaceBorder = readFileSync("src/lib/writer-paper-surface.ts", "utf8");
    expect(surfaceBorder).toContain('"0px solid transparent"');
    expect(surfaceBorder).toContain("edgeOffset");
    expect(surfaceComponent).toContain('borderBottom: border.edges.bottom');
    expect(styles).toContain("background: transparent !important;");
  });
});


describe("centrage du papier sans double réduction", () => {
  it("applique le zoom une seule fois au conteneur physique sans rétrécir deux fois sa largeur", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — papier ancré au bord gauche du viewport");
    expect(start).toBeGreaterThanOrEqual(0);
    const rules = styles.slice(start);
    expect(rules).toContain("align-items: flex-start !important;");
    expect(rules).toContain("justify-content: flex-start !important;");
    expect(rules).toContain("width: var(--writer-paper-layout-width, var(--writer-page-width, 794px)) !important;");
    expect(rules).not.toContain("width: calc(var(--writer-paper-layout-width");
    expect(rules).toContain("margin-left: 0 !important;");
    expect(rules).toContain("margin-right: 0 !important;");
    expect(rules).toContain("align-self: flex-start !important;");
    expect(rules).toContain("zoom: var(--writer-zoom, 1) !important;");
    expect(rules).toContain(".writer-page-surfaces");
    expect(rules).toContain("zoom: 1 !important;");
    expect(rules).toContain("overflow-x: auto !important;");
    expect(rules).not.toContain("justify-content: safe center");
    expect(rules).toContain("width: var(--writer-paper-layout-width, var(--writer-page-width, 794px)) !important;");
    expect(rules).toContain(".writer-editor-content > :is(.writer-page-node, .a4-page)");
    expect(rules).toContain("margin-left: auto !important;");
  });
});


describe("bureau mobile plein écran", () => {
  it("étend la zone de papier à la largeur du téléphone plutôt qu'à celle d'un panneau parent", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* Mobile : le bureau d'écriture occupe la largeur du téléphone");
    expect(start).toBeGreaterThanOrEqual(0);
    const rules = styles.slice(start);
    expect(rules).toContain("@media screen and (max-width: 640px)");
    expect(rules).toContain("width: 100vw !important;");
    expect(rules).toContain("min-width: 100vw !important;");
    expect(rules).toContain("margin-left: calc(50% - 50vw) !important;");
    expect(rules).toContain("flex: 1 1 0 !important;");
    expect(rules).toContain("min-height: 0 !important;");
  });
});


describe("espace entre la barre supérieure et le papier", () => {
  it("conserve exactement une ligne visible de 16px sans padding mobile additionnel", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* Espace visuel volontaire entre la rangée supérieure fixe");
    expect(start).toBeGreaterThanOrEqual(0);
    const rules = styles.slice(start);
    expect(rules).toContain("margin-top: 16px !important;");
    expect(rules).toContain("padding-top: 0 !important;");
  });
});

describe("curseur de saisie BERSA Writer", () => {
  it("conserve un curseur natif fin, en barre et bien visible", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — curseur de saisie fin");
    const end = styles.indexOf("/* BERSA Writer — protection horizontale du couloir de texte importé.", start);
    const rules = styles.slice(start, end < 0 ? undefined : end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(rules).toContain('caret-color: #2563eb !important;');
    expect(rules).toContain('caret-shape: bar;');
    expect(rules).toContain('.writer-editor-content .ProseMirror');
    expect(rules).not.toContain('font-size:');
    expect(rules).not.toContain('transform: scale');
  });
});


describe("protection horizontale intégrale des pages importées", () => {
  it("contraint les descendants au couloir de texte intérieur sans modifier les marges", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("/* BERSA Writer — protection horizontale du couloir de texte importé.");
    expect(start).toBeGreaterThanOrEqual(0);
    const rules = styles.slice(start);
    expect(rules).toContain(".writer-page-node-content *");
    expect(rules).toContain("min-width: 0 !important;");
    expect(rules).toContain("max-width: 100% !important;");
    expect(rules).toContain("overflow-wrap: anywhere !important;");
    expect(rules).toContain("white-space: normal !important;");
    expect(rules).toContain("white-space: pre-wrap !important;");
    expect(rules).toContain("max-inline-size: 100% !important;");
    expect(rules).not.toContain("transform: none");
    expect(rules).not.toContain("height: auto");
    expect(rules).not.toContain("span, a, strong, em");
    expect(rules).not.toContain("padding-left: 0");
    expect(rules).not.toContain("padding-right: 0");
  });
});


describe("fonds des coupures automatiques entre pages physiques", () => {
  it("repeint les bandes blanches des deux pages et limite le bureau à l'interstice de 16px", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const reset = styles.lastIndexOf(".home-editor .writer-editor-content .writer-page-node-content,");
    const repair = styles.lastIndexOf("/* BERSA Writer — les coupures AutoPages couvrent exactement");
    expect(repair).toBeGreaterThan(reset);
    const end = styles.indexOf("/* DOCX Word", repair);
    const finalRules = styles.slice(repair, end < 0 ? undefined : end);
    expect(finalRules).toContain("var(--writer-gap-separator-start)");
    expect(finalRules).toContain("var(--writer-gap-separator-end)");
    expect(finalRules).toContain("var(--writer-paper-surface, #ffffff)");
    expect(finalRules).toContain("var(--editor-desk, #e9eef5)");
    expect(styles).toContain(".writer-note-row .writer-footnote-content");
    expect(styles).toContain(".writer-footnote-content > p + p");
    expect(finalRules).toContain("width: calc(100% + var(--writer-page-padding-left");
    expect(finalRules).toContain("margin-left: calc(-1 * var(--writer-page-padding-left");
    expect(finalRules).not.toContain("height:");
  });

  it("repeint aussi les coupures qui traversent les tableaux et les listes", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const repair = styles.lastIndexOf("coupures qui traversent un tableau ou une liste");
    expect(repair).toBeGreaterThanOrEqual(0);
    const finalRules = styles.slice(repair);
    expect(finalRules).toContain(".auto-table-page-gap");
    expect(finalRules).toContain(".auto-table-page-gap > td");
    expect(finalRules).toContain(".auto-list-page-gap");
    expect(finalRules).toContain("var(--writer-paper-surface, #ffffff)");
    expect(finalRules).toContain("var(--writer-gap-separator-start)");
    expect(finalRules).toContain("var(--writer-gap-separator-end)");
    expect(finalRules).toContain("background: linear-gradient(");
  });
});


describe("compteur de page visible pendant le défilement", () => {
  it("calcule la page depuis les coupures visibles et écoute le défilement, pas la position du curseur", () => {
    const source = readFileSync("src/components/HomeEditor.tsx", "utf8");
    const start = source.indexOf("// Le total vient d'AutoPages");
    const end = source.indexOf("const documentMenuActions", start);
    expect(start).toBeGreaterThanOrEqual(0);
    const counter = source.slice(start, end);
    expect(counter).toContain('".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]"');
    expect(counter).toContain("resolveWriterVisiblePage(pageLimit, targetY, markers)");
    expect(counter).toContain("isWriterVerticalScrollContainer");
    expect(counter).toContain('addEventListener("scroll", onScroll');
    expect(counter).toContain("setTotalPages");
    expect(counter).not.toContain("coordsAtPos");
    expect(counter).not.toContain("selectionUpdate");
  });
});


describe("fonds uniques des pages physiques Writer", () => {
  it("limite chaque fond blanc au rectangle physique mesuré de sa feuille", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("fond strictement limité au rectangle physique");
    const end = styles.indexOf("Bordure réglable peinte", start);
    const surfaceRules = styles.slice(start, end < 0 ? undefined : end);
    expect(start).toBeGreaterThan(-1);
    expect(surfaceRules).toContain(".writer-page-surfaces");
    expect(surfaceRules).toContain(".writer-page-surface");
    expect(surfaceRules).toContain("overflow: hidden !important;");
    expect(surfaceRules).toContain("background-clip: border-box !important;");
    expect(surfaceRules).toContain("background-size: 100% 100% !important;");
    expect(surfaceRules).toContain("contain: paint !important;");
    expect(surfaceRules).toContain("border: 0 !important;");
    expect(surfaceRules).not.toContain("border-top: var(--writer-page-border-top");
    expect(surfaceRules).not.toContain("border-right: var(--writer-page-border-right");
    expect(surfaceRules).not.toContain("min-height:");
    expect(surfaceRules).not.toContain("height: 100%");
  });
});


describe("numérotation des continuations de section", () => {
  it("calcule les ordinaux en un parcours sur 100 000 feuilles, sans plafond de pages", () => {
    // 100 000 est la taille de ce test de charge, jamais une limite du moteur.
    const count = 100_000;
    const pages = Array.from({ length: count }, (_, index) => ({
      structuralPageIndex: index < 99_999 ? 0 : 1,
    }));
    const ordinals = resolveWriterSectionPageOrdinals(pages);
    expect(ordinals).toHaveLength(count);
    expect(ordinals[0]).toBe(1);
    expect(ordinals[99_998]).toBe(99_999);
    expect(ordinals[99_999]).toBe(1);
  });

  it("préserve la numérotation lorsque les sections alternent", () => {
    expect(resolveWriterSectionPageOrdinals([
      { structuralPageIndex: 0 },
      { structuralPageIndex: 0 },
      { structuralPageIndex: 1 },
      { structuralPageIndex: 0 },
      { structuralPageIndex: 1 },
    ])).toEqual([1, 2, 1, 3, 2]);
  });
});


describe("transparence de la zone de notes de bas de page", () => {
  it("supprime le rectangle de fond sans masquer le séparateur ni désactiver la saisie", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("la zone des notes reste intégrée au papier");
    expect(start).toBeGreaterThanOrEqual(0);
    const rules = styles.slice(start);
    expect(rules).toContain(".writer-internal-notes");
    expect(rules).toContain("background: transparent !important;");
    expect(rules).toContain("background-color: transparent !important;");
    expect(rules).toContain(".writer-footnote-content");
    expect(rules).not.toContain("display: none");
    expect(rules).not.toContain("pointer-events: none");
  });
});


describe("stabilité et transparence de la zone des notes", () => {
  it("neutralise les anciens fonds opaques après toutes les règles historiques du workspace", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("neutralisation finale des anciens fonds opaques de notes");
    expect(start).toBeGreaterThanOrEqual(0);
    const finalRules = styles.slice(start);
    expect(finalRules).toContain(".home-editor .bersa-writer-workspace .writer-paper-host .writer-internal-notes");
    expect(finalRules).toContain("background: transparent !important;");
    expect(finalRules).toContain("background-color: transparent !important;");
    expect(finalRules).toContain("background-image: none !important;");
    expect(finalRules).toContain(".writer-footnote-content");
    expect(finalRules).not.toContain("display: none");
  });

  it("déporte les mesures déclenchées par ResizeObserver hors de sa phase de notification", () => {
    const paper = readFileSync("src/components/WriterPaper.tsx", "utf8");
    const start = paper.indexOf("const measureNotesNow = () =>");
    const end = paper.indexOf("const observer = new ResizeObserver(measureNotes);", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const measurement = paper.slice(start, end);
    expect(measurement).toContain('sheet.dispatchEvent(new CustomEvent("writer-layout-change", { bubbles: true }))');
    const scheduling = paper.slice(end - 900, end);
    expect(scheduling).toContain("window.requestAnimationFrame");
    expect(scheduling).toContain("measureNotesNow()");
    expect(scheduling).toContain("measureFrame !== null");
  });

  it("annule la mesure différée au démontage du papier", () => {
    const paper = readFileSync("src/components/WriterPaper.tsx", "utf8");
    expect(paper).toContain("if (measureFrame !== null) window.cancelAnimationFrame(measureFrame);");
  });
});


describe("rendu des marqueurs de numérotation WPS", () => {
  it("affiche les compteurs et leurs alignements sans embarquer les polices WPS", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    expect(styles).toContain('li[data-writer-numbering-marker-render="custom"]::before');
    expect(styles).toContain('counter(list-item, decimal)');
    expect(styles).toContain('counter(list-item, lower-alpha)');
    expect(styles).toContain('counter(list-item, upper-alpha)');
    expect(styles).toContain('counter(list-item, lower-roman)');
    expect(styles).toContain('counter(list-item, upper-roman)');
    expect(styles).toContain('data-writer-numbering-hanging-twips="180"');
    expect(styles).toContain('data-writer-numbering-alignment="left"');
  });
});

describe("barre d’état mobile sans recouvrement du papier", () => {
  it("réserve une vraie rangée sous la zone défilante au lieu de flotter sur le texte", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const ruleStart = styles.lastIndexOf("/* BERSA Writer — statusbar mobile dans le flux, hors de la surface de lecture. */");
    expect(ruleStart).toBeGreaterThanOrEqual(0);
    const mobileRule = styles.slice(ruleStart);
    expect(mobileRule).toContain("@media screen and (max-width: 640px)");
    expect(mobileRule).toContain("position: relative !important;");
    expect(mobileRule).toContain("inset: auto !important;");
    expect(mobileRule).toContain("flex: 0 0 28px !important;");
    expect(mobileRule).toContain("height: 28px !important;");
    expect(mobileRule).not.toContain("position: fixed !important;");
  });
});


describe("réserve des notes strictement par page", () => {
  it("ne réduit pas toutes les pages selon la note la plus haute du document", () => {
    const paper = readFileSync("src/components/WriterPaper.tsx", "utf8");
    const pagination = readFileSync("src/lib/editor-pagination.ts", "utf8");
    expect(paper).toContain('sheet.dataset["noteReserves"] = value');
    expect(paper).toContain("footnoteHeight: 0");
    expect(paper).not.toContain('querySelectorAll<HTMLElement>(".writer-internal-notes"));\n      const footnoteHeight');
    expect(pagination).toContain('dom.dataset["noteReserves"]');
    expect(pagination).toContain("noteReserveForPage");
  });
});



describe("marges physiques asymétriques dans le rendu CSS du papier", () => {
  it("ne remplace plus les marges gauche/droite ni la typographie de section par des valeurs A4 génériques", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf(".home-editor .writer-editor-content :is(.writer-page-node, .a4-page) {");
    const end = styles.indexOf("\n}", start);
    const pageRule = styles.slice(start, end);
    expect(pageRule).toContain("--pad-left: var(--writer-page-padding-left");
    expect(pageRule).toContain("--pad-right: var(--writer-page-padding-right");
    expect(pageRule).toContain("padding: var(--pad-top) var(--pad-right) var(--pad-bottom) var(--pad-left) !important;");
    expect(pageRule).toContain("font-family: var(--writer-font-family");
    expect(pageRule).toContain("font-size: var(--writer-font-size");
    expect(pageRule).toContain("line-height: var(--writer-line");
    expect(pageRule).not.toContain("padding: var(--writer-page-padding-top, var(--pad-y)) var(--pad-x)");
  });
});


describe("conservation du cadre physique à l impression", () => {
  it("ne remet pas les marges à zéro et garde le format de chaque section", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const printStart = styles.indexOf("@media print {\n  .home-editor .writer-editor-content :is(.writer-page-node, .a4-page) {");
    const printEnd = styles.indexOf("\n  .home-editor :is(.writer-page-node, .a4-page) .auto-page-gap::after", printStart);
    const printRule = styles.slice(printStart, printEnd);
    expect(printRule).toContain("width: var(--writer-page-width, 794px) !important;");
    expect(printRule).toContain("var(--writer-page-padding-top, 96px)");
    expect(printRule).toContain("var(--writer-page-padding-left, var(--writer-page-padding-x, 96px))");
    expect(printRule).toContain("font-family: var(--writer-font-family");
    expect(printRule).not.toContain("padding: 0 !important");
    expect(printRule).not.toContain("width: 100% !important");
  });

  it("ne laisse pas les préréglages de marge écraser les marges importées asymétriques", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf(".home-editor :is(.margin-Étroites, .margin-Larges) .writer-editor-content");
    const end = styles.indexOf("\n", start);
    const rule = styles.slice(start, end);
    expect(rule).toContain("padding-left: var(--writer-page-padding-left, var(--pad-x))");
    expect(rule).toContain("padding-right: var(--writer-page-padding-right, var(--pad-x))");
  });
});

describe("cascade finale du cadre physique en impression", () => {
  it("ne réintroduit pas une largeur fluide ni des marges fixes après la règle papier", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const printStart = styles.indexOf("@media print {\n  .home-editor .bersa-writer-workspace {");
    const printEnd = styles.indexOf("\n}", printStart);
    const printBlock = styles.slice(printStart, printEnd);
    const pageStart = printBlock.indexOf(".home-editor .bersa-writer-workspace .writer-editor-content :is(.writer-page-node, .a4-page) {");
    const pageEnd = printBlock.indexOf("\n  }", pageStart);
    const pageRule = printBlock.slice(pageStart, pageEnd);
    expect(pageRule).toContain("width: var(--writer-page-width, 794px) !important;");
    expect(pageRule).toContain("min-height: var(--writer-page-height, 1123px) !important;");
    expect(pageRule).toContain("var(--writer-page-padding-right, var(--writer-page-padding-x, 96px))");
    expect(pageRule).toContain("var(--writer-page-padding-left, var(--writer-page-padding-x, 96px))");
    expect(pageRule).not.toContain("width: 100% !important");
    expect(pageRule).not.toContain("calc(25mm * var(--writer-margin-scale, 1))");
  });
});


describe("boîte physique du navigateur à l’impression", () => {
  it("neutralise les marges implicites du navigateur sans écraser les marges du document", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const pageRules = styles.split("\n").map(line => line.trim()).filter(line => line.startsWith("@page "));
    expect(pageRules.length).toBeGreaterThan(0);
    expect(pageRules.every(rule => rule.includes("margin: 0;"))).toBe(true);
    expect(styles).toContain("padding-top: var(--writer-page-padding-top");
    expect(styles).toContain("padding-right: var(--writer-page-padding-right");
    expect(styles).toContain("padding-bottom: var(--writer-page-padding-bottom");
    expect(styles).toContain("padding-left: var(--writer-page-padding-left");
  });
});

describe("marges de secours de la dernière règle d'impression", () => {
  it("utilise exactement les mêmes 96px que la géométrie par défaut de Writer", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const marker = "/* BERSA Writer — impression sans déformation du papier.";
    const start = styles.indexOf(marker);
    expect(start).toBeGreaterThanOrEqual(0);
    const printRule = styles.slice(start, styles.indexOf("/* Les notes riches", start));
    expect(printRule).toContain("padding-top: var(--writer-page-padding-top, 96px) !important;");
    expect(printRule).toContain("padding-right: var(--writer-page-padding-right, 96px) !important;");
    expect(printRule).toContain("padding-bottom: var(--writer-page-padding-bottom, 96px) !important;");
    expect(printRule).toContain("padding-left: var(--writer-page-padding-left, 96px) !important;");
    expect(printRule).not.toContain("25mm * var(--writer-margin-scale");
  });
});

describe("marge supérieure répétée après chaque saut de page à l'impression", () => {
  it("réserve la marge après les coupures ordinaires, de tableaux et de listes", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.lastIndexOf("conserver la marge supérieure sur CHAQUE page imprimée");
    expect(start).toBeGreaterThanOrEqual(0);
    const printRule = styles.slice(start);
    expect(printRule).toContain(".writer-page-node-content .auto-page-gap:not(.auto-table-page-gap):not(.auto-list-page-gap)");
    expect(printRule).toContain(".writer-page-node-content .writer-explicit-gap");
    expect(printRule).not.toContain(".writer-page-node-content > .auto-page-gap");
    // Les widgets de coupure de longs paragraphes sont des spans inline
    // insérés dans le paragraphe : ils ne sont pas enfants directs du contentDOM.
    expect(printRule).toContain(".writer-page-node-content .auto-page-gap:not(.auto-table-page-gap):not(.auto-list-page-gap)");
    expect(printRule).toContain("height: var(--writer-page-padding-top, 96px) !important;");
    expect(printRule).toContain("min-height: var(--writer-page-padding-top, 96px) !important;");
    expect(printRule).toContain("max-height: none !important;");
    expect(printRule).toContain("break-before: page !important;");
    expect(printRule).toContain("table tr.auto-table-page-gap + tr:not(.auto-table-page-gap) > td");
    expect(printRule).toContain("padding-block-start: var(--writer-page-padding-top, 96px) !important;");
    expect(printRule).toContain(":is(ul, ol) > li.auto-list-page-gap + li:not(.auto-list-page-gap)");
  });
});


describe("unicité des règles de coupure à l'impression", () => {
  it("ne conserve aucun ancien écrasement à hauteur zéro pour les marqueurs AutoPages", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    expect(styles).not.toContain(":is(.writer-page-node, .a4-page) .auto-page-gap { height: 0 !important");
    expect(styles).not.toContain(".writer-editor-content :is(.writer-page-node, .a4-page) .auto-page-gap { height: 0 !important");
    expect(styles).not.toContain(".auto-page-gap:not(.auto-table-page-gap) {\n    display: block !important;\n    height: 0 !important;");
    expect(styles).not.toContain(".auto-page-gap:not(.auto-table-page-gap),\n  .home-editor .bersa-writer-workspace .writer-editor-content\n  .writer-explicit-gap {");
    const canonicalStart = styles.lastIndexOf("conserver la marge supérieure sur CHAQUE page imprimée");
    expect(canonicalStart).toBeGreaterThanOrEqual(0);
    const canonicalRule = styles.slice(canonicalStart);
    expect(canonicalRule).toContain("height: var(--writer-page-padding-top, 96px) !important;");
    expect(canonicalRule).toContain("max-height: none !important;");
  });
});

describe("pagination structurelle à l'impression", () => {
  it("ne double pas les coupures AutoPages avec un break-after sur le conteneur", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf("@media print {\n  .home-editor .bersa-writer-workspace .writer-editor-content { zoom: 1 !important; }");
    const end = styles.indexOf("\n}", start);
    expect(start).toBeGreaterThanOrEqual(0);
    const rule = styles.slice(start, end);
    expect(rule).toContain("break-after: auto !important;");
    expect(rule).toContain("page-break-after: auto !important;");
    expect(rule).toContain(":is(.writer-page-node, .a4-page) + :is(.writer-page-node, .a4-page)");
    expect(rule).toContain("break-before: page !important;");
    expect(rule).not.toContain("break-after: page;");
    expect(rule).not.toContain("page-break-after: always;");
  });

  it("conserve la coupure avant les pages structurelles sans break-after", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf("/* Impression : la séparation écran disparaît, chaque feuille garde sa coupure papier. */");
    const end = styles.indexOf("\n\n\n", start);
    expect(start).toBeGreaterThanOrEqual(0);
    const rule = styles.slice(start, end);
    expect(rule).toContain("break-after: auto !important;");
    expect(rule).toContain("page-break-after: auto !important;");
    expect(rule).toContain(".writer-page-node + .writer-page-node");
    expect(rule).toContain("break-before: page !important;");
    expect(rule).not.toContain("break-after: page;");
    expect(rule).not.toContain("page-break-after: always;");
  });

  it("n'applique pas un second break-after aux sauts de page manuels", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    expect(styles).toContain(":is(.writer-page-node, .a4-page) .page-break { border: 0; margin: 0; break-after: auto !important; }");
    expect(styles).toContain(".home-editor :is(.writer-page-node, .a4-page) .page-break { display: block; height: 16px; break-after: auto; }");
    expect(styles).not.toContain(":is(.writer-page-node, .a4-page) .page-break { border: 0; margin: 0; break-after: page;");
    expect(styles).not.toContain(".home-editor :is(.writer-page-node, .a4-page) .page-break { display: block; height: 16px; break-after: page;");
  });
});
