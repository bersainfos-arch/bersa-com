import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { pageGeometry } from "./writer-layout";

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

          const gapWidget = (pos: number, rest: number, page: number, inline: boolean) => Decoration.widget(
            pos,
            () => {
              const el = document.createElement(inline ? "span" : "div");
              el.className = "auto-page-gap";
              el.style.setProperty("height", `${rest + padding * 2 + 16}px`, "important");
              el.style.setProperty("--gap-rest", `${rest}px`);
              el.setAttribute("contenteditable", "false");
              el.dataset["nextPage"] = String(page);
              return el;
            },
            { side: -1, key: `page-break-${pos}-${Math.round(rest)}` }
          );
          let padding = 40;

          const measure = () => {
            if (running || view.isDestroyed) return;
            if (view.composing) { schedule(); return; }
            running = true;

            const dom = view.dom;
            const desk = dom.closest<HTMLElement>(".home-paper-desk");
            const scrollTop = desk?.scrollTop ?? 0;
            // Mesure sur la mise en page sans séparateurs, pour que les hauteurs restent exactes
            view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty));
            const style = getComputedStyle(dom);
            padding = parseFloat(style.paddingTop) || 40;
            const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4 || 20;
            const width = dom.clientWidth || 794;
            const paper = dom.closest<HTMLElement>(".home-paper-desk");
            const format = (["A4", "A5", "B5", "Letter", "A3", "Legal"] as const).find(value => paper?.classList.contains(`format-${value}`)) ?? "A4";
            const pageHeight = pageGeometry(width, !!paper?.classList.contains("orientation-Paysage"), format).height;
            const usable = Math.max(120, pageHeight - padding * 2 - (Number(dom.dataset["noteReserve"]) || 0));

            const decos: Decoration[] = [];
            let used = 0;
            let number = 1;

            view.state.doc.forEach((node, pos) => {
              const element = view.nodeDOM(pos);
              if (!(element instanceof HTMLElement)) return;
              const height = element.offsetHeight + parseFloat(getComputedStyle(element).marginBottom || "0");

              if (node.type.name === "pageBreak") {
                const rest = Math.max(0, pageHeight - padding * 2 - used);
                element.style.setProperty("height", `${rest + padding * 2 + 16}px`, "important");
                element.style.setProperty("--gap-rest", `${rest}px`);
                element.classList.add("writer-explicit-gap");
                used = 0;
                number++;
                return;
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
                      decos.push(gapWidget(hit.pos, Math.max(0, pageHeight - padding * 2 - used - placed), number, true));
                      consumed += placed;
                      used = 0;
                      if (placed === 0) consumed += lineHeight;
                      continue;
                    }
                  }
                }
                if (used > 0 && consumed === 0) {
                  number++;
                  decos.push(gapWidget(pos, Math.max(0, pageHeight - padding * 2 - used), number, false));
                  used = 0;
                  continue;
                }
                break;
              }
              used += Math.max(0, height - consumed);
            });

            view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(view.state.doc, decos)));
            if (desk) desk.scrollTop = scrollTop;
            dom.dataset["pages"] = String(number);
            dom.style.setProperty("min-height", `${number * pageHeight + (number - 1) * 16}px`, "important");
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
