import { describe, expect, it } from "vitest";
import { Schema } from "@tiptap/pm/model";
import { findWriterTableRowBlockBoundaries, splitWriterTableRowAtBlockBoundary, splitWriterTableRowAtCellBlockBoundaries } from "@/lib/writer-table";
import { buildPaginationPlan, validatePaginationPlan, toPageSlices, type PaginationFragment } from "@/lib/writer-pagination";
import { writerPageGeometry } from "@/lib/writer-viewport";
import { runWriterPaginationSafely, isWriterParagraphBreakInput, shouldImmediatelyReflowWriterAfterEnter, calculatePageGapGeometry, WRITER_PAGE_SEPARATOR_GAP, calculateWriterCollapsedVerticalMargin, calculateWriterLogicalDomHeight, calculateWriterNoteOverlapReserve, resolveWriterFootnoteBottomOffset, isContinuousWriterSectionBreak, calculateTableRowBreaksWithPageReserves, findWriterWordBoundary, findWriterTextBoundary, findWriterTextPositionAcrossLine, findWriterTextPositionByVerticalBoundary, hasWriterContentAfterPageBreak, resolveWriterVerticalPageReserves, scaleWriterDomMeasurement, resolveWriterPageIndexFromBreaks, resolveWriterStructuralPageIndicesInOrder, resolveWriterFootnotePageIndexFromGeometry, resolveWriterFootnotePageIndicesInOrder, resolveWriterVisualPageContentBottom, shouldCountStructuralPageAfterPrevious, writerPageEndsWithExplicitBreak, writerTextPaginationIterationLimit } from "@/lib/editor-pagination";

const fragment = (blockId: string, from: number, to: number, height: number, extra: Partial<PaginationFragment> = {}): PaginationFragment => ({
  blockId, from, to, height, kind: "block", ...extra,
});

describe("détection du retour paragraphe sur clavier", () => {
  it("reconnaît Entrée physique et les commandes de paragraphe des claviers virtuels", () => {
    expect(isWriterParagraphBreakInput("Enter", "")).toBe(true);
    expect(isWriterParagraphBreakInput("", "insertParagraph")).toBe(true);
    expect(isWriterParagraphBreakInput("", "insertLineBreak")).toBe(true);
    expect(isWriterParagraphBreakInput("a", "insertText")).toBe(false);
  });
});

describe("reflux immédiat après Entrée", () => {
  it("recalcule les séparateurs sur les nouvelles positions après une modification du document", () => {
    expect(shouldImmediatelyReflowWriterAfterEnter(true, true)).toBe(true);
    expect(shouldImmediatelyReflowWriterAfterEnter(false, true)).toBe(false);
    expect(shouldImmediatelyReflowWriterAfterEnter(true, false)).toBe(false);
  });
});

describe("récupération du moteur de pagination", () => {
  it("libère le recalcul après une exception et permet une nouvelle mesure", () => {
    let attempts = 0;
    let recovered: unknown = null;
    const first = runWriterPaginationSafely(() => {
      attempts += 1;
      throw new Error("DOM temporairement indisponible");
    }, error => { recovered = error; });
    const second = runWriterPaginationSafely(() => { attempts += 1; }, () => undefined);
    expect(first).toBe(false);
    expect(recovered).toBeInstanceOf(Error);
    expect(second).toBe(true);
    expect(attempts).toBe(2);
  });
});

describe("mesures DOM de pagination", () => {
  it("additionne les hauteurs et marges en pixels logiques sans appliquer le zoom visuel", () => {
    expect(calculateWriterLogicalDomHeight(120, 12, 8)).toBe(140);
    // Une boîte de 120 px reste 120 px dans le repère papier,
    // que la feuille soit affichée à 50 %, 100 % ou 200 %.
    expect(calculateWriterLogicalDomHeight(120)).toBe(120);
  });

  it("neutralise les hauteurs et marges DOM invalides ou négatives", () => {
    expect(calculateWriterLogicalDomHeight(Number.NaN, -12, 8)).toBe(8);
    expect(calculateWriterLogicalDomHeight(-20, Number.POSITIVE_INFINITY, 5)).toBe(5);
  });
  it("fusionne les marges verticales comme le navigateur au lieu de sous-estimer l'espace du texte", () => {
    expect(calculateWriterCollapsedVerticalMargin(8, 20)).toBe(20);
    expect(calculateWriterCollapsedVerticalMargin(20, 8)).toBe(20);
    expect(calculateWriterCollapsedVerticalMargin(-8, -20)).toBe(-20);
    expect(calculateWriterCollapsedVerticalMargin(12, -5)).toBe(7);
  });

  it("neutralise les marges verticales non finies", () => {
    expect(calculateWriterCollapsedVerticalMargin(Number.NaN, 12)).toBe(12);
    expect(calculateWriterCollapsedVerticalMargin(8, Number.POSITIVE_INFINITY)).toBe(8);
    expect(calculateWriterCollapsedVerticalMargin(Number.NEGATIVE_INFINITY, -5)).toBe(-5);
    expect(calculateWriterCollapsedVerticalMargin(0, 0)).toBe(0);
  });

  it("ramène les hauteurs et marges des listes à l'échelle réelle du papier", () => {
    expect(scaleWriterDomMeasurement(120, 0.5)).toBe(60);
    expect(scaleWriterDomMeasurement(12, 0.5)).toBe(6);
  });

  it("neutralise une échelle invalide sans produire de hauteur négative ou infinie", () => {
    expect(scaleWriterDomMeasurement(120, 0)).toBe(120);
    expect(scaleWriterDomMeasurement(120, Number.NaN)).toBe(120);
    expect(scaleWriterDomMeasurement(Number.NaN, 0.5)).toBe(0);
    expect(scaleWriterDomMeasurement(-10, 0.5)).toBe(0);
  });
});

