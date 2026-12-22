import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export interface TextblockSplit {
  before: ProseMirrorNode;
  after: ProseMirrorNode;
  offset: number;
}

/**
 * Divise un bloc de texte à une position inline tout en conservant son type,
 * ses attributs et les marques des fragments inline.
 *
 * Fonction expérimentale pure : elle ne modifie aucun document et ne réalise
 * aucune pagination. Les nœuds inline atomiques ne peuvent pas être coupés.
 */
export function splitTextblockPreservingMarks(
  textblock: ProseMirrorNode,
  offset: number,
): TextblockSplit {
  if (!textblock.isTextblock) {
    throw new Error("Le nœud à diviser doit être un bloc de texte.");
  }

  if (!Number.isInteger(offset) || offset <= 0 || offset >= textblock.content.size) {
    throw new RangeError("La position de coupure doit être strictement à l'intérieur du bloc.");
  }

  let cursor = 0;
  textblock.forEach(child => {
    const next = cursor + child.nodeSize;
    if (offset > cursor && offset < next && !child.isText) {
      throw new RangeError("La coupure ne peut pas traverser un nœud inline atomique.");
    }
    if (child.isText && offset > cursor && offset < next) {
      const localOffset = offset - cursor;
      const previous = child.text?.charCodeAt(localOffset - 1) ?? 0;
      const current = child.text?.charCodeAt(localOffset) ?? 0;
      if (previous >= 0xd800 && previous <= 0xdbff && current >= 0xdc00 && current <= 0xdfff) {
        throw new RangeError("La coupure ne peut pas séparer les deux unités d'un caractère Unicode.");
      }
    }
    cursor = next;
  });

  return {
    before: textblock.copy(textblock.content.cut(0, offset)),
    after: textblock.copy(textblock.content.cut(offset)),
    offset,
  };
}


/**
 * Reconstitue un bloc logique à partir de deux fragments contigus.
 * Les fragments doivent partager exactement le même type, les mêmes
 * attributs et les mêmes marques de bloc ; le contenu inline est concaténé
 * sans aplatir les marques (gras, italique, liens, etc.).
 */
export function joinTextblockFragments(
  before: ProseMirrorNode,
  after: ProseMirrorNode,
): ProseMirrorNode {
  if (!before.isTextblock || !after.isTextblock || !before.sameMarkup(after)) {
    throw new Error("Les fragments doivent être des blocs de texte compatibles.");
  }

  return before.copy(before.content.append(after.content));
}
