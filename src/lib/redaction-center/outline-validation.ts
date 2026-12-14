/**
 * Vérifie la présence des intitulés du plan validé comme véritables titres,
 * et non comme simples mentions dans les paragraphes.
 */
export function normalizeOutlineHeading(value: string): string {
  return value
    .replace(/^\\s{0,3}#{1,6}\\s*/, '')
    .replace(/^\\s*>\\s*/, '')
    .replace(/^\\s*(?:[-+*•·▪●◦]\\s+)+/, '')
    .replace(/\\*{1,3}|_{1,3}|~{2}|\x60/g, '')
    .replace(/^\\s*(?:(?:[IVXLCDM]+|\\d+(?:\\.\\d+)*)[.)-]?|[A-H][.)])\\s+/i, '')
    .replace(/[.:;]+\\s*$/, '')
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function missingOutlineHeadings(outline: string, content: string, sectionTitle: string): string[] {
  const expected = outline.split('\\n')
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => normalizeOutlineHeading(line) !== normalizeOutlineHeading(sectionTitle))
    // L'organisation du travail est volontairement rédigée en prose sans titre visible.
    .filter(line => !/^(?:VIII|8)[.)]\\s*Organisation du travail$/i.test(line))
    .filter(line => normalizeOutlineHeading(line).length >= 5);

  // Seules les lignes autonomes peuvent valider un intitulé. Les marqueurs
  // Markdown et les numérotations sont neutralisés sans lire le corps des paragraphes.
  const actualLines = content.split('\\n').map(line => line.trim()).filter(Boolean);
  let lastPosition = -1;
  const missing: string[] = [];
  for (const title of expected) {
    const wanted = normalizeOutlineHeading(title);
    const position = actualLines.findIndex((line, index) =>
      index > lastPosition && normalizeOutlineHeading(line) === wanted
    );
    if (position < 0) missing.push(title);
    else lastPosition = position;
  }
  return missing;
}
