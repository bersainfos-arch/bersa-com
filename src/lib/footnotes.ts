import { Node } from "@tiptap/core";
import type { Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";

export type FootnoteNumberFormat = "arabic" | "roman" | "letters";
export type FootnoteSeparatorStyle = "solid" | "dotted" | "double" | "none";

/** Préserve les attributs propres à chaque paragraphe lors de l'édition DOM d'une note. */
export function preserveFootnoteParagraphAttributes(
  parsedContent: Array<Record<string, unknown>>,
  previousContent: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const lastPrevious = previousContent[previousContent.length - 1];
  return parsedContent.map((paragraph, index) => {
    const previous = previousContent[index] ?? lastPrevious;
    const previousAttrs = previous?.["attrs"] && typeof previous["attrs"] === "object" && !Array.isArray(previous["attrs"])
      ? previous["attrs"] as Record<string, unknown>
      : {};
    const parsedAttrs = paragraph["attrs"] && typeof paragraph["attrs"] === "object" && !Array.isArray(paragraph["attrs"])
      ? paragraph["attrs"] as Record<string, unknown>
      : {};
    return { ...paragraph, attrs: { ...previousAttrs, ...parsedAttrs } };
  });
}

export function formatFootnoteNumber(value: number, format: FootnoteNumberFormat = "arabic"): string {
  const rawNumber = Number(value);
  const number = Number.isFinite(rawNumber) ? Math.max(1, Math.floor(rawNumber)) : 1;
  if (format === "roman") {
    // Au-delà de la plage romaine classique, conserver un numéro unique.
    if (number > 3999) return String(number);
    let remaining = number;
    const values: Array<[number, string]> = [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]];
    let result = "";
    for (const [amount, numeral] of values) while (remaining >= amount) { result += numeral; remaining -= amount; }
    return result.toLowerCase();
  }
  if (format === "letters") {
    let remaining = number;
    let result = "";
    while (remaining > 0) {
      remaining -= 1;
      result = String.fromCharCode(97 + (remaining % 26)) + result;
      remaining = Math.floor(remaining / 26);
    }
    return result;
  }
  return String(number);
}

/**
 * Note de bas de page : référence inline et note éditable dans la zone de pied de page.
 * Le format, le point de départ et le séparateur sont enregistrés dans les attributs.
 */
export const Footnote = Node.create({
  name: "footnote",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      footnoteId: { default: "", parseHTML: element => { const id = element.getAttribute("data-fn-id") || ""; return id && id !== element.getAttribute("data-fn-num") ? id : ""; } },
      docxId: { default: 0, parseHTML: element => Number(element.getAttribute("data-fn-docx-id")) || 0 },
      note: { default: "", parseHTML: element => element.getAttribute("data-note") || "" },
      noteContent: { default: null, parseHTML: element => { const raw = element.getAttribute("data-note-content"); if (!raw) return null; try { const value = JSON.parse(raw); return Array.isArray(value) ? value : null; } catch { return null; } } },
      number: { default: 0, parseHTML: element => Number(element.getAttribute("data-fn-num")) || 0 },
      numberFormat: { default: "arabic", parseHTML: element => element.getAttribute("data-fn-format") || "arabic" },
      startAt: { default: 1, parseHTML: element => Number(element.getAttribute("data-fn-start")) || 1 },
      separatorStyle: { default: "solid", parseHTML: element => element.getAttribute("data-fn-separator") || "solid" },
    };
  },

  parseHTML() {
    return [{ tag: "sup.footnote-ref" }];
  },

  renderHTML({ node }) {
    const num = Number(node.attrs["number"]) || 1;
    const display = formatFootnoteNumber(num, node.attrs["numberFormat"] as FootnoteNumberFormat);
    return [
      "sup",
      {
        class: "footnote-ref",
        id: `fnref-${node.attrs["footnoteId"] || num}`,
        "data-fn-id": node.attrs["footnoteId"] || null,
        "data-fn-docx-id": node.attrs["docxId"] || null,
        "data-fn-num": num,
        "data-fn-format": node.attrs["numberFormat"],
        "data-fn-start": node.attrs["startAt"],
        "data-fn-separator": node.attrs["separatorStyle"],
        "data-note": node.attrs["note"],
        "data-note-content": node.attrs["noteContent"] ? JSON.stringify(node.attrs["noteContent"]) : null,
        title: `${node.attrs["note"]} (Cliquer pour voir la note)`,
      },
      [
        "a",
        {
          href: `#fn-${node.attrs["footnoteId"] || num}`,
          class: "footnote-link",
          "aria-label": `Aller à la note de bas de page ${display}`,
        },
        display,
      ],
    ];
  },
});

