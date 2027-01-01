/**
 * Pagination canonique expérimentale de BERSA Writer.
 *
 * Le module ne touche ni au document Tiptap ni au DOM : il transforme des
 * fragments déjà mesurés en pages déterministes. Un fragment correspond à une
 * ligne de paragraphe, une rangée de tableau ou un bloc indivisible.
 */
export type PaginationFragmentKind = "paragraph-line" | "table-row" | "footnote" | "block";

export type PaginationFragment = {
  /** Identifiant stable du bloc source (utile pour regrouper les lignes). */
  blockId: string;
  /** Positions ProseMirror, intervalle semi-ouvert [from, to). */
  from: number;
  to: number;
  /** Hauteur mesurée en pixels CSS, dans l'échelle logique du papier. */
  height: number;
  kind: PaginationFragmentKind;
  /** Force un début de page avant ce fragment (saut manuel). */
  breakBefore?: boolean;
  /** Force la page suivante après ce fragment sans créer de page vide finale. */
  breakAfter?: boolean;
  /** Ne pas séparer ce fragment du suivant s'ils tiennent ensemble. */
  keepWithNext?: boolean;
};

export type PageGeometry = import("./writer-viewport").WriterPageGeometry;

export type PaginationBlock = PaginationFragment;
export type PageSlice = {
  pageIndex: number;
  from: number;
  to: number;
  fragments: PaginationFragment[];
  usedHeight: number;
  overflow: boolean;
};

export type PaginationPage = {
  index: number;
  fragments: PaginationFragment[];
  usedHeight: number;
  overflow: boolean;
};

export type PaginationPlan = {
  pages: PaginationPage[];
  totalHeight: number;
  fragmentCount: number;
  sourceRange: { from: number; to: number } | null;
  geometry?: PageGeometry;
};

export type PaginationOptions = {
  pageHeight?: number;
  geometry?: PageGeometry;
  topInset?: number;
  bottomInset?: number;
  /** Tolérance de mesure pour éviter une page supplémentaire à cause des décimales. */
  epsilon?: number;
};

const finitePositive = (value: number, fallback: number) =>
  Number.isFinite(value) && value > 0 ? value : fallback;

/**
 * Place les fragments dans des pages fixes. Les fragments déjà découpés aux
 * limites de lignes/rangées sont indivisibles ; aucun caractère n'est recréé.
 * Un fragment plus haut que la zone imprimable reste entier et signale overflow.
 */
export function buildPaginationPlan(
  fragments: readonly PaginationFragment[],
  options: PaginationOptions,
): PaginationPlan {
  const pageHeight = finitePositive(options.geometry?.height ?? options.pageHeight ?? 1, 1);
  const topInset = Number.isFinite(options.geometry?.top)
    ? Math.max(0, options.geometry!.top)
    : Number.isFinite(options.topInset) ? Math.max(0, options.topInset ?? 0) : 0;
  const bottomInset = Number.isFinite(options.geometry?.bottom)
    ? Math.max(0, options.geometry!.bottom)
    : Number.isFinite(options.bottomInset) ? Math.max(0, options.bottomInset ?? 0) : 0;
  const measuredCapacity = options.geometry?.contentHeight ?? pageHeight - topInset - bottomInset;
  const capacity = finitePositive(measuredCapacity, Math.max(1, pageHeight - topInset - bottomInset));
  const epsilon = Number.isFinite(options.epsilon) ? Math.max(0, options.epsilon ?? 0.5) : 0.5;

  const pages: PaginationPage[] = [];
  let current: PaginationPage | undefined;
  let totalHeight = 0;

  const startPage = () => {
    current = { index: pages.length + 1, fragments: [], usedHeight: 0, overflow: false };
    pages.push(current);
  };

  const normalized = fragments.map((fragment) => ({
    ...fragment,
    height: Number.isFinite(fragment.height) ? Math.max(0, fragment.height) : 0,
  }));

  for (let index = 0; index < normalized.length; index++) {
    const fragment = normalized[index]!;
    const next = normalized[index + 1];
    // Une chaîne « conserver avec le suivant » doit être traitée comme un seul
    // groupe. Ne regarder que le bloc suivant pouvait laisser un titre seul
    // lorsque le sous-titre était lui-même lié au paragraphe qui suivait.
    let keepGroupHeight = fragment.height;
    let keepGroupEnd = index;
    while (normalized[keepGroupEnd]?.keepWithNext && !normalized[keepGroupEnd]?.breakAfter) {
      const following = normalized[keepGroupEnd + 1];
      if (!following || following.breakBefore) break;
      keepGroupEnd += 1;
      keepGroupHeight += following.height;
    }

    if (fragment.breakBefore && current?.fragments.length) current = undefined;
    if (!current) startPage();

    if (
      current!.fragments.length > 0 &&
      current!.usedHeight + fragment.height > capacity + epsilon
    ) {
      current = undefined;
      startPage();
    }

    // Un bloc lié au suivant est déplacé ensemble s'il tient sur une page vide.
    if (
      keepGroupEnd > index &&
      current!.fragments.length > 0 &&
      current!.usedHeight + keepGroupHeight > capacity + epsilon &&
      keepGroupHeight <= capacity + epsilon
    ) {
      current = undefined;
      startPage();
    }

    current!.fragments.push(fragment);
    current!.usedHeight += fragment.height;
    current!.overflow ||= fragment.height > capacity + epsilon;
    totalHeight += fragment.height;
    if (fragment.breakAfter && index < normalized.length - 1) current = undefined;
  }

  const sourceRange = normalized.reduce<{ from: number; to: number } | null>((range, fragment) => ({
    from: range ? Math.min(range.from, fragment.from) : fragment.from,
    to: range ? Math.max(range.to, fragment.to) : fragment.to,
  }), null);

  return {
    pages,
    totalHeight,
    fragmentCount: normalized.length,
    sourceRange,
    ...(options.geometry ? { geometry: options.geometry } : {}),
  };
}