describe("position physique des notes de bas de page", () => {
  it("positionne les notes sous le texte par rapport au pied de page ancré", () => {
    // Le conteneur parent est ancré à la distance du pied de page.
    // L'offset remonte jusqu'à la limite basse de la zone de texte.
    expect(resolveWriterFootnoteBottomOffset(96, 48)).toBe(48);
    expect(resolveWriterFootnoteBottomOffset(72, 36)).toBe(36);
    expect(resolveWriterFootnoteBottomOffset(96, 120)).toBe(0);
  });

  it("neutralise les mesures invalides et les valeurs négatives", () => {
    expect(resolveWriterFootnoteBottomOffset(Number.NaN, 48)).toBe(0);
    expect(resolveWriterFootnoteBottomOffset(96, Number.NaN)).toBe(96);
    expect(resolveWriterFootnoteBottomOffset(-10, 48)).toBe(0);
  });
});

describe("géométrie des coupures par feuille", () => {
  it("conserve l’interstice physique de référence de 16 px", () => {
    expect(WRITER_PAGE_SEPARATOR_GAP).toBe(16);
    expect(calculatePageGapGeometry(50, 100, 200)).toEqual({ height: 366, separatorStart: 250, separatorEnd: 266 });
  });
  it("conserve les réserves propres à chaque page au lieu de réutiliser celles de la dernière feuille", () => {
    const first = calculatePageGapGeometry(50, 100, 200, 16, 20);
    const second = calculatePageGapGeometry(30, 40, 60, 16, 10);
    expect(first).toEqual({ height: 386, separatorStart: 270, separatorEnd: 286 });
    expect(second).toEqual({ height: 156, separatorStart: 100, separatorEnd: 116 });
    expect(first.height).not.toBe(second.height);
  });
});

describe("frontières de sections Word", () => {
  it("reconnaît une section continue sans confondre un saut de page classique", () => {
    expect(isContinuousWriterSectionBreak(true, '{"type":"continuous","columns":"2"}')).toBe(true);
    expect(isContinuousWriterSectionBreak(true, '{"type":"nextPage"}')).toBe(false);
    expect(isContinuousWriterSectionBreak(false, '{"type":"continuous"}')).toBe(false);
    expect(isContinuousWriterSectionBreak(true, "invalid-json")).toBe(false);
  });
});

describe("repérage des lignes pour la pagination automatique", () => {
  it("trouve le texte même lorsque le bord gauche est dans un retrait DOCX", () => {
    const probes: number[] = [];
    const result = findWriterTextPositionAcrossLine(
      100,
      500,
      240,
      x => {
        probes.push(x);
        return x >= 450 ? null : x >= 350 ? 42 : null;
      },
      position => position > 0,
    );
    expect(result).toBe(42);
    expect(probes).toEqual([560, 460, 350]);
  });

  it("sonde aussi les paragraphes centrés et alignés à droite sans inventer de position", () => {
    const result = findWriterTextPositionAcrossLine(
      0,
      400,
      120,
      x => x >= 280 ? 0 : x >= 180 ? 17 : null,
      position => position > 0,
    );
    expect(result).toBe(17);
    expect(findWriterTextPositionAcrossLine(0, 0, 120, () => 1, () => true)).toBeNull();
  });
});

