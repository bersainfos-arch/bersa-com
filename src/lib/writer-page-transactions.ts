import type { EditorState } from "@tiptap/pm/state";
import { Selection, TextSelection, type Transaction } from "@tiptap/pm/state";

/**
 * Déplace un bloc complet vers la fin de la feuille immédiatement suivante.
 *
 * Primitive expérimentale de réagencement : elle ne mesure pas les pages et
 * n'est pas branchée à HomeEditor. Elle ne déplace que des blocs de premier
 * niveau et refuse les sélections qui traversent partiellement le bloc.
 * Le déplacement est une transaction unique, annulable par l'historique.
 */
export function moveWriterBlockToNextPage(
  state: EditorState,
  blockPos: number,
): Transaction | null {
  if (!Number.isInteger(blockPos) || blockPos < 0 || blockPos >= state.doc.content.size) {
    return null;
  }

  const $pos = state.doc.resolve(blockPos);
  if ($pos.depth < 1 || $pos.parent.type.name !== "writerPage") return null;

  const pageDepth = $pos.depth;
  const page = $pos.node(pageDepth);
  const block = $pos.nodeAfter;
  if (!block || block.isText || block.type.name === "writerPage") return null;

  const pagePos = $pos.before(pageDepth);
  const pageContentStart = pagePos + 1;
  let expectedBlockPos = pageContentStart;
  let foundBlock = false;
  page.forEach(child => {
    if (expectedBlockPos === blockPos) foundBlock = true;
    expectedBlockPos += child.nodeSize;
  });
  if (!foundBlock) return null;

  const blockEnd = blockPos + block.nodeSize;
  if (blockEnd > pagePos + page.nodeSize - 1) return null;

  const nextPagePos = pagePos + page.nodeSize;
  const nextPage = state.doc.nodeAt(nextPagePos);
  if (!nextPage || nextPage.type.name !== "writerPage") return null;

  const selection = state.selection;
  const selectionTouchesBlock = selection.empty
    ? selection.from >= blockPos && selection.from <= blockEnd
    : selection.to > blockPos && selection.from < blockEnd;
  const selectionInsideBlock = selection.anchor >= blockPos &&
    selection.anchor <= blockEnd &&
    selection.head >= blockPos &&
    selection.head <= blockEnd;
  if (selectionTouchesBlock && !selectionInsideBlock) return null;

  const transaction = state.tr.delete(blockPos, blockEnd);
  const mappedNextPagePos = transaction.mapping.map(nextPagePos, -1);
  const mappedNextPage = transaction.doc.nodeAt(mappedNextPagePos);
  if (!mappedNextPage || mappedNextPage.type.name !== "writerPage") return null;

  const destinationEnd = mappedNextPagePos + mappedNextPage.nodeSize - 1;
  const trailingEditableParagraph = mappedNextPage.lastChild?.type.name === "paragraph"
    && mappedNextPage.lastChild.content.size === 0
    ? mappedNextPage.lastChild.nodeSize
    : 0;
  // Insérer avant la zone finale éditable afin qu’elle reste toujours le dernier bloc.
  const insertionPos = destinationEnd - trailingEditableParagraph;
  transaction.insert(insertionPos, block);

  if (selectionInsideBlock) {
    // Retrouver la position réelle du bloc après insertion au lieu de
    // supposer que le point d'insertion correspond à son offset final.
    let movedBlockPos: number | null = null;
    transaction.doc.descendants((node, position) => {
      if (node === block) {
        movedBlockPos = position;
        return false;
      }
      return movedBlockPos === null;
    });
    if (movedBlockPos === null) return null;

    const mapMovedPosition = (position: number) =>
      movedBlockPos! + (position - blockPos);
    const anchor = mapMovedPosition(selection.anchor);
    const head = mapMovedPosition(selection.head);
    if (selection instanceof TextSelection) {
      transaction.setSelection(TextSelection.create(transaction.doc, anchor, head));
    } else {
      transaction.setSelection(Selection.near(transaction.doc.resolve(anchor)));
    }
  } else {
    transaction.setSelection(selection.map(transaction.doc, transaction.mapping));
  }

  transaction.setMeta("writerPageMove", true);
  return transaction;
}
