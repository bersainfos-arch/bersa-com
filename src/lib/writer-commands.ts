import { Extension, type Editor } from "@tiptap/core";

/** Retrait réel de paragraphe (stocké dans le document, exporté avec lui). */
export const ParagraphIndent = Extension.create({
  name: "paragraphIndent",
  addGlobalAttributes() {
    return [{ types: ["paragraph", "heading"], attributes: {
      indent: {
        default: 0,
        parseHTML: el => Number(el.getAttribute("data-indent")) || 0,
        renderHTML: a => (a["indent"] ? { "data-indent": a["indent"], style: `margin-left:${a["indent"] * 1.25}cm` } : {}),
      },
      firstLineIndent: {
        default: 0,
        parseHTML: (el: HTMLElement) => Number.parseFloat(el.style.textIndent) || 0,
        renderHTML: (a: Record<string, unknown>) => Number(a["firstLineIndent"]) ? { style: "text-indent:" + Number(a["firstLineIndent"]) + "cm" } : {},
      },
      rightIndent: {
        default: 0,
        parseHTML: (el: HTMLElement) => Number.parseFloat(el.style.marginRight) || 0,
        renderHTML: (a: Record<string, unknown>) => Number(a["rightIndent"]) ? { style: "margin-right:" + Number(a["rightIndent"]) + "cm" } : {},
      },
    } }];
  },
});

/** Attribut natif du type de numérotation HTML (1, a, i, A, I) conservé dans ProseMirror. */
export const OrderedListStyle = Extension.create({
  name: "orderedListStyle",
  addGlobalAttributes() {
    return [{
      types: ["orderedList"],
      attributes: {
        writerListStyle: {
          default: "1",
          parseHTML: element => element.getAttribute("type") || "1",
          renderHTML: attributes => attributes["writerListStyle"] && attributes["writerListStyle"] !== "1"
            ? { type: attributes["writerListStyle"] }
            : {},
        },
      },
    }];
  },
});

/** Active/désactive une liste numérotée décimale, ou reconvertit une liste multiniveau en numérotation standard. */
export function toggleNumberedList(editor: Editor): boolean {
  if (editor.isActive("orderedList")) {
    const current = String(editor.getAttributes("orderedList")["writerListStyle"] || "1");
    if (current !== "1") return editor.chain().focus().updateAttributes("orderedList", { writerListStyle: "1" }).run();
  }
  return editor.chain().focus().toggleOrderedList().run();
}

/** Applique un style de numérotation utilisable dans une liste à plusieurs niveaux.
 * Les niveaux imbriqués restent pilotés séparément par sinkListItem/liftListItem. */
export function cycleMultilevelListStyle(editor: Editor): boolean {
  if (!editor.isActive("orderedList")) {
    const created = editor.chain().focus().toggleOrderedList().run();
    if (!created) return false;
    return editor.chain().focus().updateAttributes("orderedList", { writerListStyle: "a" }).run();
  }
  const current = String(editor.getAttributes("orderedList")["writerListStyle"] || "1");
  const next = current === "1" ? "a" : current === "a" ? "i" : "1";
  return editor.chain().focus().updateAttributes("orderedList", { writerListStyle: next }).run();
}

export function changeIndent(editor: Editor, delta: 1 | -1) {
  if (editor.isActive("listItem")) {
    return delta > 0 ? editor.chain().focus().sinkListItem("listItem").run() : editor.chain().focus().liftListItem("listItem").run();
  }
  const { from, to, $from } = editor.state.selection;
  const tr = editor.state.tr;
  const updated = new Set<number>();
  let changed = false;
  const apply = (node: { type: { name: string }; attrs: Record<string, unknown> }, pos: number) => {
    if (!["paragraph", "heading"].includes(node.type.name) || updated.has(pos)) return;
    updated.add(pos);
    const current = Number(node.attrs["indent"]) || 0;
    const next = Math.max(0, Math.min(8, current + delta));
    if (next === current) return;
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next });
    changed = true;
  };
  if (from === to) {
    if (["paragraph", "heading"].includes($from.parent.type.name)) apply($from.parent as never, $from.before());
  } else {
    editor.state.doc.nodesBetween(from, to, (node, pos) => apply(node as never, pos));
  }
  if (changed && tr.docChanged) editor.view.dispatch(tr);
  editor.commands.focus();
  return changed;
}

/** Positions des occurrences, y compris lorsque le texte traverse plusieurs marques. */
export function findTextMatches(editor: Editor, find: string): Array<{ from: number; to: number }> {
  if (!find) return [];
  const matches: Array<{ from: number; to: number }> = [];

  editor.state.doc.descendants((block, blockPos) => {
    if (!block.isTextblock) return;
    let runText = "";
    let runStart = -1;
    let runEnd = -1;

    const collectRun = () => {
      if (!runText) return;
      let offset = runText.indexOf(find);
      while (offset !== -1) {
        matches.push({ from: runStart + offset, to: runStart + offset + find.length });
        offset = runText.indexOf(find, offset + Math.max(1, find.length));
      }
      runText = "";
      runStart = -1;
      runEnd = -1;
    };

    block.descendants((child, childPos) => {
      if (!child.isText || !child.text) {
        if (child.isInline) collectRun();
        return;
      }
      const absoluteStart = blockPos + 1 + childPos;
      if (runEnd !== absoluteStart) collectRun();
      if (!runText) runStart = absoluteStart;
      runText += child.text;
      runEnd = absoluteStart + child.nodeSize;
    });
    collectRun();
  });

  return matches;
}

/** Remplace toutes les occurrences sans fusionner les blocs du document. */
export function replaceAllText(editor: Editor, find: string, replacement: string): number {
  const matches = findTextMatches(editor, find);
  if (!matches.length) return 0;
  const tr = editor.state.tr;
  for (const match of matches.reverse()) {
    if (replacement) tr.insertText(replacement, match.from, match.to);
    else tr.delete(match.from, match.to);
  }
  editor.view.dispatch(tr);
  return matches.length;
}
