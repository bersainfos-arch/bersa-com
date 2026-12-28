import { Mark, mergeAttributes, type Editor } from "@tiptap/core";

/** Met à jour un attribut avancé sans effacer les autres formats du même passage. */
export function updateWriterCharacterFormat(editor: Editor, patch: Record<string, unknown>): boolean {
  const current = editor.getAttributes("writerCharacterFormat");
  return editor.chain().focus().setMark("writerCharacterFormat", { ...current, ...patch }).run();
}


/** Marques de caractères avancées conservées dans le document Writer. */
export const WriterCharacterFormat = Mark.create({
  name: "writerCharacterFormat",
  inclusive: true,
  addAttributes() {
    return {
      smallCaps: { default: false, parseHTML: element => (element as HTMLElement).style.fontVariant === "small-caps" },
      underline: { default: false, parseHTML: element => /(?:^|\s)underline(?:\s|$)/i.test((element.getAttribute("style") || "").match(/text-decoration(?:-line)?\s*:\s*([^;]+)/i)?.[1] || "") },
      strike: { default: false, parseHTML: element => /(?:^|\\s)line-through(?:\\s|$)/i.test((element.getAttribute("style") || "").match(/text-decoration(?:-line)?\\s*:\\s*([^;]+)/i)?.[1] || "") && (element as HTMLElement).style.textDecorationStyle !== "double" },
      doubleStrike: { default: false, parseHTML: element => (element as HTMLElement).style.textDecorationStyle === "double" },
      letterSpacing: { default: null, parseHTML: element => (element as HTMLElement).style.letterSpacing || null },
    };
  },
  parseHTML() {
    return [
      { tag: 'span[style*="font-variant"]' },
      { tag: 'span[style*="letter-spacing"]' },
      { tag: 'span[style*="text-decoration-line"]' },
      { tag: 'span[style*="text-decoration-style"]' },
      { tag: 'span[style*="text-decoration"]' },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    const styles: string[] = [];
    if (HTMLAttributes["smallCaps"]) styles.push("font-variant:small-caps");
    const decorations = [HTMLAttributes["underline"] ? "underline" : "", HTMLAttributes["strike"] || HTMLAttributes["doubleStrike"] ? "line-through" : ""].filter(Boolean);
    if (decorations.length) styles.push(`text-decoration-line:${decorations.join(" ")}`);
    if (HTMLAttributes["doubleStrike"]) styles.push("text-decoration-style:double");
    const spacing = String(HTMLAttributes["letterSpacing"] || "");
    if (/^(?:0|0\.5|1|2)px$/.test(spacing)) styles.push(`letter-spacing:${spacing}`);
    const { smallCaps: _smallCaps, underline: _underline, strike: _strike, doubleStrike: _doubleStrike, letterSpacing: _letterSpacing, ...rest } = HTMLAttributes;
    return ["span", mergeAttributes(rest, styles.length ? { style: styles.join(";") } : {}), 0];
  },
});
