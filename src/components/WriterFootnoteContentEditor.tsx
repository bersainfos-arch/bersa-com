import { useEffect, useRef } from "react";
import type { Editor } from "@tiptap/react";
import { DOMParser as ProseMirrorDOMParser, DOMSerializer } from "@tiptap/pm/model";
import type { FootnoteItem } from "@/lib/footnotes";
import { isFootnoteRichContentComplete, preserveFootnoteParagraphAttributes, updateFootnoteContent } from "@/lib/footnotes";

type Props = {
  editor: Editor;
  item: FootnoteItem;
  label: string;
  className?: string;
};

function contentFromPlainText(value: string): Array<Record<string, unknown>> {
  return value.split(/\r?\n/).map(text => ({
    type: "paragraph",
    content: text ? [{ type: "text", text }] : [],
  }));
}

/** Sérialise les blocs d'une note dans une feuille Writer valide.
 * Le document racine Writer attend des nœuds writerPage : un doc temporaire
 * contenant directement des paragraphes échoue et force le rendu texte brut.
 */
export function serializeFootnoteContent(
  editor: Editor,
  content: Array<Record<string, unknown>>,
): Node {
  const pageType = editor.schema.nodes["writerPage"];
  if (!pageType) throw new Error("Le schéma Writer ne contient pas de feuille writerPage.");
  const blocks = content.map(item => editor.schema.nodeFromJSON(item));
  const page = pageType.create(null, blocks);
  return DOMSerializer.fromSchema(editor.schema).serializeFragment(page.content);
}

/** Parse les blocs d'une note comme une tranche indépendante.
 * Le document Writer racine n'accepte que writerPage+ : parse() sur un div
 * de paragraphes crée donc un doc invalide et peut supprimer tout le texte.
 * parseSlice() respecte le schéma des blocs sans imposer cette racine.
 */
export function parseFootnoteContent(
  editor: Editor,
  root: HTMLElement,
  previousContent: Array<Record<string, unknown>>,
): { note: string; content: Array<Record<string, unknown>> } {
  const parsed = ProseMirrorDOMParser.fromSchema(editor.schema).parseSlice(root);
  const parsedContent = parsed.content.toJSON() as Array<Record<string, unknown>>;
  const content = preserveFootnoteParagraphAttributes(parsedContent, previousContent);
  const note = parsed.content.textBetween(0, parsed.content.size, "\n");
  return { note, content };
}

/** Zone d’édition utilisant le schéma Writer pour conserver les marques et liens des notes. */
export function WriterFootnoteContentEditor({ editor, item, label, className = "" }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lastRenderedKey = useRef("");
  const content = Array.isArray(item.noteContent) && item.noteContent.length
    ? item.noteContent as Array<Record<string, unknown>>
    : contentFromPlainText(item.note);
  const contentKey = JSON.stringify({ note: item.note, content });

  useEffect(() => {
    const root = rootRef.current;
    if (!root || lastRenderedKey.current === contentKey) return;
    try {
      const fragment = serializeFootnoteContent(editor, content);
      // Certains DOCX livrent un contenu riche techniquement sérialisable mais
      // vide en texte (structures incompatibles ou blocs non reconnus). Ne jamais
      // laisser une note importée invisible : le texte OOXML extrait reste la
      // source de repli fiable, découpée en paragraphes sans HTML interprétable.
      if (item.note.trim() && !isFootnoteRichContentComplete(fragment.textContent || "", item.note)) {
        const paragraphs = item.note.split(/\r?\n/).map(line => {
          const paragraph = document.createElement("p");
          paragraph.textContent = line;
          return paragraph;
        });
        root.replaceChildren(...paragraphs);
      } else {
        root.replaceChildren(fragment);
      }
      lastRenderedKey.current = contentKey;
    } catch {
      // Même en cas d'échec du schéma riche, afficher le texte importé.
      root.replaceChildren(...item.note.split(/\r?\n/).map(line => {
        const paragraph = document.createElement("p");
        paragraph.textContent = line;
        return paragraph;
      }));
      lastRenderedKey.current = contentKey;
    }
  }, [editor, contentKey, item.note, content]);

  const handleInput = () => {
    const root = rootRef.current;
    if (!root) return;
    try {
      // La racine du schéma Writer exige writerPage+ : parse() jetterait
      // les paragraphes de note comme nœuds orphelins. parseSlice() les conserve.
      const parsed = parseFootnoteContent(editor, root, content);
      lastRenderedKey.current = JSON.stringify(parsed);
      updateFootnoteContent(editor, item.pos, parsed.note, parsed.content);
    } catch {
      // Garder la dernière note valide si le DOM est temporairement incomplet.
    }
  };

  return (
    <div
      ref={rootRef}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      data-fn-input={item.id || String(item.number)}
      className={`writer-footnote-content min-w-0 flex-1 whitespace-pre-wrap break-words bg-transparent outline-none ${className}`}
      onInput={handleInput}
    >
      {/* Texte de secours rendu dès le premier affichage : le contenu des notes
          ne dépend plus du délai d'un effet React pour apparaître sur la feuille.
          Après montage, le rendu riche remplace ce texte s'il est complet. */}
      {item.note.split(/\r?\n/).map((line, index) => (
        <p key={index}>{line || "\u00a0"}</p>
      ))}
    </div>
  );
}