describe("moteur canonique expérimental de pagination Writer", () => {
  it("adapte la borne de découpage aux longs paragraphes, sans plafond fixe de pages", () => {
    expect(writerTextPaginationIterationLimit(10_000)).toBe(10_002);
    expect(writerTextPaginationIterationLimit(10_000_000)).toBeGreaterThan(10_000);
    expect(writerTextPaginationIterationLimit(1_000)).toBeGreaterThan(60);
    expect(writerTextPaginationIterationLimit(Number.NaN)).toBe(2);
  });

  it("construit 10 000 pages sans plafond arbitraire et sans perdre de fragment", () => {
    const input = Array.from({ length: 10_000 }, (_, index) =>
      fragment(`page-${index + 1}`, index, index + 1, 1),
    );
    const plan = buildPaginationPlan(input, { pageHeight: 1 });
    expect(plan.pages).toHaveLength(10_000);
    expect(plan.fragmentCount).toBe(10_000);
    expect(plan.pages.every(page => page.fragments.length === 1 && page.usedHeight === 1)).toBe(true);
  });

  it("ne crée aucune page pour un document vide", () => {
    const plan = buildPaginationPlan([], { pageHeight: 100 });
    expect(plan.pages).toEqual([]);
    expect(validatePaginationPlan([], plan)).toEqual({ valid: true, errors: [] });
  });

  it("garde les fragments exactement à la limite sur une seule page", () => {
    const input = [fragment("a", 0, 10, 60), fragment("b", 10, 20, 40)];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages).toHaveLength(1);
    expect(plan.pages[0]?.usedHeight).toBe(100);
    expect(validatePaginationPlan(input, plan).valid).toBe(true);
  });

  it("passe à la page suivante sans espace blanc parasite", () => {
    const input = [fragment("a", 0, 10, 70), fragment("b", 10, 20, 40)];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages.map(page => page.fragments.map(item => item.blockId))).toEqual([["a"], ["b"]]);
  });

  it("applique les marges et conserve la hauteur de papier fixe", () => {
    const input = [fragment("a", 0, 10, 70), fragment("b", 10, 20, 31)];
    const plan = buildPaginationPlan(input, { pageHeight: 120, topInset: 10, bottomInset: 10 });
    expect(plan.pages).toHaveLength(2);
  });

  it("respecte les sauts manuels sans fabriquer de page vide finale", () => {
    const input = [
      fragment("a", 0, 10, 20),
      fragment("b", 10, 20, 20, { breakBefore: true }),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages.map(page => page.fragments.length)).toEqual([1, 1]);
    expect(plan.pages.every(page => page.fragments.length > 0)).toBe(true);
  });

  it("applique un saut manuel après un bloc sans ajouter de page vide finale", () => {
    const input = [
      fragment("before", 0, 5, 20, { breakAfter: true }),
      fragment("after", 5, 10, 20),
      fragment("last", 10, 15, 20, { breakAfter: true }),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages.map(page => page.fragments.map(item => item.blockId))).toEqual([["before"], ["after", "last"]]);
    expect(plan.pages.every(page => page.fragments.length > 0)).toBe(true);
  });

  it("inclut les notes comme fragments paginables", () => {
    const input = [fragment("note-1", 0, 4, 25, { kind: "footnote" })];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages[0]?.fragments[0]?.kind).toBe("footnote");
  });

  it("adapte les coupures de tableau à la réserve de notes de chaque page", () => {
    const result = calculateTableRowBreaksWithPageReserves(
      [80, 80, 80, 80],
      200,
      0,
      1,
      page => page === 2 ? 80 : 0,
    );
    expect(result.breaks).toEqual([
      { index: 2, usedBefore: 160, noteReserve: 0 },
      { index: 3, usedBefore: 80, noteReserve: 80 },
    ]);
    expect(result.pageNumber).toBe(3);
    expect(result.used).toBe(80);
  });

  it("traverse plus de 10 000 pages réservées avant de reprendre la pagination", () => {
    const result = calculateTableRowBreaksWithPageReserves(
      [2_000],
      900,
      0,
      1,
      page => page <= 10_001 ? 900 : 0,
    );
    expect(result.overflowIndices).toEqual([0]);
    expect(result.pageNumber).toBe(10_004);
    expect(result.used).toBe(200);
  });

  it("signale une rangée ou un élément indivisible trop haut même sur une page vide", () => {
    const result = calculateTableRowBreaksWithPageReserves(
      [240, 40, 260],
      200,
      0,
      1,
      () => 0,
    );
    expect(result.overflowIndices).toEqual([0, 2]);
    // La première rangée occupe deux feuilles physiques, la troisième aussi.
    expect(result.pageNumber).toBe(4);
    expect(result.used).toBe(60);
  });

  it("compte toutes les feuilles traversées par une rangée indivisible très haute", () => {
    const result = calculateTableRowBreaksWithPageReserves(
      [2_000],
      900,
      0,
      1,
      () => 0,
    );
    expect(result.overflowIndices).toEqual([0]);
    expect(result.pageNumber).toBe(3);
    expect(result.used).toBe(200);
  });

  it("reprend après une série finie de feuilles entièrement réservées", () => {
    const result = calculateTableRowBreaksWithPageReserves(
      [2_000],
      900,
      0,
      1,
      page => page <= 10_001 ? 900 : 0,
    );
    expect(result.overflowIndices).toEqual([0]);
    expect(result.pageNumber).toBe(10_004);
    expect(result.used).toBe(200);
  });

  it("signale le débordement créé par la réserve de notes de la page d'arrivée", () => {
    const result = calculateTableRowBreaksWithPageReserves(
      [120, 100],
      200,
      0,
      1,
      page => page === 2 ? 120 : 0,
    );
    expect(result.breaks).toEqual([
      { index: 1, usedBefore: 120, noteReserve: 0 },
    ]);
    expect(result.overflowIndices).toEqual([1]);
    // La réserve de 120 px laisse 80 px sur la page 2 : la rangée de 100 px
    // traverse donc aussi la page 3 au lieu de gonfler artificiellement la page 2.
    expect(result.pageNumber).toBe(3);
    expect(result.used).toBe(20);
  });

  it("ne conserve pas la réserve d’une page précédente après un saut de tableau", () => {
    const result = calculateTableRowBreaksWithPageReserves(
      [120, 120, 120, 120],
      240,
      0,
      1,
      page => page === 2 ? 100 : 0,
    );
    expect(result.breaks).toEqual([
      { index: 2, usedBefore: 240, noteReserve: 0 },
      { index: 3, usedBefore: 120, noteReserve: 100 },
    ]);
    expect(result.pageNumber).toBe(3);
    expect(result.used).toBe(120);
  });

  it("conserve une rangée de tableau indivisible", () => {
    const input = [
      fragment("table-row-1", 0, 8, 65, { kind: "table-row" }),
      fragment("table-row-2", 8, 16, 45, { kind: "table-row" }),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages.flatMap(page => page.fragments).map(item => [item.from, item.to])).toEqual([[0, 8], [8, 16]]);
    expect(plan.pages.map(page => page.fragments.length)).toEqual([1, 1]);
  });

  it("garde un fragment trop haut entier et signale le débordement", () => {
    const input = [fragment("large-image", 0, 5, 140)];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages).toHaveLength(1);
    expect(plan.pages[0]?.overflow).toBe(true);
    expect(plan.pages[0]?.fragments[0]?.to).toBe(5);
  });

  it("ne force pas ensemble un titre et un fragment qui commence par un saut manuel", () => {
    const input = [
      fragment("heading", 0, 5, 20, { keepWithNext: true }),
      fragment("next", 5, 10, 20, { breakBefore: true }),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages.map(page => page.fragments.map(item => item.blockId))).toEqual([["heading"], ["next"]]);
  });

  it("rejette les positions sources négatives ou inversées", () => {
    const input = [fragment("bad", -2, 1, 10), fragment("bad2", 4, 2, 10)];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(validatePaginationPlan(input, plan).valid).toBe(false);
  });

  it("garde ensemble deux fragments liés s'ils tiennent sur une page vide", () => {
    const input = [
      fragment("previous", 0, 10, 70),
      fragment("heading", 10, 15, 20, { keepWithNext: true }),
      fragment("paragraph", 15, 30, 30),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages.map(page => page.fragments.map(item => item.blockId))).toEqual([
      ["previous"], ["heading", "paragraph"],
    ]);
  });

  it("conserve une chaîne complète de titres liés au paragraphe suivant", () => {
    const input = [
      fragment("previous", 0, 10, 60),
      fragment("heading", 10, 15, 20, { keepWithNext: true }),
      fragment("subheading", 15, 20, 20, { keepWithNext: true }),
      fragment("paragraph", 20, 30, 50),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages.map(page => page.fragments.map(item => item.blockId))).toEqual([
      ["previous"], ["heading", "subheading", "paragraph"],
    ]);
  });

  it("retombe sur une capacité sûre si la géométrie annonce une hauteur utile invalide", () => {
    const input = [fragment("a", 0, 5, 50), fragment("b", 5, 10, 60)];
    const plan = buildPaginationPlan(input, {
      geometry: { width: 794, height: 1123, top: 80, bottom: 80, contentHeight: Number.NaN } as never,
    });
    expect(plan.pages).toHaveLength(1);
    expect(validatePaginationPlan(input, plan).valid).toBe(true);
  });

  it("ne tente pas de conserver ensemble deux blocs séparés par un saut manuel", () => {
    const input = [
      fragment("heading", 0, 5, 20, { keepWithNext: true, breakAfter: true }),
      fragment("following", 5, 10, 20),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(plan.pages.map(page => page.fragments.map(item => item.blockId))).toEqual([["heading"], ["following"]]);
  });

  it("couvre les positions sources dans l'ordre sans perte ni duplication", () => {
    const input = [
      fragment("paragraph", 1, 6, 30, { kind: "paragraph-line" }),
      fragment("paragraph", 6, 11, 30, { kind: "paragraph-line" }),
      fragment("paragraph", 11, 16, 30, { kind: "paragraph-line" }),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 60 });
    expect(validatePaginationPlan(input, plan)).toEqual({ valid: true, errors: [] });
    expect(plan.pages.flatMap(page => page.fragments).map(item => [item.from, item.to])).toEqual([[1, 6], [6, 11], [11, 16]]);
  });

  it("normalise les mesures invalides sans perdre les fragments", () => {
    const input = [fragment("a", 0, 2, Number.NaN), fragment("b", 2, 4, -5)];
    const plan = buildPaginationPlan(input, { pageHeight: 0 });
    expect(plan.fragmentCount).toBe(2);
    expect(plan.totalHeight).toBe(0);
    expect(validatePaginationPlan(input, plan).valid).toBe(true);
  });

  it("préserve tous les fragments sur une série de documents synthétiques", () => {
    for (let sample = 1; sample <= 60; sample++) {
      const input: PaginationFragment[] = [];
      let position = 0;
      const count = 1 + (sample % 17);
      for (let index = 0; index < count; index++) {
        const length = 1 + ((sample * 7 + index * 3) % 9);
        const height = 5 + ((sample * 11 + index * 13) % 46);
        input.push(fragment(`s${sample}-b${index}`, position, position + length, height, {
          kind: index % 3 === 0 ? "paragraph-line" : index % 3 === 1 ? "table-row" : "block",
          ...(index > 0 && (sample + index) % 11 === 0 ? { breakBefore: true } : {}),
          ...(index < count - 1 && (sample + index) % 13 === 0 ? { breakAfter: true } : {}),
        }));
        position += length;
      }
      const plan = buildPaginationPlan(input, { pageHeight: 90, topInset: 5, bottomInset: 5 });
      expect(validatePaginationPlan(input, plan).valid).toBe(true);
      expect(plan.pages.every(page => page.fragments.length > 0)).toBe(true);
      expect(plan.pages.flatMap(page => page.fragments).map(item => item.blockId)).toEqual(input.map(item => item.blockId));
    }
  });

  it("rejette une rupture entre deux fragments du même paragraphe", () => {
    const input = [
      fragment("paragraph", 1, 6, 20, { kind: "paragraph-line" }),
      fragment("paragraph", 8, 13, 20, { kind: "paragraph-line" }),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(validatePaginationPlan(input, plan).errors).toContain("source-range-gap:1");
  });

  it("accepte les jetons structurels entre deux rangées du même tableau", () => {
    // ProseMirror réserve des positions pour fermer la première rangée et
    // ouvrir la suivante ; ces positions ne correspondent à aucun texte perdu.
    const input = [
      fragment("table-1", 1, 8, 24, { kind: "table-row" }),
      fragment("table-1", 10, 17, 24, { kind: "table-row" }),
    ];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    expect(validatePaginationPlan(input, plan)).toEqual({ valid: true, errors: [] });
  });

  it("rejette un compteur de fragments déclaré incorrect", () => {
    const input = [fragment("a", 0, 4, 20)];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    plan.fragmentCount = 99;
    expect(validatePaginationPlan(input, plan).errors).toContain("plan-fragment-count-mismatch");
  });

  it("détecte une page vide injectée ou une couverture altérée", () => {
    const input = [fragment("a", 0, 4, 20)];
    const plan = buildPaginationPlan(input, { pageHeight: 100 });
    plan.pages.push({ index: 2, fragments: [], usedHeight: 0, overflow: false });
    expect(validatePaginationPlan(input, plan).valid).toBe(false);
  });
});

