import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { pageGeometry, WRITER_PAGE_GAP } from "./writer-layout";

/** Hauteur réellement disponible après les marges haut/bas et les notes réservées. */
export function usablePageContentHeight(pageHeight: number, topPadding: number, bottomPadding: number, noteReserve = 0) {
  const page = Number.isFinite(pageHeight) ? Math.max(0, pageHeight) : 0;
  const top = Number.isFinite(topPadding) ? Math.max(0, topPadding) : 0;
  const bottom = Number.isFinite(bottomPadding) ? Math.max(0, bottomPadding) : 0;
  const notes = Number.isFinite(noteReserve) ? Math.max(0, noteReserve) : 0;
  return Math.max(1, page - top - bottom - notes);
}

/** Hauteur à ajouter après le texte pour que la prochaine zone de saisie commence exactement sur la feuille suivante. */
export function pageBreakGapHeight(rest: number, topPadding: number, bottomPadding: number, noteReserve = 0, separator = WRITER_PAGE_GAP) {
  const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  return safe(rest) + safe(topPadding) + safe(bottomPadding) + safe(noteReserve) + safe(separator);
}

/** Calcule les coupures entre lignes sans jamais couper une ligne de tableau. */
export function calculateTableRowBreaks(rowHeights: number[], usableHeight: number, initialUsed = 0) {
  const limit = Number.isFinite(usableHeight) && usableHeight > 0 ? usableHeight : 1;
  let used = Number.isFinite(initialUsed) ? Math.max(0, initialUsed) : 0;
  const breaks: Array<{ index: number; usedBefore: number }> = [];
  rowHeights.forEach((rawHeight, index) => {
    const height = Number.isFinite(rawHeight) ? Math.max(0, rawHeight) : 0;
    if (used > 0 && used + height > limit) {
      breaks.push({ index, usedBefore: used });
      used = 0;
    }
    used += height;
  });
  return { breaks, used };
}