/**
 * Note de fin : référence inline Word, conservée séparément des notes de bas de page.
 * Le contenu structuré reste dans les attributs pour permettre la sauvegarde et le réexport.
 */
export const Endnote = Node.create({
  name: "endnote",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      number: { default: 0, parseHTML: element => Number(element.getAttribute("data-en-num")) || 0 },
      referenceId: { default: "", parseHTML: element => element.querySelector("a")?.getAttribute("id") || element.getAttribute("id") || "" },
      note: { default: "", parseHTML: element => element.getAttribute("data-en-note") || "" },
      noteContent: { default: null, parseHTML: element => {
        const raw = element.getAttribute("data-en-content");
        if (!raw) return null;
        try { const value = JSON.parse(raw); return Array.isArray(value) ? value : null; } catch { return null; }
      } },
    };
  },
  parseHTML() { return [{ tag: "sup.endnote-ref" }]; },
  renderHTML({ node }) {
    const number = Math.max(1, Number(node.attrs["number"]) || 1);
    return ["sup", {
      class: "endnote-ref",
      "data-en-num": number,
      "data-en-note": node.attrs["note"],
      "data-en-content": node.attrs["noteContent"] ? JSON.stringify(node.attrs["noteContent"]) : null,
    }, ["a", {
      href: `#endnote-${number}`,
      class: "endnote-link",
      ...(node.attrs["referenceId"] ? { id: node.attrs["referenceId"] } : {}),
      "aria-label": `Aller à la note de fin ${number}`,
    }, String(number)]];
  },
});

export interface FootnoteItem {
  id?: string;
  number: number;
  displayNumber: string;
  note: string;
  noteContent?: unknown[] | null;
  pos: number;
  separatorStyle: FootnoteSeparatorStyle;
}

/** Renvoie les notes dans l'ordre d'apparition du document. */
export function collectFootnotes(editor: Editor): FootnoteItem[] {
  const items: FootnoteItem[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "footnote") {
      const number = Number(node.attrs["number"]) || items.length + 1;
      const format = node.attrs["numberFormat"] as FootnoteNumberFormat;
      items.push({
        ...(node.attrs["footnoteId"] ? { id: String(node.attrs["footnoteId"]) } : {}),
        number,
        displayNumber: formatFootnoteNumber(number, format),
        note: node.attrs["note"] as string,
        noteContent: Array.isArray(node.attrs["noteContent"]) ? node.attrs["noteContent"] : null,
        pos,
        separatorStyle: (node.attrs["separatorStyle"] || "solid") as FootnoteSeparatorStyle,
      });
    }
    return true;
  });
  return items;
}

/** Réécrit les numéros en conservant le point de départ choisi. */
export function renumberFootnotes(editor: Editor) {
  const items = collectFootnotes(editor);
  if (!items.length) return;
  const first = editor.state.doc.nodeAt(items[0]!.pos);
  const startAt = Math.max(1, Number(first?.attrs["startAt"]) || 1);
  let dirty = false;
  const tr = editor.state.tr;
  items.forEach((item, index) => {
    const node = editor.state.doc.nodeAt(item.pos);
    const number = startAt + index;
    if (node && (node.attrs["number"] !== number || !node.attrs["numberFormat"] || !node.attrs["separatorStyle"])) {
      tr.setNodeMarkup(item.pos, undefined, { ...node.attrs, number, startAt, numberFormat: node.attrs["numberFormat"] || "arabic", separatorStyle: node.attrs["separatorStyle"] || "solid" });
      dirty = true;
    }
  });
  if (dirty) editor.view.dispatch(tr.setMeta("addToHistory", false));
}

