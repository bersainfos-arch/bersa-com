/**
 * Vérifie la présence des intitulés du plan validé comme véritables titres,
 * et non comme simples mentions dans les paragraphes.
 */
export function normalizeOutlineHeading(value: string): string {
  return value
    .replace(/^\s{0,3}#{1,6}\s*/, '')
    .replace(/^\s*>\s*/, '')
    .replace(/^\s*(?:[-+*•·▪●◦]\s+)+/, '')
    .replace(/[\\*_~]/g, '')
    .replace(/^\s*(?:(?:[IVXLCDM]+|\d+(?:\.\d+)*)[.)-]?|[A-H][.)])\s+/i, '')
    .replace(/[.:;]+\s*$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function missingOutlineHeadings(outline: string, content: string, sectionTitle: string): string[] {
  const expected = outline.split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => normalizeOutlineHeading(line) !== normalizeOutlineHeading(sectionTitle))
    // L'organisation du travail est volontairement rédigée en prose sans titre visible.
    .filter(line => !/^(?:VIII|8)[.)]\s*Organisation du travail$/i.test(line))
    .filter(line => normalizeOutlineHeading(line).length >= 5);

  // Seules les lignes autonomes peuvent valider un intitulé. Les marqueurs
  // Markdown et les numérotations sont neutralisés sans lire le corps des paragraphes.
  const actualLines = content.split('\n').map(line => line.trim()).filter(Boolean);
  const positions = expected.map(title => actualLines.findIndex(
    line => normalizeOutlineHeading(line) === normalizeOutlineHeading(title)
  ));
  const missing = new Set<string>();
  let lastPosition = -1;
  for (let index = 0; index < expected.length; index++) {
    const position = positions[index] ?? -1;
    if (position < 0) {
      missing.add(expected[index] ?? '');
      continue;
    }
    if (position <= lastPosition) missing.add(expected[index] ?? '');
    lastPosition = Math.max(lastPosition, position);
  }
  // Une inversion implique les deux titres concernés : les signaler ensemble
  // empêche le contrôle de masquer le titre déplacé en ne réparant que son voisin.
  for (let index = 0; index < positions.length - 1; index++) {
    const current = positions[index] ?? -1;
    const nextPosition = positions[index + 1] ?? -1;
    if (current >= 0 && nextPosition >= 0 && current > nextPosition) {
      missing.add(expected[index] ?? '');
      missing.add(expected[index + 1] ?? '');
    }
  }
  return expected.filter(title => missing.has(title));
}
