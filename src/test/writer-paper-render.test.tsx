import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, waitFor } from "@testing-library/react";
import type { PageSettings } from "@/components/EditorRibbon";
import { WriterPaper } from "@/components/WriterPaper";
import { WriterPaperControls } from "@/components/WriterPaperControls";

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

describe("fond des pages continuées", () => {
  it("dessine une feuille complète derrière chaque continuation virtuelle", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf("/* BERSA Writer — prolonger chaque continuation");
    const end = styles.indexOf("/* BERSA Writer — commandes ancrées", start);
    const continuation = styles.slice(start, end);
    expect(continuation).toContain(".writer-page-node-content .auto-page-gap");
    expect(continuation).toContain(".writer-page-node-content .auto-page-gap:not(.auto-table-page-gap):not(.auto-list-page-gap)");
    expect(continuation).toContain("position: relative !important;");
    const structuralGaps = styles.slice(styles.indexOf("/* Les coupures insérées dans les tableaux"));
    expect(structuralGaps).toContain(".auto-table-page-gap > td");
    expect(structuralGaps).toContain(".auto-list-page-gap");
    expect(structuralGaps).toContain("background-color: var(--writer-paper-surface, #ffffff)");
    const mobileDesk = styles.slice(styles.indexOf("/* Mobile Writer : la feuille"));
    expect(mobileDesk).toContain("overflow-x: auto !important");
    expect(mobileDesk).toContain("padding: 1px 1px 12px !important");
    expect(mobileDesk).toContain("width: calc(var(--writer-page-width, 794px) * var(--writer-zoom, 1)) !important;");
    expect(mobileDesk).toContain("width: var(--writer-page-width, 794px) !important;");
    expect(mobileDesk).toContain(".writer-paper-host");
    expect(mobileDesk).toContain("align-self: center !important");
    expect(mobileDesk).toContain("justify-content: safe center !important");
    expect(mobileDesk).toContain("margin-inline: auto !important");
    const realPaperPresentation = styles.slice(styles.lastIndexOf("/* BERSA Writer — présentation « vraie feuille »"));
    expect(realPaperPresentation).toContain("display: flex !important;");
    expect(realPaperPresentation).toContain("align-items: safe center !important;");
    expect(realPaperPresentation).toContain("align-self: safe center !important;");
    expect(realPaperPresentation).toContain("width: max-content !important;");
    expect(realPaperPresentation).toContain("margin: 0 auto 12px !important;");
    expect(realPaperPresentation).toContain("border: 1px solid #d9dee6 !important;");
    expect(realPaperPresentation).toContain("box-shadow:");
    expect(realPaperPresentation).toContain("background: #e9edf2 !important;");
    expect(realPaperPresentation).toContain("-webkit-overflow-scrolling: touch;");
    expect(mobileDesk).not.toContain("overflow-x: clip !important");
    expect(continuation).toContain("overflow: visible !important;");
    expect(continuation).toContain("z-index: 1 !important;");
    expect(continuation).not.toContain("::after");
    expect(continuation).not.toContain("position: absolute !important;");
    expect(continuation).not.toContain("width: calc(100% + var(--pad-x");
    const finalBackgroundRules = styles.slice(styles.lastIndexOf("/* BERSA Writer — fond continu de chaque page virtuelle."));
    expect(finalBackgroundRules).toContain("> :is(.writer-page-node, .a4-page)");
    expect(finalBackgroundRules).toContain("background-color: var(--writer-paper-surface, #ffffff) !important;");
    expect(finalBackgroundRules).toContain(".writer-page-node[data-page-settings]");
    expect(finalBackgroundRules).toContain("background-image: none !important;");
    expect(finalBackgroundRules).toContain(".auto-page-gap:not(.auto-table-page-gap):not(.auto-list-page-gap)");
    expect(finalBackgroundRules).toContain("var(--writer-paper-surface, #ffffff) 0 var(--writer-gap-separator-start, 0px)");
    expect(finalBackgroundRules).toContain("var(--editor-desk, #e9eef5) var(--writer-gap-separator-start, 0px) var(--writer-gap-separator-end, 16px)");
    expect(finalBackgroundRules).toContain("var(--writer-paper-surface, #ffffff) var(--writer-gap-separator-end, 16px) 100%");
    expect(finalBackgroundRules).toContain("margin-left: calc(-1 * var(--pad-x, 96px)) !important;");
    expect(finalBackgroundRules).toContain(".auto-table-page-gap > td");
    expect(finalBackgroundRules).not.toContain("transparent 0 var(--writer-gap-separator-start");
    expect(finalBackgroundRules).not.toContain(".auto-page-gap::after");
    expect(finalBackgroundRules).not.toContain(".writer-explicit-gap::after");
    // Aucune surface blanche secondaire ne doit déborder de la feuille réelle.
    expect(styles).not.toContain(".writer-page-node-content > .auto-page-gap:not(.auto-table-page-gap):not(.auto-list-page-gap)::after");
    expect(styles).not.toContain(".writer-page-node-content > .writer-explicit-gap::after");
    expect(styles).not.toContain(".writer-page-node-content::before");

    const physicalPages = styles.slice(styles.lastIndexOf("/* BERSA Writer — surface physique des pages virtuelles"));
    expect(physicalPages).toContain(".writer-page-node-content > .auto-page-gap:not(.auto-table-page-gap):not(.auto-list-page-gap)::before");
    expect(physicalPages).toContain(".writer-page-node-content > .writer-explicit-gap::before");
    expect(physicalPages).toContain("position: absolute !important;");
    expect(physicalPages).toContain("top: var(--writer-gap-separator-end, 16px) !important;");
    expect(physicalPages).toContain("height: var(--writer-page-height, 1123px) !important;");
    expect(physicalPages).toContain(".writer-page-node-content::after");
    expect(physicalPages).toContain("height: var(--writer-last-page-fill, 0px) !important;");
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
    const pages = Array.from(container.querySelectorAll<HTMLElement>(".writer-page-margins"));
    expect(pages[0]?.style.top).toBe("0px");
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
    expect(container.querySelectorAll(".writer-internal-header")).toHaveLength(1);
    expect(container.querySelectorAll(".writer-footer-row textarea")).toHaveLength(1);
  });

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
    expect(container.textContent).not.toContain("\\n");

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const textNodes: string[] = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode.textContent ?? "");
    expect(textNodes).not.toContain("\\n");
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
    firstPage.innerHTML = '<sup data-fn-num="1"></sup>';
    const secondPage = document.createElement("section");
    secondPage.className = "writer-page-node";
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
          footnotes={[{ number: 1, displayNumber: "1", note: "Référence de la note", pos: 1, separatorStyle: "solid" }]}
        >
          <div ref={node => { if (node && !node.contains(sheet)) node.append(sheet); }} />
        </WriterPaper>
      </div>,
    );

    await waitFor(() => expect(container.querySelectorAll(".writer-page-margins")).toHaveLength(2));
    const headers = Array.from(container.querySelectorAll<HTMLTextAreaElement>(".writer-internal-header"));
    const footers = Array.from(container.querySelectorAll<HTMLTextAreaElement>(".writer-footer-row textarea"));
    expect(headers.map(field => field.value)).toEqual(["Couverture", "Pages paires"]);
    expect(footers.map(field => field.value)).toEqual(["Document de présentation", "Pied pair"]);
    expect(Array.from(container.querySelectorAll(".writer-page-number")).map(node => node.textContent)).toEqual(["1", "2"]);
    expect(container.querySelector('[aria-label="Notes de bas de page de la page 1"]')).toHaveTextContent("Référence de la note");
    expect(container.querySelector(".writer-page-watermark")).toHaveTextContent("CONFIDENTIEL");
    expect(container.querySelector(".writer-internal-notes.separator-solid hr")).toBeInTheDocument();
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
    const start = styles.indexOf("/* BERSA Writer — paper must remain a true white document surface");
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