/** Modifie le style de numérotation, son point de départ et le séparateur de toutes les notes. */
export function applyFootnoteOptions(
  editor: Editor,
  options: { numberFormat?: FootnoteNumberFormat; startAt?: number; separatorStyle?: FootnoteSeparatorStyle },
): boolean {
  const items = collectFootnotes(editor);
  if (!items.length) return false;
  const first = editor.state.doc.nodeAt(items[0]!.pos);
  const startAt = Math.max(1, Math.min(999, Math.floor(Number(options.startAt ?? first?.attrs["startAt"] ?? 1) || 1)));
  // Isoler les réglages des insertions/suppressions précédentes dans l’historique.
  let transaction = closeHistory(editor.state.tr);
  items.forEach(item => {
    const node = editor.state.doc.nodeAt(item.pos);
    if (!node) return;
    transaction = transaction.setNodeMarkup(item.pos, undefined, {
      ...node.attrs,
      numberFormat: options.numberFormat ?? node.attrs["numberFormat"] ?? "arabic",
      startAt,
      separatorStyle: options.separatorStyle ?? node.attrs["separatorStyle"] ?? "solid",
      number: startAt + items.indexOf(item),
    });
  });
  if (transaction.docChanged) editor.view.dispatch(transaction);
  return true;
}

/** Insère une note de bas de page à la position du curseur. */
export function insertFootnote(editor: Editor, note: string) {
  const items = collectFootnotes(editor);
  const first = items.length ? editor.state.doc.nodeAt(items[0]!.pos) : null;
  const startAt = Math.max(1, Number(first?.attrs["startAt"]) || 1);
  const number = items.length ? items[items.length - 1]!.number + 1 : startAt;
  const footnoteId = `writer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  editor.chain().focus().insertContent({
    type: "footnote",
    attrs: {
      footnoteId,
      note,
      number,
      startAt,
      numberFormat: first?.attrs["numberFormat"] || "arabic",
      separatorStyle: first?.attrs["separatorStyle"] || "solid",
    },
  }).run();
  renumberFootnotes(editor);
}

/** Modifie le texte d'une note existante. */
export function updateFootnote(editor: Editor, pos: number, note: string) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "footnote") return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, note, noteContent: null });
  editor.view.dispatch(tr);
}

/** Met à jour une note à partir de son contenu riche éditable, sans aplatir ses marques. */
export function updateFootnoteContent(editor: Editor, pos: number, note: string, noteContent: unknown[]) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "footnote") return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    note,
    noteContent: Array.isArray(noteContent) && noteContent.length ? noteContent : null,
  });
  editor.view.dispatch(tr);
}

/** Supprime une note (l'appel de note dans le texte). */
export function deleteFootnote(editor: Editor, pos: number) {
  const node = editor.state.doc.nodeAt(pos);
  // Une position peut devenir obsolète après une autre édition : ne jamais
  // supprimer un paragraphe ou un autre nœud si la cible n'est plus une note.
  if (!node || node.type.name !== "footnote") return;
  const tr = editor.state.tr.delete(pos, pos + node.nodeSize);
  editor.view.dispatch(tr);
  renumberFootnotes(editor);
}

/** Vérifie que la représentation riche n'a perdu aucun caractère du texte OOXML.
 * Les retours et espaces peuvent varier entre Word et ProseMirror, mais le
 * contenu lexical de la note doit rester intégral avant de conserver le riche.
 */
export function isFootnoteRichContentComplete(richText: string, sourceText: string): boolean {
  const compact = (value: string) => value.replace(/[\s\u00a0\u200b\ufeff]+/g, "");
  const source = compact(sourceText);
  return !source || compact(richText) === source;
}


/** Résout un appel de note vers la note rendue dans la couche papier, hors du DOM ProseMirror. */
export function scrollToWriterFootnote(root: HTMLElement, href: string): boolean {
  if (!href.startsWith("#") || href.length < 2) return false;
  let id: string;
  try { id = decodeURIComponent(href.slice(1)); } catch { return false; }
  const target = Array.from(root.querySelectorAll<HTMLElement>("[id]")).find(element => element.id === id);
  if (!target) return false;
  target.scrollIntoView?.({ block: "center", behavior: "smooth" });
  return true;
}