it("expose des tranches de pages stables pour le rendu partagé", () => {
  const input = [fragment("a", 0, 5, 60), fragment("b", 5, 10, 60)];
  const plan = buildPaginationPlan(input, { pageHeight: 100 });
  expect(toPageSlices(plan).map(page => [page.pageIndex, page.from, page.to])).toEqual([
    [1, 0, 5], [2, 5, 10],
  ]);
});
it("utilise la hauteur utile issue de la géométrie canonique", () => {
  const geometry = writerPageGeometry("A4", "Portrait", { top: 80, right: 60, bottom: 90, left: 60 });
  const plan = buildPaginationPlan([fragment("a", 0, 5, 953), fragment("b", 5, 10, 1)], { geometry });
  expect(plan.pages).toHaveLength(2);
  expect(plan.geometry).toEqual(geometry);
});


describe("géométrie des séparateurs de feuilles Writer", () => {
  it("place la bande du bureau après la réserve basse et avant la réserve haute suivante", () => {
    expect(calculatePageGapGeometry(500, 90, 110)).toEqual({
      height: 716,
      separatorStart: 610,
      separatorEnd: 626,
    });
  });

  it("conserve la géométrie quand les réserves haute et basse diffèrent", () => {
    const gap = calculatePageGapGeometry(240, 72, 118, 16);
    expect(gap.separatorStart).toBe(358);
    expect(gap.separatorEnd).toBe(374);
    expect(gap.height).toBe(446);
  });

  it("neutralise les valeurs négatives ou non finies sans produire de hauteur négative", () => {
    expect(calculatePageGapGeometry(-10, Number.NaN, 80)).toEqual({
      height: 96,
      separatorStart: 80,
      separatorEnd: 96,
    });
  });

  it("conserve la réserve des notes dans la hauteur de la page avant de commencer la suivante", () => {
    const gap = calculatePageGapGeometry(383, 90, 110, 16, 40);
    expect(gap).toEqual({ height: 639, separatorStart: 533, separatorEnd: 549 });
    // 500 px de contenu + ce séparateur = une feuille de 1123 px + 16 px de bureau.
    expect(500 + gap.height).toBe(1139);
  });

  it("sécurise aussi une réserve de notes invalide", () => {
    expect(calculatePageGapGeometry(100, 20, 30, 16, Number.NaN)).toEqual({
      height: 166, separatorStart: 130, separatorEnd: 146,
    });
  });
});


