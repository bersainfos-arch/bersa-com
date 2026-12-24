import { Mark, mergeAttributes } from "@tiptap/core";

/** Marques de caractères avancées conservées dans le document Writer. */
export const WriterCharacterFormat = Mark.create({
  name: "writerCharacterFormat",
  inclusive: true,
  addAttributes() {
    return {
      smallCaps: { default: false, parseHTML: element => (element as HTMLElement).style.fontVariant === "small-caps" },
      doubleStrike: { default: false, parseHTML: element => (element as HTMLElement).style.textDecorationStyle === "double" },
      letterSpacing: { default: null, parseHTML: element => (element as HTMLElement).style.letterSpacing || null },
    };
  },
  parseHTML() {
    return [
      { tag: 'span[style*="font-variant"]' },
      { tag: 'span[style*="letter-spacing"]' },
      { tag: 'span[style*="text-decoration-style"]' },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    const styles: string[] = [];
    if (HTMLAttributes["smallCaps"]) styles.push("font-variant:small-caps");
    if (HTMLAttributes["doubleStrike"]) styles.push("text-decoration-line:line-through", "text-decoration-style:double");
    const spacing = String(HTMLAttributes["letterSpacing"] || "");
    if (/^(?:0|0\.5|1|2)px$/.test(spacing)) styles.push(`letter-spacing:${spacing}`);
    const { smallCaps: _smallCaps, doubleStrike: _doubleStrike, letterSpacing: _letterSpacing, ...rest } = HTMLAttributes;
    return ["span", mergeAttributes(rest, styles.length ? { style: styles.join(";") } : {}), 0];
  },
});