/** Vérifie les invariants de couverture avant d'autoriser un rendu paginé. */
export function validatePaginationPlan(
  fragments: readonly PaginationFragment[],
  plan: PaginationPlan,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const flattened = plan.pages.flatMap((page) => page.fragments);

  if (flattened.length !== fragments.length) errors.push("fragment-count-mismatch");
  if (plan.fragmentCount !== fragments.length) errors.push("plan-fragment-count-mismatch");
  for (let index = 0; index < flattened.length; index++) {
    const actual = flattened[index]!;
    const expected = fragments[index];
    if (!expected || actual.blockId !== expected.blockId || actual.from !== expected.from || actual.to !== expected.to) {
      errors.push(`fragment-order-or-range-mismatch:${index}`);
      break;
    }
    // Le plan ne peut pas modifier la hauteur ou la nature du fragment mesuré :
    // sinon un rendu pourrait faire disparaître artificiellement un débordement.
    if (
      !Number.isFinite(actual.height) ||
      Math.abs(actual.height - (Number.isFinite(expected.height) ? Math.max(0, expected.height) : 0)) > 0.01 ||
      actual.kind !== expected.kind
    ) {
      errors.push(`fragment-measurement-mismatch:${index}`);
    }
    if (!Number.isInteger(actual.from) || !Number.isInteger(actual.to) || actual.from < 0 || actual.to <= actual.from) {
      errors.push(`invalid-source-range:${index}`);
    }
    if (index > 0) {
      const previous = flattened[index - 1]!;
      if (actual.from < previous.to) errors.push(`overlapping-source-range:${index}`);
      // Les lignes d'un même paragraphe doivent former une chaîne continue.
      // Les rangées d'un tableau sont des nœuds ProseMirror distincts : leurs
      // positions incluent les jetons structurels de fermeture/ouverture entre
      // rangées. Cet intervalle structurel est attendu et ne signifie pas une
      // perte de texte ; chaque rangée conserve néanmoins sa propre plage valide.
      const adjacentTableRows =
        actual.blockId === previous.blockId &&
        actual.kind === "table-row" &&
        previous.kind === "table-row";
      if (actual.blockId === previous.blockId && !adjacentTableRows && actual.from !== previous.to) {
        errors.push(`source-range-gap:${index}`);
      }
    }
  }

  const capacity = plan.geometry
    ? Math.max(1, Number.isFinite(plan.geometry.contentHeight)
      ? plan.geometry.contentHeight
      : plan.geometry.height - plan.geometry.top - plan.geometry.bottom)
    : Number.POSITIVE_INFINITY;
  const epsilon = 0.5;

  plan.pages.forEach((page, index) => {
    if (page.index !== index + 1) errors.push(`invalid-page-index:${index}`);
    if (page.fragments.length === 0) errors.push(`empty-page:${index + 1}`);
    if (!Number.isFinite(page.usedHeight) || page.usedHeight < 0) errors.push(`invalid-page-height:${index + 1}`);
    const measuredHeight = page.fragments.reduce((sum, fragment) => sum + (Number.isFinite(fragment.height) ? Math.max(0, fragment.height) : 0), 0);
    if (Math.abs(page.usedHeight - measuredHeight) > 0.01) errors.push(`page-height-mismatch:${index + 1}`);

    // Une feuille ne peut dépasser sa surface utile que lorsqu'un fragment
    // indivisible est lui-même plus haut que cette surface. Cela évite qu'une
    // erreur d'assemblage laisse plusieurs blocs déborder sans être signalés.
    const hasOversizedFragment = page.fragments.some(fragment =>
      Number.isFinite(fragment.height) && fragment.height > capacity + epsilon
    );
    if (page.overflow !== hasOversizedFragment) errors.push(`page-overflow-flag-mismatch:${index + 1}`);
    // Un bloc indivisible trop haut peut occuper seul une feuille. Sa présence
    // ne doit jamais masquer le débordement causé par d'autres fragments.
    if (
      page.usedHeight > capacity + epsilon &&
      (!hasOversizedFragment || page.fragments.length !== 1)
    ) {
      errors.push(`page-capacity-exceeded:${index + 1}`);
    }
  });

  const expectedHeight = fragments.reduce((sum, fragment) => sum + (Number.isFinite(fragment.height) ? Math.max(0, fragment.height) : 0), 0);
  if (Math.abs(plan.totalHeight - expectedHeight) > 0.01) errors.push("total-height-mismatch");

  return { valid: errors.length === 0, errors };
}

/** Projection stable du plan pour les composants d'aperçu et d'impression. */
export function toPageSlices(plan: PaginationPlan): PageSlice[] {
  return plan.pages.map((page) => ({
    pageIndex: page.index,
    from: page.fragments.length ? Math.min(...page.fragments.map((fragment) => fragment.from)) : 0,
    to: page.fragments.length ? Math.max(...page.fragments.map((fragment) => fragment.to)) : 0,
    fragments: page.fragments,
    usedHeight: page.usedHeight,
    overflow: page.overflow,
  }));
}