describe("réserves physiques des en-têtes et pieds Writer", () => {
  it("utilise les hauteurs mesurées du papier au lieu des paddings CSS historiques", () => {
    expect(resolveWriterVerticalPageReserves("124px", "108px", "96px", "96px")).toEqual({
      top: 124,
      bottom: 108,
    });
  });

  it("conserve des réserves différentes pour un en-tête ou un pied multilignes", () => {
    expect(resolveWriterVerticalPageReserves("152.5px", "96px", "80px", "80px")).toEqual({
      top: 152.5,
      bottom: 96,
    });
  });

  it("retombe sur les paddings du papier si les réserves dynamiques ne sont pas encore mesurées", () => {
    expect(resolveWriterVerticalPageReserves("", "", "92px", "104px")).toEqual({
      top: 92,
      bottom: 104,
    });
  });

  it("ne réduit jamais la réserve du pied sous le padding réel de la feuille", () => {
    expect(resolveWriterVerticalPageReserves("77px", "77px", "94px", "94px")).toEqual({
      top: 94,
      bottom: 94,
    });
  });

  it("neutralise les valeurs invalides sans supprimer les marges physiques", () => {
    expect(resolveWriterVerticalPageReserves("-4px", "NaN", "88px", "102px")).toEqual({
      top: 88,
      bottom: 102,
    });
  });
});


describe("association des feuilles structurelles aux pages visuelles", () => {
  it("fait suivre les pages structurelles après les coupures automatiques précédentes", () => {
    const entries = [
      { kind: "page" as const },
      { kind: "break" as const, page: 2 },
      { kind: "break" as const, page: 3 },
      { kind: "page" as const },
      { kind: "break" as const, page: 5 },
      { kind: "page" as const },
    ];
    expect([...resolveWriterStructuralPageIndicesInOrder(entries, 8).entries()]).toEqual([
      [0, 0], [1, 3], [2, 5],
    ]);
  });

  it("borne les pages structurelles à la dernière page visuelle disponible", () => {
    expect([...resolveWriterStructuralPageIndicesInOrder([
      { kind: "page" }, { kind: "break", page: 9 }, { kind: "page" },
    ], 4).values()]).toEqual([0, 3]);
  });

  it("retourne une association vide pour un nombre de pages invalide", () => {
    expect(resolveWriterStructuralPageIndicesInOrder([{ kind: "page" }], 0).size).toBe(0);
  });
});

