import { Node, mergeAttributes, type DOMOutputSpec } from "@tiptap/core";

export const WRITER_SHAPE_NAMES = [
  "Rectangle", "Rectangle arrondi", "Carré", "Cercle", "Ovale", "Triangle",
  "Losange", "Pentagone", "Hexagone", "Étoile", "Cœur", "Bulle", "Flèche",
  "Double flèche", "Flèche vers le haut", "Ligne",
] as const;
export type WriterShapeName = typeof WRITER_SHAPE_NAMES[number];

const paths: Record<WriterShapeName, DOMOutputSpec> = {
  "Rectangle": ["rect", { x: 4, y: 4, width: 152, height: 92 }],
  "Rectangle arrondi": ["rect", { x: 4, y: 4, width: 152, height: 92, rx: 16 }],
  "Carré": ["rect", { x: 34, y: 4, width: 92, height: 92 }],
  "Cercle": ["ellipse", { cx: 80, cy: 50, rx: 46, ry: 46 }],
  "Ovale": ["ellipse", { cx: 80, cy: 50, rx: 74, ry: 42 }],
  "Triangle": ["path", { d: "M80 6 154 94H6Z" }],
  "Losange": ["path", { d: "M80 4 156 50 80 96 4 50Z" }],
  "Pentagone": ["path", { d: "M80 4 154 38 126 96H34L6 38Z" }],
  "Hexagone": ["path", { d: "M32 4H128L156 50 128 96H32L4 50Z" }],
  "Étoile": ["path", { d: "m80 4 18 30 34-2-18 29 12 32-46-16-46 16 12-32L28 32l34 2Z" }],
  "Cœur": ["path", { d: "M80 92 18 42C-2 12 38-6 58 16l22 22 22-22c20-22 60-4 40 26Z" }],
  "Bulle": ["path", { d: "M8 8H152V76H72L42 96V76H8Z" }],
  "Flèche": ["path", { d: "M6 50h120M100 20l40 30-40 30" }],
  "Double flèche": ["path", { d: "M8 50h144M34 24 8 50l26 26M126 24l26 26-26 26" }],
  "Flèche vers le haut": ["path", { d: "M80 94V16M50 46 80 16l30 30" }],
  "Ligne": ["path", { d: "M4 50h152" }],
};

export function writerShapeSvg(attrs: Record<string, unknown> = {}) {
  const name = WRITER_SHAPE_NAMES.includes(attrs["shape"] as WriterShapeName) ? attrs["shape"] as WriterShapeName : "Rectangle";
  const width = Math.max(24, Math.min(1200, Number(attrs["width"]) || 240));
  const height = Math.max(24, Math.min(1200, Number(attrs["height"]) || 150));
  const fill = typeof attrs["fill"] === "string" && /^#[0-9a-f]{6}$/i.test(attrs["fill"]) ? attrs["fill"] : "none";
  const stroke = typeof attrs["stroke"] === "string" && /^#[0-9a-f]{6}$/i.test(attrs["stroke"]) ? attrs["stroke"] : "#1e3a8a";
  const strokeWidth = Math.max(1, Math.min(24, Number(attrs["strokeWidth"]) || 4));
  const [tag, raw] = paths[name] as [string, Record<string, string | number>];
  const geometry = Object.entries(raw).map(([key, value]) => `${key}="${String(value)}"`).join(" ");
  const line = tag === "path" && ["Flèche", "Double flèche", "Flèche vers le haut", "Ligne"].includes(name);
  return { name, width, height, fill: line ? "none" : fill, stroke, strokeWidth, markup: `<${tag} ${geometry} fill="${line ? "none" : fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>` };
}

/** Forme vectorielle native : un véritable nœud atomique dans le document ProseMirror. */
export const WriterShape = Node.create({
  name: "writerShape",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      shape: { default: "Rectangle", parseHTML: el => el.getAttribute("data-bersa-shape") || "Rectangle", renderHTML: a => ({ "data-bersa-shape": String(a["shape"] || "Rectangle") }) },
      width: { default: 240, parseHTML: el => Number(el.getAttribute("width")) || 240, renderHTML: a => ({ width: String(a["width"] || 240) }) },
      height: { default: 150, parseHTML: el => Number(el.getAttribute("height")) || 150, renderHTML: a => ({ height: String(a["height"] || 150) }) },
      fill: { default: "none", parseHTML: el => el.getAttribute("data-bersa-fill") || "none", renderHTML: a => ({ "data-bersa-fill": String(a["fill"] || "none") }) },
      stroke: { default: "#1e3a8a", parseHTML: el => el.getAttribute("data-bersa-stroke") || "#1e3a8a", renderHTML: a => ({ "data-bersa-stroke": String(a["stroke"] || "#1e3a8a") }) },
      strokeWidth: { default: 4, parseHTML: el => Number(el.getAttribute("data-bersa-stroke-width")) || 4, renderHTML: a => ({ "data-bersa-stroke-width": String(a["strokeWidth"] || 4) }) },
    };
  },
  parseHTML() { return [{ tag: "svg[data-bersa-vector-shape]" }]; },
  renderHTML({ node, HTMLAttributes }) {
    const shape = writerShapeSvg(node.attrs as Record<string, unknown>);
    return ["svg", mergeAttributes(HTMLAttributes, {
      xmlns: "http://www.w3.org/2000/svg",
      "data-bersa-vector-shape": "true",
      "aria-label": shape.name,
      viewBox: "0 0 160 100",
      preserveAspectRatio: "none",
      class: "writer-vector-shape",
      style: `display:block;width:min(100%, ${shape.width}px);height:auto;aspect-ratio:${shape.width}/${shape.height};overflow:visible;`,
    }), ["g", {}, ["path", { d: shape.name === "Rectangle" ? "M4 4H156V96H4Z" : shape.name === "Rectangle arrondi" ? "M20 4H140Q156 4 156 20V80Q156 96 140 96H20Q4 96 4 80V20Q4 4 20 4Z" : shape.name === "Carré" ? "M34 4H126V96H34Z" : shape.name === "Cercle" ? "M126 50A46 46 0 1 1 34 50A46 46 0 1 1 126 50" : shape.name === "Ovale" ? "M154 50A74 42 0 1 1 6 50A74 42 0 1 1 154 50" : shape.name === "Triangle" ? "M80 6 154 94H6Z" : shape.name === "Losange" ? "M80 4 156 50 80 96 4 50Z" : shape.name === "Pentagone" ? "M80 4 154 38 126 96H34L6 38Z" : shape.name === "Hexagone" ? "M32 4H128L156 50 128 96H32L4 50Z" : shape.name === "Étoile" ? "m80 4 18 30 34-2-18 29 12 32-46-16-46 16 12-32L28 32l34 2Z" : shape.name === "Cœur" ? "M80 92 18 42C-2 12 38-6 58 16l22 22 22-22c20-22 60-4 40 26Z" : shape.name === "Bulle" ? "M8 8H152V76H72L42 96V76H8Z" : shape.name === "Flèche" ? "M6 50h120M100 20l40 30-40 30" : shape.name === "Double flèche" ? "M8 50h144M34 24 8 50l26 26M126 24l26 26-26 26" : shape.name === "Flèche vers le haut" ? "M80 94V16M50 46 80 16l30 30" : "M4 50h152", fill: shape.fill, stroke: shape.stroke, "stroke-width": shape.strokeWidth, "stroke-linecap": "round", "stroke-linejoin": "round" }])];
  },
});