export const AutoPages = Extension.create({
  name: "autoPages",
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>("autoPages");
    return [
      new Plugin({
        key,
        state: {
          init: () => DecorationSet.empty,
          // Conserve les séparations existantes pendant la frappe au lieu de tout détruire
          apply: (tr, previous) => tr.getMeta(key) ?? previous.map(tr.mapping, tr.doc),
        },
        props: { decorations: (state) => key.getState(state) },
        view(view) {
          let timer: ReturnType<typeof setTimeout>;
          let running = false;

          const gapWidget = (pos: number, rest: number, page: number, inline: boolean, tableColumns?: number) => Decoration.widget(
            pos,
            () => {
              const el = tableColumns
                ? document.createElement("tr")
                : document.createElement(inline ? "span" : "div");
              el.className = tableColumns ? "auto-page-gap auto-table-page-gap" : "auto-page-gap";
              const gapHeight = pageBreakGapHeight(rest, topPadding, bottomPadding, noteReserve);
              el.style.height = `${gapHeight}px`;
              el.style.setProperty("--writer-gap-height", `${gapHeight}px`);
              el.style.setProperty("--gap-rest", `${rest}px`);
              el.style.setProperty("--gap-bottom-padding", `${bottomPadding + noteReserve}px`);
              if (tableColumns && el instanceof HTMLTableRowElement) {
                const cell = el.insertCell();
                cell.colSpan = tableColumns;
                cell.setAttribute("aria-hidden", "true");
                cell.style.height = `${gapHeight}px`;
                cell.style.padding = "0";
                cell.style.border = "0";
                cell.style.fontSize = "0";
                cell.style.lineHeight = "0";
              }
              el.setAttribute("contenteditable", "false");
              el.dataset["nextPage"] = String(page);
              return el;
            },
            { side: -1, key: `page-break-${pos}-${Math.round(rest)}` }
          );
          let topPadding = 40;
          let bottomPadding = 40;
          let noteReserve = 0;

          const measure = () => {
            if (running || view.isDestroyed) return;
            if (view.composing) { schedule(); return; }
            running = true;

            const dom = view.dom;
            const desk = dom.closest<HTMLElement>(".writer-paper-desk");
            const scrollTop = desk?.scrollTop ?? 0;
            // Mesure sur la mise en page sans séparateurs, pour que les hauteurs restent exactes
            view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty));
            // Lire les marges sur la feuille elle-même, jamais sur le conteneur ProseMirror.
            // Toutes les coupures suivantes réutilisent ainsi le même gabarit physique.
            const paper = dom.closest<HTMLElement>(".writer-paper-desk");
            const format = (["A4", "A5", "B5", "Letter", "A3", "Legal"] as const).find(value => paper?.classList.contains(`format-${value}`)) ?? "A4";
            const defaultWidth = dom.querySelector<HTMLElement>(".writer-page-node")?.offsetWidth || dom.clientWidth || 794;
            const defaultHeight = pageGeometry(defaultWidth, !!paper?.classList.contains("orientation-Paysage"), format).height;
            noteReserve = Math.max(0, Number(dom.dataset["noteReserve"]) || 0);
            const lineHeightFallback = 20;

            const decos: Decoration[] = [];
            let number = 1;

            let pageIndex = 0;
            view.state.doc.forEach((page, pagePos) => {
              if (page.type.name !== "writerPage") return;
              const pageElement = dom.querySelectorAll<HTMLElement>(":scope > .writer-page-node")[pageIndex]
                ?? view.nodeDOM(pagePos) as HTMLElement | null
                ?? dom.querySelector<HTMLElement>(".writer-page-node");
              const style = getComputedStyle(pageElement || dom);
              topPadding = Number.isFinite(parseFloat(style.paddingTop)) ? Math.max(0, parseFloat(style.paddingTop)) : 40;
              bottomPadding = Number.isFinite(parseFloat(style.paddingBottom)) ? Math.max(0, parseFloat(style.paddingBottom)) : topPadding;
              const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4 || lineHeightFallback;
              // Une feuille importée peut avoir ses propres dimensions (PDF ou section Word).
              // Sinon, le format choisi dans la barre Writer reste la référence.
              const width = pageElement?.offsetWidth || defaultWidth;
              const explicitHeight = Number(pageElement?.dataset["pageHeight"])
                || parseFloat(pageElement?.style.getPropertyValue("--writer-page-height") || "0");
              const pageHeight = explicitHeight > 0 ? explicitHeight : pageGeometry(width, !!paper?.classList.contains("orientation-Paysage"), format).height || defaultHeight;
              const usable = usablePageContentHeight(pageHeight, topPadding, bottomPadding, noteReserve);
              let used = 0;
              if (pageIndex > 0) {
                // Chaque writerPage est déjà une feuille physique avec sa propre
                // hauteur minimale et ses marges. Ajouter ici un auto-page-gap
                // au début de la feuille suivante double l'espace blanc en haut
                // de cette page (et décale son texte). Les séparateurs automatiques
                // restent réservés aux coupures à l'intérieur d'une même feuille.
                number++;
                used = 0;
              }
              pageIndex++;
              page.forEach((node, offset) => {
              const pos = pagePos + 1 + offset;
              const element = view.nodeDOM(pos);
              if (!(element instanceof HTMLElement)) return;
              const height = element.offsetHeight + parseFloat(getComputedStyle(element).marginBottom || "0");

              if (node.type.name === "pageBreak") {
                const rest = Math.max(0, usable - used);
                const gapHeight = pageBreakGapHeight(rest, topPadding, bottomPadding, noteReserve);
                element.style.height = `${gapHeight}px`;
                element.style.setProperty("--writer-gap-height", `${gapHeight}px`);
                element.style.setProperty("--gap-rest", `${rest}px`);
                element.classList.add("writer-explicit-gap");
                used = 0;
                number++;
                return;
              }

              if (node.type.name === "table") {
                const rowEntries: Array<{ pos: number; height: number }> = [];
                const tableRect = element.getBoundingClientRect();
                const tableScale = tableRect.width / (element.offsetWidth || 1) || 1;
                const tableStyle = getComputedStyle(element);
                const marginTop = parseFloat(tableStyle.marginTop) || 0;
                const marginBottom = parseFloat(tableStyle.marginBottom) || 0;
                node.forEach((row, rowOffset, rowIndex) => {
                  const rowPos = pos + 1 + rowOffset;
                  const rowDom = view.nodeDOM(rowPos);
                  if (!(rowDom instanceof HTMLElement)) return;
                  let rowHeight = rowDom.offsetHeight * tableScale;
                  if (rowIndex === 0) rowHeight += marginTop;
                  if (rowIndex === node.childCount - 1) rowHeight += marginBottom;
                  rowEntries.push({ pos: rowPos, height: rowHeight });
                });
                if (rowEntries.length === node.childCount) {
                  const rowLayout = calculateTableRowBreaks(rowEntries.map(row => row.height), usable, used);
                  const columns = Math.max(1, ...Array.from({ length: node.childCount }, (_, index) => {
                    const row = node.child(index);
                    let count = 0;
                    row.forEach(cell => { count += Math.max(1, Number(cell.attrs["colspan"]) || 1); });
                    return count;
                  }));
                  rowLayout.breaks.forEach(point => {
                    number++;
                    const row = rowEntries[point.index];
                    if (row) decos.push(gapWidget(row.pos, Math.max(0, usable - point.usedBefore), number, false, columns));
                  });
                  used = rowLayout.used;
                  return;
                }
              }

              const rect = element.getBoundingClientRect();
              const scale = rect.width / (element.offsetWidth || 1) || 1;
              let consumed = 0;
              let guard = 0;
              // Le texte remplit chaque page jusqu'en bas : un paragraphe trop long continue sur la page suivante
              while (used + height - consumed > usable && guard++ < 60) {
                const avail = usable - used;
                if (node.isTextblock && node.content.size > 0 && (avail >= lineHeight * 1.5 || consumed > 0)) {
                  const hit = view.posAtCoords({ left: rect.left + 2 * scale, top: rect.top + (consumed + avail) * scale - 1 });
                  const inside = hit && hit.pos > pos + 1 && hit.pos < pos + node.nodeSize - 1;
                  if (inside) {
                    const lineTop = (view.coordsAtPos(hit.pos, 1).top - rect.top) / scale;
                    const placed = Math.max(0, lineTop - consumed);
                    if (placed > 0 || consumed > 0) {
                      number++;
                      decos.push(gapWidget(hit.pos, Math.max(0, usable - used - placed), number, true));
                      consumed += placed;
                      used = 0;
                      if (placed === 0) consumed += lineHeight;
                      continue;
                    }
                  }
                }
                if (used > 0 && consumed === 0) {
                  number++;
                  decos.push(gapWidget(pos, Math.max(0, usable - used), number, false));
                  used = 0;
                  continue;
                }
                break;
              }
              used += Math.max(0, height - consumed);
              });
            });

            view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(view.state.doc, decos)));
            if (desk) desk.scrollTop = scrollTop;
            dom.dataset["pages"] = String(number);
            dom.style.setProperty("min-height", `${defaultHeight}px`);
            running = false;
          };

          const schedule = () => {
            clearTimeout(timer);
            timer = setTimeout(measure, 300);
          };

          // Mesure uniquement sur redimensionnement de la fenêtre, sans boucle récursive
          window.addEventListener("resize", schedule);
          view.dom.addEventListener("writer-layout-change", schedule);
          schedule();

          return {
            update: (v, old) => {
              if (!old.doc.eq(v.state.doc)) schedule();
            },
            destroy: () => {
              clearTimeout(timer);
              window.removeEventListener("resize", schedule);
              view.dom.removeEventListener("writer-layout-change", schedule);
            },
          };
        },
      }),
    ];
  },
});