describe("association géométrique des notes aux feuilles physiques", () => {
  it("place les notes sur la page qui contient leur appel, même avec des hauteurs variables", () => {
    expect(resolveWriterFootnotePageIndexFromGeometry(1250, 100, 1, [
      { top: 0, height: 1000 },
      { top: 1020, height: 900 },
      { top: 1940, height: 1100 },
    ])).toBe(1);
    expect(resolveWriterFootnotePageIndexFromGeometry(1200, 100, 0.5, [
      { top: 0, height: 1000 },
      { top: 1020, height: 900 },
      { top: 1940, height: 1100 },
    ])).toBe(2);
  });

  it("laisse le calcul structurel décider lorsqu'un appel tombe dans l'interstice", () => {
    expect(resolveWriterFootnotePageIndexFromGeometry(1115, 100, 1, [
      { top: 0, height: 1000 },
      { top: 1020, height: 900 },
    ])).toBeNull();
  });

  it("ne rabat jamais une ancre hors du papier sur la première ou la dernière feuille", () => {
    const pages = [
      { top: 0, height: 1000 },
      { top: 1020, height: 900 },
    ];
    expect(resolveWriterFootnotePageIndexFromGeometry(90, 100, 1, pages)).toBeNull();
    expect(resolveWriterFootnotePageIndexFromGeometry(2100, 100, 1, pages)).toBeNull();
  });

  it("refuse les mesures invalides pour laisser le calcul structurel prendre le relais", () => {
    expect(resolveWriterFootnotePageIndexFromGeometry(Number.NaN, 0, 1, [{ top: 0, height: 1000 }])).toBeNull();
    expect(resolveWriterFootnotePageIndexFromGeometry(10, 0, 0, [{ top: 0, height: 1000 }])).toBeNull();
  });
});

describe("association des notes de bas de page aux feuilles", () => {
  it("associe chaque note à sa page après les coupures automatiques", () => {
    const pages = resolveWriterFootnotePageIndicesInOrder([
      { kind: "page" },
      { kind: "footnote", number: 1, inPage: true },
      { kind: "break", page: 2 },
      { kind: "footnote", number: 2, inPage: true },
      { kind: "break", page: 3 },
      { kind: "footnote", number: 3, inPage: true },
    ], 3);
    expect([...pages.entries()]).toEqual([[1, 0], [2, 1], [3, 2]]);
  });

  it("reprend la bonne page après un saut vers une nouvelle feuille structurelle", () => {
    const pages = resolveWriterFootnotePageIndicesInOrder([
      { kind: "page" },
      { kind: "break", page: 2 },
      { kind: "page" },
      { kind: "footnote", number: 4, inPage: true },
    ], 4);
    expect(pages.get(4)).toBe(2);
  });

  it("borne les notes à la dernière page et ignore les références hors feuille", () => {
    const pages = resolveWriterFootnotePageIndicesInOrder([
      { kind: "footnote", number: 5, inPage: false },
      { kind: "page" },
      { kind: "break", page: 99 },
      { kind: "footnote", number: 6, inPage: true },
    ], 3);
    expect([...pages.entries()]).toEqual([[5, 0], [6, 2]]);
    expect(resolveWriterFootnotePageIndicesInOrder([{ kind: "page" }], 0).size).toBe(0);
  });
});

describe("réserve physique des notes de bas de page", () => {
  it("ne réduit pas le texte lorsque les notes restent entièrement dans la marge basse", () => {
    expect(calculateWriterNoteOverlapReserve(900, 940, 1, 10)).toBe(0);
  });

  it("réserve uniquement le chevauchement mesuré à l’échelle réelle du papier", () => {
    expect(calculateWriterNoteOverlapReserve(900, 860, 0.5, 10)).toBe(30);
  });

  it("neutralise les mesures invalides et les échelles impossibles", () => {
    expect(calculateWriterNoteOverlapReserve(Number.NaN, 860, 1)).toBe(0);
    expect(calculateWriterNoteOverlapReserve(900, 860, 0)).toBe(0);
  });
});

describe("limite réelle des pages visuelles pour les notes", () => {
  it("utilise le marqueur de la page suivante au lieu du bas de la feuille structurelle", () => {
    expect(resolveWriterVisualPageContentBottom(2400, [
      { nextPage: 2, top: 700, remaining: 120, scale: 0.75 },
      { nextPage: 3, top: 1800, remaining: 90, scale: 0.75 },
    ], 2)).toBe(790);
  });

  it("retombe sur le bas structurel quand aucun marqueur ne correspond", () => {
    expect(resolveWriterVisualPageContentBottom(1123, [
      { nextPage: 3, top: 700, remaining: 120, scale: 1 },
    ], 2)).toBe(1123);
  });

  it("ignore les mesures invalides sans fabriquer une limite", () => {
    expect(resolveWriterVisualPageContentBottom(1123, [
      { nextPage: 2, top: 700, remaining: Number.NaN, scale: 1 },
    ], 2)).toBe(1123);
    expect(resolveWriterVisualPageContentBottom(Number.NaN, [], 2)).toBe(0);
  });
});


describe("sauts manuels entre feuilles structurelles Writer", () => {
  const page = (children: Array<{ type: string; size?: number }>) => ({
    childCount: children.length,
    child: (index: number) => {
      const item = children[index]!;
      return { type: { name: item.type }, content: { size: item.size ?? 1 } };
    },
  });

  it("reconnaît le saut manuel final même si le plugin ajoute un paragraphe vide", () => {
    expect(writerPageEndsWithExplicitBreak(page([
      { type: "paragraph", size: 7 },
      { type: "pageBreak" },
      { type: "paragraph", size: 0 },
    ]))).toBe(true);
  });

  it("ne confond pas un paragraphe vide final ordinaire avec un saut manuel", () => {
    expect(writerPageEndsWithExplicitBreak(page([
      { type: "paragraph", size: 7 },
      { type: "paragraph", size: 0 },
    ]))).toBe(false);
  });

  it("ignore une feuille composée uniquement de paragraphes vides", () => {
    expect(writerPageEndsWithExplicitBreak(page([
      { type: "paragraph", size: 0 },
      { type: "paragraph", size: 0 },
    ]))).toBe(false);
  });

  it("ne compte pas deux fois une feuille structurelle après un saut déjà compté", () => {
    expect(shouldCountStructuralPageAfterPrevious(1, false)).toBe(true);
    expect(shouldCountStructuralPageAfterPrevious(1, true)).toBe(false);
    expect(shouldCountStructuralPageAfterPrevious(0, false)).toBe(false);
  });
});

describe("coupures automatiques aux frontières de mots ProseMirror", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
      hardBreak: { inline: true, group: "inline", atom: true },
      pageBreak: { group: "block", atom: true },
    },
    marks: { strong: {} },
  });

  it("préserve une page vide explicitement demandée même sans texte après le saut", () => {
    const pageBreak = schema.nodes.pageBreak!.create();
    const emptyParagraph = schema.nodes.paragraph!.create();
    const doc = schema.nodes.doc!.create(null, [pageBreak, emptyParagraph]);
    const afterBreak = pageBreak.nodeSize;
    expect(hasWriterContentAfterPageBreak(doc, afterBreak)).toBe(false);
    expect(hasWriterContentAfterPageBreak(doc, afterBreak, true)).toBe(true);
  });

  it("reconnaît normalement le contenu réel après un saut", () => {
    const pageBreak = schema.nodes.pageBreak!.create();
    const paragraph = schema.nodes.paragraph!.create(null, schema.text("Suite du document"));
    const doc = schema.nodes.doc!.create(null, [pageBreak, paragraph]);
    expect(hasWriterContentAfterPageBreak(doc, pageBreak.nodeSize)).toBe(true);
  });

  it("recule au début du mot suivant sans couper son contenu", () => {
    const paragraph = schema.nodes.paragraph!.create(null, schema.text("Premier mot suivant"));
    expect(findWriterWordBoundary(paragraph, 10)).toBe(8);
    expect(findWriterWordBoundary(paragraph, 8)).toBe(8);
  });

  it("conserve les positions à travers plusieurs nœuds marqués", () => {
    const paragraph = schema.nodes.paragraph!.create(null, [
      schema.text("Premier "),
      schema.text("mot", [schema.marks["strong"]!.create()]),
      schema.text(" suivant"),
    ]);
    expect(findWriterWordBoundary(paragraph, 10)).toBe(8);
  });

  it("ne fabrique pas de coupure au milieu du premier mot", () => {
    const paragraph = schema.nodes.paragraph!.create(null, schema.text("Anticonstitutionnellement"));
    expect(findWriterWordBoundary(paragraph, 12)).toBeNull();
  });

  it("garde la coupure sur un mot entier, mais autorise un graphème sûr pour un jeton trop long", () => {
    const longToken = schema.nodes.paragraph!.create(null, schema.text("Anticonstitutionnellement"));
    expect(findWriterTextBoundary(longToken, 12)).toBe(12);
  });

  it("ne coupe pas une paire de substitution emoji au milieu", () => {
    const paragraph = schema.nodes.paragraph!.create(null, schema.text("A🙂B"));
    expect(findWriterTextBoundary(paragraph, 2)).toBe(1);
    expect(findWriterTextBoundary(paragraph, 3)).toBe(3);
  });

  it("préserve les frontières de graphèmes combinés", () => {
    const paragraph = schema.nodes.paragraph!.create(null, schema.text("CaféXYZ"));
    expect(findWriterTextBoundary(paragraph, 4)).toBe(3);
    expect(findWriterTextBoundary(paragraph, 5)).toBe(5);
  });

  it("reconnaît un saut de ligne explicite comme frontière sûre", () => {
    const paragraph = schema.nodes.paragraph!.create(null, [
      schema.text("Première ligne"),
      schema.nodes.hardBreak!.create(),
      schema.text("Deuxième ligne"),
    ]);
    expect(findWriterWordBoundary(paragraph, 15)).toBe(15);
  });
});


describe("recherche de coupure verticale de secours", () => {
  it("retrouve la dernière position mesurable avant la limite quand les sondages DOM échouent", () => {
    const tops = new Map([[11, 100], [12, 100], [13, 120], [14, 120], [15, 140], [16, 140]]);
    const result = findWriterTextPositionByVerticalBoundary(
      7,
      10,
      125,
      position => tops.get(position) ?? null,
      position => position > 10 && position < 17,
    );
    expect(result).toBe(14);
  });

  it("refuse une limite située avant la première ligne du paragraphe", () => {
    const result = findWriterTextPositionByVerticalBoundary(
      7,
      10,
      90,
      position => 100 + (position - 11) * 20,
      () => true,
    );
    expect(result).toBeNull();
  });

  it("ne retourne jamais une position rejetée par le textblock", () => {
    const result = findWriterTextPositionByVerticalBoundary(
      7,
      10,
      125,
      position => 100 + (position - 11) * 5,
      position => position < 13,
    );
    expect(result).toBe(12);
  });
});


describe("découpage structurel prudent des lignes de tableau", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "text*", group: "block" },
      text: { group: "inline" },
      table: { content: "tableRow+" , group: "block" },
      tableRow: { content: "(tableCell | tableHeader)+", attrs: { rowHeight: { default: null }, rowHeightRule: { default: "atLeast" } } },
      tableCell: { content: "block+", attrs: { colspan: { default: 1 }, rowspan: { default: 1 }, backgroundColor: { default: null }, borderColor: { default: null } } },
      tableHeader: { content: "block+", attrs: { colspan: { default: 1 }, rowspan: { default: 1 }, backgroundColor: { default: null }, borderColor: { default: null } } },
    },
  });

  it("répartit les blocs de toutes les cellules et préserve les attributs", () => {
    const paragraph = (value: string) => schema.nodes.paragraph!.create(null, schema.text(value));
    const row = schema.nodes.tableRow!.create({ rowHeight: null }, [
      schema.nodes.tableCell!.create({ colspan: 2, backgroundColor: "#fff", borderColor: "#123456" }, [paragraph("A1"), paragraph("A2")]),
      schema.nodes.tableHeader!.create({ backgroundColor: "#eee" }, [paragraph("B1"), paragraph("B2")]),
    ]);
    const result = splitWriterTableRowAtBlockBoundary(row, 1);
    expect(result).not.toBeNull();
    expect(result?.[0].child(0).attrs).toMatchObject({ colspan: 2, backgroundColor: "#fff", borderColor: "#123456" });
    expect(result?.[1].child(1).type.name).toBe("tableHeader");
    expect(result?.[0].child(0).child(0).textContent).toBe("A1");
    expect(result?.[1].child(0).child(0).textContent).toBe("A2");
  });

  it("fractionne une rangée avec des frontières propres à chaque cellule", () => {
    const paragraph = (value: string) => schema.nodes.paragraph!.create(null, schema.text(value));
    const row = schema.nodes.tableRow!.create({ rowHeight: null }, [
      schema.nodes.tableCell!.create({ colspan: 2, backgroundColor: "#fff", borderColor: "#123456" }, [
        paragraph("A1"), paragraph("A2"),
      ]),
      schema.nodes.tableHeader!.create({ backgroundColor: "#eee" }, [
        paragraph("B1"), paragraph("B2"), paragraph("B3"),
      ]),
    ]);

    const result = splitWriterTableRowAtCellBlockBoundaries(row, [1, 2]);
    expect(result).not.toBeNull();
    expect(result?.[0].child(0).textContent).toBe("A1");
    expect(result?.[1].child(0).textContent).toBe("A2");
    expect(result?.[0].child(1).textContent).toBe("B1B2");
    expect(result?.[1].child(1).textContent).toBe("B3");
    expect(result?.[0].child(0).attrs).toMatchObject({ colspan: 2, backgroundColor: "#fff", borderColor: "#123456" });
    expect(result?.[1].child(1).type.name).toBe("tableHeader");
    expect(result?.[1].child(1).attrs).toMatchObject({ backgroundColor: "#eee" });
    expect(result?.[0].child(0).textContent.concat(result?.[1].child(0).textContent)).toBe(row.child(0).textContent);
    expect(result?.[0].child(1).textContent.concat(result?.[1].child(1).textContent)).toBe(row.child(1).textContent);
  });

  it("refuse une frontière absente dans une cellule au lieu de perdre son contenu", () => {
    const paragraph = (value: string) => schema.nodes.paragraph!.create(null, schema.text(value));
    const row = schema.nodes.tableRow!.create(null, [
      schema.nodes.tableCell!.create(null, [paragraph("A1")]),
      schema.nodes.tableCell!.create(null, [paragraph("B1"), paragraph("B2")]),
    ]);
    expect(splitWriterTableRowAtCellBlockBoundaries(row, [1, 1])).toBeNull();
    expect(splitWriterTableRowAtCellBlockBoundaries(row, [1])).toBeNull();
    expect(splitWriterTableRowAtCellBlockBoundaries(row, [1, 2])).toBeNull();
  });

  it("refuse les fusions verticales et les hauteurs de ligne Word imposées", () => {
    const paragraph = (value: string) => schema.nodes.paragraph!.create(null, schema.text(value));
    const verticalMerge = schema.nodes.tableRow!.create(null, [
      schema.nodes.tableCell!.create({ rowspan: 2 }, [paragraph("A1"), paragraph("A2")]),
    ]);
    const fixedHeight = schema.nodes.tableRow!.create({ rowHeight: 40, rowHeightRule: "exact" }, [
      schema.nodes.tableCell!.create(null, [paragraph("B1"), paragraph("B2")]),
    ]);
    expect(splitWriterTableRowAtBlockBoundary(verticalMerge, 1)).toBeNull();
    expect(splitWriterTableRowAtBlockBoundary(fixedHeight, 1)).toBeNull();
  });
});


describe("planification des coupures mesurées par cellule", () => {
  it("choisit la dernière frontière de blocs tenant dans la hauteur disponible pour chaque cellule", () => {
    expect(findWriterTableRowBlockBoundaries([
      [24, 28, 30, 26],
      [18, 22, 24, 20, 16],
    ], 52)).toEqual([2, 2]);
  });

  it("accepte des frontières différentes selon les hauteurs réelles des cellules", () => {
    expect(findWriterTableRowBlockBoundaries([
      [20, 20, 20, 20],
      [12, 12, 12, 12, 12],
    ], 36)).toEqual([1, 3]);
  });

  it("refuse les cellules sans frontière intérieure sûre et les mesures invalides", () => {
    expect(findWriterTableRowBlockBoundaries([[40]], 20)).toBeNull();
    expect(findWriterTableRowBlockBoundaries([[10, 20]], 5)).toBeNull();
    expect(findWriterTableRowBlockBoundaries([[10, Number.NaN, 20]], 30)).toBeNull();
    expect(findWriterTableRowBlockBoundaries([[10, 20]], 0)).toBeNull();
  });
});
