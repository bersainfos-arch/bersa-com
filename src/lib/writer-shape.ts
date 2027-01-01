import { Node, mergeAttributes } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";

let writerShapeExportClipSequence = 0;

const PATHS: Record<string, string> = {
  Rectangle: "M4 4H156V96H4Z",
  "Rectangle arrondi": "M20 4H140Q156 4 156 20V80Q156 96 140 96H20Q4 96 4 80V20Q4 4 20 4Z",
  Carré: "M34 4H126V96H34Z",
  Cercle: "M126 50A46 46 0 1 1 34 50A46 46 0 1 1 126 50",
  Ovale: "M154 50A74 42 0 1 1 6 50A74 42 0 1 1 154 50",
  Triangle: "M80 6 154 94H6Z",
  Losange: "M80 4 156 50 80 96 4 50Z",
  Pentagone: "M80 4 154 38 126 96H34L6 38Z",
  Hexagone: "M32 4H128L156 50 128 96H32L4 50Z",
  Étoile: "m80 4 18 30 34-2-18 29 12 32-46-16-46 16 12-32L28 32l34 2Z",
  Cœur: "M80 92 18 42C-2 12 38-6 58 16l22 22 22-22c20-22 60-4 40 26Z",
  Bulle: "M8 8H152V76H72L42 96V76H8Z",
  Flèche: "M6 50H126L100 20 140 50 100 80Z",
  "Double flèche": "M8 50 32 18V38H128V18L152 50 128 82V62H32V82Z",
  "Flèche vers le haut": "M80 4 120 44H96V96H64V44H40Z",
  Ligne: "M4 50H156",
};

const polygonPath = (sides: number, rotation = -Math.PI / 2, rx = 48, ry = 44) =>
  Array.from({ length: sides }, (_, i) => {
    const angle = rotation + (Math.PI * 2 * i) / sides;
    return `${80 + Math.cos(angle) * rx} ${50 + Math.sin(angle) * ry}`;
  }).map((point, i) => `${i ? "L" : "M"}${point}`).join(" ") + "Z";

const starPath = (points: number, inner = 21, outer = 47, rotation = -Math.PI / 2) =>
  Array.from({ length: points * 2 }, (_, i) => {
    const radius = i % 2 ? inner : outer;
    const angle = rotation + (Math.PI * i) / points;
    return `${80 + Math.cos(angle) * radius} ${50 + Math.sin(angle) * radius}`;
  }).map((point, i) => `${i ? "L" : "M"}${point}`).join(" ") + "Z";

const rotatePath = (path: string, degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  const rotate = (x: number, y: number) => {
    const dx = x - 80, dy = y - 50;
    return [80 + dx * Math.cos(angle) - dy * Math.sin(angle), 50 + dx * Math.sin(angle) + dy * Math.cos(angle)];
  };
  return path.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_match, x, y) => {
    const rotated = rotate(Number(x), Number(y));
    const rx = rotated[0] ?? Number(x);
    const ry = rotated[1] ?? Number(y);
    return `${rx.toFixed(1)} ${ry.toFixed(1)}`;
  });
};

for (const [name, sides] of [
  ["Heptagone",7],["Octogone",8],["Ennéagone",9],["Décagone",10],["Dodécagone",12],
  ["Polygone à 13 côtés",13],["Polygone à 16 côtés",16],["Polygone à 20 côtés",20],
  ["Trapèze",4],["Parallélogramme",4],["Trapèze inversé",4],["Quadrilatère",4],
] as const) {
  PATHS[name] = name === "Trapèze" ? "M34 12H126L150 88H10Z"
    : name === "Parallélogramme" ? "M42 8H156L118 92H4Z"
    : name === "Trapèze inversé" ? "M10 12H150L126 88H34Z"
    : name === "Quadrilatère" ? "M24 10H146L126 90H8Z"
    : polygonPath(sides);
}

for (const [name, points, inner, outer] of [
  ["Étoile à 4 branches",4,9,48],["Étoile à 5 branches",5,23,48],["Étoile à 6 branches",6,25,48],
  ["Étoile à 7 branches",7,27,48],["Étoile à 8 branches",8,30,48],["Étoile à 10 branches",10,33,48],
  ["Étoile à 12 branches",12,35,48],["Étoile fine",8,39,48],["Étoile large",5,14,48],
  ["Étoile concave",6,17,48],["Étoile asymétrique",5,20,48],["Étoile éclat",12,12,48],
  ["Étoile double",8,24,48],["Étoile rayonnante",16,39,48],["Étoile à 5 pointes inclinée",5,23,48],
  ["Étoile à 8 pointes inclinée",8,28,48],
] as const) PATHS[name] = starPath(points, inner, outer, name.includes("inclinée") ? -Math.PI / 3 : -Math.PI / 2);

const arrow = "M8 36L108 36L108 12L152 50L108 88L108 64L8 64Z";
for (const [name, angle] of [
  ["Flèche vers la gauche",180],["Flèche vers le bas",90],["Flèche diagonale haut-droite",-35],
  ["Flèche diagonale bas-droite",35],["Flèche diagonale haut-gauche",-145],["Flèche diagonale bas-gauche",145],
  ["Flèche épaisse",0],["Flèche étroite",0],["Flèche longue",0],["Flèche courte",0],
  ["Flèche à deux pointes",0],["Flèche haut-bas",90],["Flèche quatre directions",0],
  ["Flèche coudée droite",0],["Flèche coudée gauche",180],["Flèche en U",0],
  ["Flèche circulaire",0],["Flèche de retour",180],["Flèche de progression",0],["Flèche de renvoi",90],
] as const) {
  if (name === "Flèche à deux pointes") PATHS[name] = "M8 50 34 20V40H126V20L152 50 126 80V60H34V80Z";
  else if (name === "Flèche haut-bas") PATHS[name] = "M80 4 110 34H92V66H110L80 96 50 66H68V34H50Z";
  else if (name === "Flèche quatre directions") PATHS[name] = "M80 4 104 28H90V42H104V28L128 50 104 72V58H90V72H104L80 96 56 72H70V58H56V72L32 50 56 28V42H70V28H56Z";
  else if (name === "Flèche coudée droite") PATHS[name] = "M12 18H132V70H104L144 92 156 50H148V4H12Z";
  else if (name === "Flèche coudée gauche") PATHS[name] = "M148 18H28V70H56L16 92 4 50H12V4H148Z";
  else if (name === "Flèche en U") PATHS[name] = "M20 10H52V62Q52 78 68 78H112V56L152 78 112 98V86H64Q20 86 20 62Z";
  else if (name === "Flèche circulaire") PATHS[name] = "M80 8A42 42 0 1 1 40 66L20 72 28 38 54 58 48 62A30 30 0 1 0 80 20Z";
  else if (name === "Flèche de retour") PATHS[name] = "M8 50 48 12V34H112Q152 34 152 70V82H120V70Q120 64 112 64H48V88Z";
  else if (name === "Flèche de progression") PATHS[name] = "M8 18H112V4L152 50 112 96V82H8Z";
  else if (name === "Flèche de renvoi") PATHS[name] = "M80 96 40 56H64V8H96V56H120Z";
  else if (name === "Flèche épaisse") PATHS[name] = "M4 28H104V4L156 50 104 96V72H4Z";
  else if (name === "Flèche étroite") PATHS[name] = "M4 44H126V28L156 50 126 72V56H4Z";
  else if (name === "Flèche longue") PATHS[name] = "M2 38H142V16L158 50 142 84V62H2Z";
  else if (name === "Flèche courte") PATHS[name] = "M42 36H104V12L150 50 104 88V64H42Z";
  else PATHS[name] = rotatePath(arrow, angle);
}

for (const [name, path] of [
  ["Bulle rectangulaire","M8 8H152V72H70L42 96V72H8Z"],
  ["Bulle rectangulaire arrondie","M24 8H136Q152 8 152 24V66Q152 82 136 82H72L42 98V82H24Q8 82 8 66V24Q8 8 24 8Z"],
  ["Bulle ovale","M80 8C122 8 152 24 152 48S122 88 80 88 8 72 8 48 38 8 80 8Z"],
  ["Bulle de pensée","M80 8C120 8 150 28 150 52S120 88 80 88 10 76 10 52 40 8 80 8Z M46 88a8 8 0 1 0 0 1 M30 98a4 4 0 1 0 0 1"],
  ["Bulle nuage","M36 76C8 76 2 52 18 40 8 16 42 2 58 18 72 -2 102 0 112 20 146 12 162 48 140 66 146 90 112 96 98 82Z"],
  ["Bulle vers le haut","M8 22H152V86H92L80 98 68 86H8Z"],
  ["Bulle vers le bas","M8 8H152V72H92L80 96 68 72H8Z"],
  ["Bulle vers la gauche","M32 8H152V92H32V66L6 50 32 34Z"],
  ["Bulle vers la droite","M8 8H128V34L154 50 128 66V92H8Z"],
  ["Bulle double","M8 8H152V66H90L62 90V66H8Z M34 30H122V50H34Z"],
  ["Bulle de dialogue","M12 10H148V76H70L42 94V76H12Z"],
  ["Bulle de légende","M8 8H152V72H112L80 96 48 72H8Z"],
] as const) PATHS[name] = path;

for (const [name, path] of [
  ["Processus","M12 12H148V88H12Z"],
  ["Processus alternatif","M28 12H132Q148 12 148 28V72Q148 88 132 88H28Q12 88 12 72V28Q12 12 28 12Z"],
  ["Décision","M80 4 148 50 80 96 12 50Z"],
  ["Données","M36 10H156L124 90H4Z"],
  ["Document","M12 8H148V78Q80 112 12 78Z"],
  ["Documents multiples","M24 8H144V76L12 92V20Z M36 16H152V84L24 98"],
  ["Terminaison","M42 10H118A40 40 0 0 1 118 90H42A40 40 0 0 1 42 10Z"],
  ["Préparation","M32 10H128L156 50 128 90H32L4 50Z"],
  ["Entrée manuelle","M8 30 152 8V90H8Z"],
  ["Opération manuelle","M8 10H152L124 90H36Z"],
  ["Retard","M8 10H80A72 40 0 0 1 80 90H8Z"],
  ["Affichage","M8 10H152V68H92L80 94 68 68H8Z"],
  ["Stockage","M12 24Q80 -4 148 24V76Q80 104 12 76Z"],
  ["Stockage interne","M12 8H148V92H12Z M28 24H132V76H28Z"],
  ["Disque magnétique","M12 18Q80 -4 148 18V82Q80 104 12 82Z M12 18Q80 42 148 18"],
  ["Connecteur","M80 4A46 46 0 1 1 79.9 4Z"],
  ["Connecteur pentagone","M80 4 156 38 126 96H34L4 38Z"],
  ["Jonction","M80 4V96M4 50H156"],
  ["Somme","M80 4 96 34 130 20 116 50 150 80 110 78 80 98 50 78 10 80 44 50 30 20 64 34Z"],
  ["Fusion","M8 8H152V92H8Z M8 8 152 92 M152 8 8 92"],
] as const) PATHS[name] = path;

for (const [name, path] of [
  ["Bannière","M8 16H152V84H8Z M8 16 28 50 8 84 M152 16 132 50 152 84"],
  ["Bannière ondulée","M8 18Q40 4 80 18T152 18V82Q112 96 80 82T8 82Z"],
  ["Ruban","M8 12H152V76H104L80 96 56 76H8Z"],
  ["Ruban plié","M8 16H152V76H8Z M8 16 30 50 8 84 M152 16 130 50 152 84"],
  ["Parenthèse gauche","M112 8Q24 50 112 92"],
  ["Parenthèse droite","M48 8Q136 50 48 92"],
  ["Accolade gauche","M116 4Q80 4 92 32Q100 48 64 50Q100 52 92 68Q80 96 116 96"],
  ["Accolade droite","M44 4Q80 4 68 32Q60 48 96 50Q60 52 68 68Q80 96 44 96"],
] as const) PATHS[name] = path;

export const WRITER_SHAPE_NAMES = Object.keys(PATHS);
export type WriterShapeName = string;

export function writerShapeSvg(attrs: Record<string, unknown> = {}) {
  const requested = String(attrs["shape"] || "Rectangle");
  const customPathValue = typeof attrs["customPath"] === "string" ? attrs["customPath"] : "";
  const compactPath = customPathValue.replaceAll(" ", "");
  const customPath = compactPath && /^[MmLlHhVvCcSsQqTtAaZz0-9eE+.,-]+$/.test(compactPath) ? customPathValue : "";
  const isFreehandDrawing = ["Dessin libre", "Dessin manuscrit", "Dessin au stylet", "Dessin au crayon"].includes(requested) && Boolean(customPath);
  const name = WRITER_SHAPE_NAMES.includes(requested) || isFreehandDrawing ? requested : "Rectangle";
  const width = Math.max(24, Math.min(1200, Number(attrs["width"]) || 240));
  const height = Math.max(24, Math.min(1200, Number(attrs["height"]) || 150));
  const fill = typeof attrs["fill"] === "string" && /^#[0-9a-f]{6}$/i.test(attrs["fill"]) ? attrs["fill"] : "none";
  const stroke = typeof attrs["stroke"] === "string" && /^#[0-9a-f]{6}$/i.test(attrs["stroke"]) ? attrs["stroke"] : "#1e3a8a";
  const strokeWidth = Math.max(1, Math.min(12, Number(attrs["strokeWidth"]) || 2));
  const rotation = ((Number(attrs["rotation"]) || 0) % 360 + 360) % 360;
  const align = ["left", "center", "right"].includes(String(attrs["align"])) ? String(attrs["align"]) : "center";
  const line = name === "Ligne" || name === "Parenthèse gauche" || name === "Parenthèse droite" || name.startsWith("Accolade");
  const safeFill = line ? "none" : fill;
  const path = customPath || PATHS[name] || PATHS["Rectangle"];
  const markup = `<g transform="rotate(${rotation} 80 50)"><path d="${path}" fill="${safeFill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  return { name, width, height, fill: safeFill, stroke, strokeWidth, rotation, align, markup, path };
}

/** Ajuste le texte d'une forme à sa surface : retours à la ligne selon la largeur réelle,
 * puis réduction proportionnelle de la police si nécessaire pour rester dans la hauteur.
 */
export function layoutWriterShapeText(text: string, width: number, height: number, requestedSize: number) {
  const safeWidth = Math.max(24, Math.min(1200, Number(width) || 240));
  const safeHeight = Math.max(24, Math.min(1200, Number(height) || 150));
  const sourceSize = Math.max(6, Math.min(32, Number(requestedSize) || 12));
  const wrap = (size: number) => {
    const capacity = Math.max(1, Math.floor((safeWidth - 16) / (size * 0.56)));
    const lines: string[] = [];
    for (const paragraph of String(text || "").split(/\r\n|\r|\n/)) {
      let line = "";
      let used = 0;
      // Garder chaque espace et tabulation : les formes importées peuvent en
      // contenir volontairement (retraits, colonnes alignées, texte préformaté).
      // Le découpage précédent avec split(/\s+/) les supprimait silencieusement.
      for (const token of paragraph.match(/\s+|\S+/g) || []) {
        const isWhitespace = /^\s+$/.test(token);
        if (isWhitespace) {
          for (const character of token) {
            const width = character === "\t" ? 4 : 1;
            if (used + width > capacity && line) {
              lines.push(line);
              line = "";
              used = 0;
            }
            line += character;
            used += width;
            if (used >= capacity) {
              lines.push(line);
              line = "";
              used = 0;
            }
          }
          continue;
        }
        if (used && used + token.length > capacity) {
          lines.push(line);
          line = "";
          used = 0;
        }
        let offset = 0;
        while (offset < token.length) {
          const available = capacity - used;
          const chunk = token.slice(offset, offset + available);
          line += chunk;
          used += chunk.length;
          offset += chunk.length;
          if (used === capacity) {
            lines.push(line);
            line = "";
            used = 0;
          }
        }
      }
      // Même un paragraphe vide représente une ligne explicite.
      if (line || !paragraph.length) lines.push(line);
    }
    return lines.length ? lines : [""];
  };
  let fontSize = sourceSize;
  let lines = wrap(fontSize);
  const availableHeight = Math.max(8, safeHeight - 12);
  if (lines.length * fontSize * 1.2 > availableHeight) {
    fontSize = Math.max(6, Math.min(sourceSize, availableHeight / (lines.length * 1.2)));
    lines = wrap(fontSize);
  }
  const lineHeight = fontSize * 1.2;
  return { lines, fontSize, lineHeight, firstY: 50 - ((lines.length - 1) * lineHeight) / 2 };
}

/** Découpe les segments typographiques sur les lignes calculées, sans perdre leurs styles. */
export function layoutWriterShapeTextRuns(text: string, textRuns: unknown, lines: string[], fallback: { fontFamily: string; fontSize: number; color: string }) {
  const sourceRuns = Array.isArray(textRuns) ? textRuns.filter((run): run is Record<string, unknown> => Boolean(run) && typeof run === "object" && typeof (run as Record<string, unknown>)["text"] === "string") : [];
  const runs = sourceRuns.length ? sourceRuns : [{ text, ...fallback }];
  const normalized = runs.map(run => ({
    text: String(run["text"] || ""),
    fontFamily: typeof run["fontFamily"] === "string" ? run["fontFamily"].replace(/[<>"'\\]/g, "").replace(/[\u0000-\u001f]/g, "").slice(0, 120) : fallback.fontFamily,
    fontSize: Math.max(6, Math.min(32, Number(run["fontSize"]) || fallback.fontSize)),
    color: typeof run["color"] === "string" && /^#[0-9a-f]{6}$/i.test(run["color"]) ? run["color"] : fallback.color,
    bold: run["bold"] === true, italic: run["italic"] === true, underline: run["underline"] === true,
  }));
  let runIndex = 0, runOffset = 0;
  const nextCharacter = () => {
    while (runIndex < normalized.length) {
      const run = normalized[runIndex]!;
      if (runOffset < run.text.length) return { character: run.text[runOffset++]!, style: run };
      runIndex++; runOffset = 0;
    }
    return null;
  };
  const result: Array<Array<{ text: string; fontFamily: string; fontSize: number; color: string; bold: boolean; italic: boolean; underline: boolean }>> = [];
  for (const line of lines) {
    const chunks: typeof result[number] = [];
    for (let characterIndex = 0; characterIndex < line.length; characterIndex++) {
      let current = nextCharacter();
      while (current && (current.character === "\r" || current.character === "\n")) current = nextCharacter();
      if (!current) break;
      const style = current.style, previous = chunks[chunks.length - 1];
      if (previous && previous.fontFamily === style.fontFamily && previous.fontSize === style.fontSize && previous.color === style.color && previous.bold === style.bold && previous.italic === style.italic && previous.underline === style.underline) previous.text += current.character;
      else chunks.push({ text: current.character, fontFamily: style.fontFamily, fontSize: style.fontSize, color: style.color, bold: style.bold, italic: style.italic, underline: style.underline });
    }
    result.push(chunks);
  }
  return result;
}

/** Forme vectorielle native : un véritable nœud atomique dans le document ProseMirror. */
let writerShapeNodeViewSequence = 0;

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
      strokeWidth: { default: 2, parseHTML: el => Number(el.getAttribute("data-bersa-stroke-width")) || 2, renderHTML: a => ({ "data-bersa-stroke-width": String(a["strokeWidth"] || 2) }) },
      rotation: { default: 0, parseHTML: el => Number(el.getAttribute("data-bersa-rotation")) || 0, renderHTML: a => ({ "data-bersa-rotation": String(a["rotation"] || 0) }) },
      align: { default: "center", parseHTML: el => el.getAttribute("data-bersa-align") || "center", renderHTML: a => ({ "data-bersa-align": String(a["align"] || "center") }) },
      text: { default: "", parseHTML: el => el.getAttribute("data-bersa-text") || "", renderHTML: a => ({ "data-bersa-text": String(a["text"] || "") }) },
      textRuns: { default: null, parseHTML: el => { const raw = el.getAttribute("data-bersa-text-runs"); if (!raw || raw.length > 2000000) return null; try { const value = JSON.parse(raw); return Array.isArray(value) && value.length <= 50000 ? value : null; } catch { return null; } }, renderHTML: a => { const value = a["textRuns"]; return Array.isArray(value) && value.length ? { "data-bersa-text-runs": JSON.stringify(value).slice(0,2000000) } : {}; } },
      textColor: { default: "#172033", parseHTML: el => el.getAttribute("data-bersa-text-color") || "#172033", renderHTML: a => ({ "data-bersa-text-color": String(a["textColor"] || "#172033") }) },
      textFontFamily: { default: "Arial", parseHTML: el => el.getAttribute("data-bersa-text-font-family") || "Arial", renderHTML: a => ({ "data-bersa-text-font-family": String(a["textFontFamily"] || "Arial").slice(0, 120) }) },
      textSize: { default: 12, parseHTML: el => Number(el.getAttribute("data-bersa-text-size")) || 12, renderHTML: a => ({ "data-bersa-text-size": String(a["textSize"] || 12) }) },
      textAlign: { default: "center", parseHTML: el => ["left", "center", "right"].includes(el.getAttribute("data-bersa-text-align") || "") ? el.getAttribute("data-bersa-text-align") : "center", renderHTML: a => ({ "data-bersa-text-align": String(a["textAlign"] || "center") }) },
      imageSrc: { default: "", parseHTML: el => el.getAttribute("data-bersa-image-src") || "", renderHTML: a => ({ "data-bersa-image-src": String(a["imageSrc"] || "") }) },
      shapeId: { default: "", parseHTML: el => el.getAttribute("data-bersa-shape-id") || "", renderHTML: a => ({ "data-bersa-shape-id": String(a["shapeId"] || "") }) },
      customPath: { default: "", parseHTML: el => el.getAttribute("data-bersa-custom-path") || "", renderHTML: a => ({ "data-bersa-custom-path": String(a["customPath"] || "") }) },
      offsetX: { default: 0, parseHTML: el => Number(el.getAttribute("data-bersa-offset-x")) || 0, renderHTML: a => ({ "data-bersa-offset-x": String(Number(a["offsetX"]) || 0) }) },
      offsetY: { default: 0, parseHTML: el => Number(el.getAttribute("data-bersa-offset-y")) || 0, renderHTML: a => ({ "data-bersa-offset-y": String(Number(a["offsetY"]) || 0) }) },
    };
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const ns = "http://www.w3.org/2000/svg";
      const dom = document.createElement("div");
      dom.className = "writer-shape-node";
      dom.setAttribute("contenteditable", "false");
      dom.style.cssText = "position:relative;display:inline-block;max-width:100%;vertical-align:middle;line-height:0;";
      const svg = document.createElementNS(ns, "svg");
      dom.append(svg);
      let current = node;
      let destroyed = false;
      let textEditor: HTMLDivElement | null = null;
      const nodeViewId = ++writerShapeNodeViewSequence;
      const updateAttrs = (patch: Record<string, unknown>) => {
        if (destroyed || editor.isDestroyed) return;
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (typeof pos === "number") editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, ...patch }));
      };
      const render = (value: typeof node) => {
        const attrs = value.attrs as Record<string, unknown>;
        const shape = writerShapeSvg(attrs);
        const offsetX = Math.max(-1200, Math.min(1200, Number(attrs["offsetX"]) || 0));
        const offsetY = Math.max(-1200, Math.min(1200, Number(attrs["offsetY"]) || 0));
        dom.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
        const text = String(attrs["text"] || "");
        const textColor = typeof attrs["textColor"] === "string" && /^#[0-9a-f]{6}$/i.test(String(attrs["textColor"])) ? String(attrs["textColor"]) : "#172033";
        const textSize = Math.max(8, Math.min(32, Number(attrs["textSize"]) || 12));
        const textFontFamily = String(attrs["textFontFamily"] || "Arial").slice(0, 120);
        const textAlign = ["left", "center", "right"].includes(String(attrs["textAlign"])) ? String(attrs["textAlign"]) : "center";
        const textAnchor = textAlign === "left" ? "start" : textAlign === "right" ? "end" : "middle";
        const textX = textAlign === "left" ? 8 : textAlign === "right" ? 152 : 80;
        const textLayout = layoutWriterShapeText(text, 160, 100, textSize);
        if (textEditor) {
          if (document.activeElement !== textEditor) {
            const runs = Array.isArray(attrs["textRuns"]) ? attrs["textRuns"] as Array<Record<string,unknown>> : [];
            if (!runs.length) textEditor.textContent = text;
            else {
              const fragment = document.createDocumentFragment();
              runs.forEach(run => {
                const span = document.createElement("span");
                const family = typeof run["fontFamily"] === "string" ? run["fontFamily"].replace(/[<>"'\u0000-\u001f]/g,"").slice(0,120) : "";
                const size = Number(run["fontSize"]);
                const color = typeof run["color"] === "string" && /^#[0-9a-f]{6}$/i.test(run["color"]) ? run["color"] : "";
                if (family) span.style.fontFamily = family;
                if (Number.isFinite(size) && size >= 6 && size <= 96) span.style.fontSize = size+"px";
                if (color) span.style.color = color;
                if (run["bold"] === true) span.style.fontWeight = "700";
                if (run["italic"] === true) span.style.fontStyle = "italic";
                if (run["underline"] === true) span.style.textDecoration = "underline";
                span.textContent = String(run["text"] || "");
                fragment.append(span);
              });
              textEditor.replaceChildren(fragment);
            }
          }
          textEditor.style.color = textColor;
          textEditor.style.fontSize = `${textSize}px`;
          textEditor.style.fontFamily = textFontFamily;
          textEditor.style.textAlign = textAlign;
        }
        const imageSrc = String(attrs["imageSrc"] || "");
        const safeImage = /^(https:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/i.test(imageSrc) ? imageSrc : "";
        const shapeId = String(attrs["shapeId"] || "writer-shape").replace(/[^a-zA-Z0-9_-]/g, "");
        const clipId = `bersa-shape-clip-${nodeViewId}-${shapeId}`;
        svg.replaceChildren();
        for (const el of [dom, svg]) {
          el.setAttribute("data-bersa-vector-shape", "true");
          el.setAttribute("data-bersa-shape", shape.name);
          el.setAttribute("data-bersa-shape-id", String(attrs["shapeId"] || ""));
        }
        dom.setAttribute("aria-label", shape.name);
        // Le cadre du NodeView et le SVG partagent exactement la même largeur :
        // les huit poignées restent ainsi alignées sur le contour réellement visible,
        // même lorsque la feuille réduit la forme à la largeur disponible.
        dom.style.width = `${shape.width}px`;
        dom.style.maxWidth = "100%";
        svg.setAttribute("xmlns", ns);
        svg.setAttribute("aria-label", shape.name);
        svg.setAttribute("width", String(shape.width));
        svg.setAttribute("height", String(shape.height));
        svg.setAttribute("viewBox", "0 0 160 100");
        svg.setAttribute("preserveAspectRatio", "none");
        svg.setAttribute("role", "img");
        svg.setAttribute("class", "writer-vector-shape");
        svg.setAttribute("style", `display:block;box-sizing:border-box;width:100%;max-width:100%;height:auto;aspect-ratio:${shape.width}/${shape.height};overflow:visible;pointer-events:none;margin-left:${shape.align === "right" ? "auto" : "0"};margin-right:${shape.align === "left" ? "auto" : shape.align === "center" ? "auto" : "0"};`);
        const defs = document.createElementNS(ns, "defs");
        const clip = document.createElementNS(ns, "clipPath");
        clip.setAttribute("id", clipId);
        clip.setAttribute("clipPathUnits", "userSpaceOnUse");
        
        const clipPath = document.createElementNS(ns, "path");
        clipPath.setAttribute("d", shape.path || "");
        clip.append(clipPath); defs.append(clip); svg.append(defs);
        const group = document.createElementNS(ns, "g");
        group.setAttribute("transform", `rotate(${shape.rotation} 80 50)`);
        if (safeImage) {
          const image = document.createElementNS(ns, "image");
          image.setAttribute("href", safeImage);
          image.setAttribute("x", "0"); image.setAttribute("y", "0");
          image.setAttribute("width", "160"); image.setAttribute("height", "100");
          image.setAttribute("preserveAspectRatio", "xMidYMid slice");
          image.setAttribute("clip-path", `url(#${clipId})`);
          group.append(image);
        }
        const path = document.createElementNS(ns, "path");
        path.setAttribute("d", shape.path || "");
        path.setAttribute("fill", safeImage ? "none" : shape.fill);
        path.setAttribute("stroke", shape.stroke);
        path.setAttribute("stroke-width", String(shape.strokeWidth));
        path.setAttribute("vector-effect", "non-scaling-stroke");
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("stroke-linejoin", "round");
        group.append(path);
        if (text) {
          const label = document.createElementNS(ns, "text");
          const lines = textLayout.lines;
          label.setAttribute("text-anchor", textAnchor);
          label.setAttribute("font-size", String(textLayout.fontSize));
          label.setAttribute("clip-path", `url(#${clipId})`);
          label.setAttribute("font-family", textFontFamily);
          label.setAttribute("xml:space", "preserve");
          label.setAttribute("fill", textColor);
          label.setAttribute("pointer-events", "none");
          lines.forEach((line, index) => {
            const tspan = document.createElementNS(ns, "tspan");
            tspan.setAttribute("x", String(textX));
            tspan.setAttribute("y", String(textLayout.firstY + index * textLayout.lineHeight));
            tspan.textContent = line;
            label.append(tspan);
          });
          group.append(label);
        }
        svg.append(group);
      };
      const toolbar = document.createElement("div");
      toolbar.className = "writer-shape-toolbar";
      toolbar.setAttribute("aria-label", "Mise en forme de la forme");
      toolbar.style.cssText = "display:none;position:absolute;z-index:30;left:0;top:-42px;max-width:94vw;padding:4px;gap:4px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid #94a3b8;border-radius:8px;box-shadow:0 2px 8px #0002;line-height:normal;";
      const addInput = (label: string, type: string, value: string, width: string, apply: (v: string) => void) => {
        const input = document.createElement("input");
        input.type = type; input.value = value; input.title = label; input.setAttribute("aria-label", label);
        input.style.cssText = `width:${width};height:28px;min-width:28px;`;
        input.addEventListener("pointerdown", e => e.stopPropagation());
        input.addEventListener("change", () => apply(input.value));
        toolbar.append(input);
        return input;
      };
      const color = (v: unknown, fallback: string) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
      addInput("Couleur du contour", "color", color(node.attrs["stroke"], "#1e3a8a"), "30px", v => updateAttrs({ stroke: v }));
      let lastFillColor = color(node.attrs["fill"], "#ffffff");
      const fillInput = addInput("Couleur de remplissage", "color", lastFillColor, "30px", v => {
        lastFillColor = v;
        updateAttrs({ fill: v });
      });
      const fillToggle = document.createElement("button");
      fillToggle.type = "button";
      fillToggle.className = "writer-shape-fill-toggle";
      fillToggle.setAttribute("aria-label", "Basculer le remplissage transparent");
      fillToggle.style.cssText = "height:28px;padding:0 6px;border:1px solid #94a3b8;border-radius:5px;background:#fff;font-size:11px;white-space:nowrap;";
      fillToggle.addEventListener("pointerdown", e => e.stopPropagation());
      fillToggle.addEventListener("click", e => {
        e.preventDefault(); e.stopPropagation();
        if (current.attrs["fill"] === "none") {
          updateAttrs({ fill: lastFillColor });
        } else {
          lastFillColor = color(current.attrs["fill"], lastFillColor);
          updateAttrs({ fill: "none" });
        }
      });
      toolbar.append(fillToggle);
      const strokeWidthInput = addInput("Épaisseur du contour", "range", String(Math.max(1, Math.min(12, Number(node.attrs["strokeWidth"]) || 2))), "72px", v => updateAttrs({ strokeWidth: Number(v) }));
      strokeWidthInput.min = "1"; strokeWidthInput.max = "12"; strokeWidthInput.step = "1";
      const textInput = addInput("Texte à l’intérieur de la forme", "text", String(node.attrs["text"] || ""), "132px", v => updateAttrs({ text: v }));
      textInput.placeholder = "Texte dans la forme";
      addInput("Couleur du texte", "color", color(node.attrs["textColor"], "#172033"), "30px", v => updateAttrs({ textColor: v }));
      const textSizeInput = addInput("Taille du texte", "range", String(Math.max(8, Math.min(32, Number(node.attrs["textSize"]) || 12))), "72px", v => updateAttrs({ textSize: Number(v) }));
      textSizeInput.min = "8"; textSizeInput.max = "32"; textSizeInput.step = "1";
      const imageInput = addInput("Image à l’intérieur de la forme (URL HTTPS)", "url", String(node.attrs["imageSrc"] || ""), "120px", v => updateAttrs({ imageSrc: v }));
      imageInput.placeholder = "URL image HTTPS";
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "image/png,image/jpeg,image/webp,image/gif";
      fileInput.setAttribute("aria-label", "Choisir une image depuis le téléphone");
      fileInput.title = "Choisir une image depuis le téléphone";
      fileInput.style.cssText = "display:none;";
      fileInput.addEventListener("pointerdown", e => e.stopPropagation());
      fileInput.addEventListener("change", () => {
        const file = fileInput.files?.[0];
        if (!file || file.size > 4 * 1024 * 1024) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(reader.result)) {
            updateAttrs({ imageSrc: reader.result });
          }
        };
        reader.readAsDataURL(file);
      });
      toolbar.append(fileInput);
      const secondaryControls = [fillInput, strokeWidthInput, textInput, imageInput, fileInput,
        ...Array.from(toolbar.querySelectorAll<HTMLInputElement>('input[aria-label="Couleur du contour"],input[aria-label="Couleur du texte"],input[aria-label="Taille du texte"]'))];
      secondaryControls.forEach(control => { control.dataset["secondary"] = "true"; control.hidden = true; });
      fillToggle.dataset["secondary"] = "true";
      fillToggle.hidden = true;
      const contextualAction = (label: string, title: string, action: () => void, secondary = false) => {
        const button = document.createElement("button");
        button.type = "button"; button.title = title;
        button.setAttribute("aria-label", title);
        const symbols: Record<string, string> = {
          "Remplissage": "▧", "Contour": "◫", "Épaisseur": "━", "Texte": "Tt",
          "Image": "▣", "Rotation": "↻", "Position": "↔", "Plus": "⋯",
          "Ajouter un texte": "Tt", "Ajouter une image": "▣", "Supprimer": "",
        };
        const icon = document.createElement("span");
        icon.textContent = symbols[label] || "•";
        icon.setAttribute("aria-hidden", "true");
        if (label === "Supprimer") {
          const trash = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          trash.setAttribute("viewBox", "0 0 24 24");
          trash.setAttribute("width", "16");
          trash.setAttribute("height", "16");
          trash.setAttribute("fill", "none");
          trash.setAttribute("stroke", "currentColor");
          trash.setAttribute("stroke-width", "2");
          trash.setAttribute("stroke-linecap", "round");
          trash.setAttribute("stroke-linejoin", "round");
          trash.innerHTML = '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>';
          icon.replaceChildren(trash);
        }
        const caption = document.createElement("span");
        caption.textContent = label;
        button.append(icon, caption);
        button.style.cssText = `height:42px;min-width:0;padding:4px;border:1px solid #d5dbe5;border-radius:7px;background:#fff;color:${label === "Supprimer" ? "#b91c1c" : "#243247"};font-size:10px;font-weight:600;white-space:normal;touch-action:manipulation;`;
        if (secondary) { button.dataset["secondary"] = "true"; button.hidden = true; }
        button.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); });
        button.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); action(); });
        toolbar.append(button);
        return button;
      };
      contextualAction("Remplissage", "Choisir la couleur de remplissage", () => { toolbar.dataset["expanded"] = "true"; toolbar.querySelectorAll<HTMLElement>('[data-secondary="true"]').forEach(el => { el.hidden = false; }); fillInput.click(); });
      contextualAction("Contour", "Choisir la couleur du contour", () => { toolbar.dataset["expanded"] = "true"; toolbar.querySelectorAll<HTMLElement>('[data-secondary="true"]').forEach(el => { el.hidden = false; }); toolbar.querySelector<HTMLInputElement>('input[aria-label="Couleur du contour"]')?.click(); });
      contextualAction("Épaisseur", "Régler l’épaisseur du contour", () => { toolbar.dataset["expanded"] = "true"; toolbar.querySelectorAll<HTMLElement>('[data-secondary="true"]').forEach(el => { el.hidden = false; }); strokeWidthInput.focus(); });
      dom.append(toolbar);
      textEditor = document.createElement("div");
      textEditor.className = "writer-shape-text-editor";
      textEditor.contentEditable = "true";
      textEditor.setAttribute("role", "textbox");
      textEditor.setAttribute("aria-label", "Écrire dans la forme");
      textEditor.setAttribute("aria-multiline", "true");
      textEditor.textContent = String(node.attrs["text"] || "");
      const initialTextColor = typeof current.attrs["textColor"] === "string" && /^#[0-9a-f]{6}$/i.test(String(current.attrs["textColor"])) ? String(current.attrs["textColor"]) : "#172033";
      const initialTextSize = Math.max(8, Math.min(32, Number(current.attrs["textSize"]) || 12));
      const initialTextFontFamily = String(current.attrs["textFontFamily"] || "Arial").slice(0, 120);
      const initialTextAlign = ["left", "center", "right"].includes(String(current.attrs["textAlign"]))
        ? String(current.attrs["textAlign"]) : "center";
      textEditor.style.cssText = `display:none;position:absolute;z-index:29;left:12%;top:12%;width:76%;height:76%;overflow:auto;box-sizing:border-box;padding:4px;border:0;border-radius:0;background:transparent;color:${initialTextColor};font-size:${initialTextSize}px;line-height:1.3;white-space:pre-wrap;overflow-wrap:anywhere;text-align:${initialTextAlign};outline:none;box-shadow:none;`;
      textEditor.style.fontFamily = initialTextFontFamily;
      textEditor.addEventListener("pointerdown", event => event.stopPropagation());
      textEditor.addEventListener("dblclick", event => event.stopPropagation());
      textEditor.addEventListener("blur", () => {
        if (!textEditor) return;
        const editedRuns: Array<Record<string,unknown>> = [];
        const appendText = (content: string, element: Element | null) => {
          if (!content) return;
          const style = element ? window.getComputedStyle(element) : null;
          const family = style?.fontFamily.replace(/[<>"'\u0000-\u001f]/g,"").slice(0,120);
          const size = Number.parseFloat(style?.fontSize || "");
          const rgb = style?.color.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
          const color = rgb ? "#"+rgb.slice(1).map(part=>Number(part).toString(16).padStart(2,"0")).join("") : undefined;
          const run = {text:content,...(family?{fontFamily:family}:{}),...(Number.isFinite(size)?{fontSize:size}:{}),
            ...(color?{color}:{}),...(style?.fontWeight==="bold" || Number(style?.fontWeight)>=600?{bold:true}:{}),
            ...(style?.fontStyle==="italic"?{italic:true}:{}),...(style?.textDecorationLine.includes("underline")?{underline:true}:{})};
          const previous = editedRuns[editedRuns.length-1];
          if (previous && JSON.stringify({...previous,text:""})===JSON.stringify({...run,text:""})) previous["text"]=String(previous["text"]||"")+content;
          else editedRuns.push(run);
        };
        const visitText = (node: globalThis.Node) => {
          if (node.nodeType === globalThis.Node.TEXT_NODE) {
            appendText(node.nodeValue || "", node.parentElement);
            return;
          }
          if (!(node instanceof Element)) return;
          if (node.tagName === "BR") {
            appendText("\n", node.parentElement);
            return;
          }
          const block = /^(DIV|P|LI)$/.test(node.tagName);
          if (block && editedRuns.length) {
            const previous = editedRuns[editedRuns.length-1];
            const previousText = String(previous?.["text"] || "");
            if (previousText && !previousText.endsWith("\n")) appendText("\n", node);
          }
          Array.from(node.childNodes).forEach(visitText);
        };
        Array.from(textEditor.childNodes).forEach(visitText);
        while (editedRuns.length && String(editedRuns[editedRuns.length-1]?.["text"] || "").endsWith("\n")) {
          const last = editedRuns[editedRuns.length-1]!;
          last["text"] = String(last["text"] || "").replace(/\n+$/, "");
          if (!last["text"]) editedRuns.pop();
        }
        const value = editedRuns.map(run=>String(run["text"]||"")).join("");
        textEditor.style.display = "none";
        updateAttrs({ text: value, textRuns: editedRuns.length ? editedRuns : null });
      });
      let borderToolsOpen = false;
      const beginTextEditing = () => {
        if (!textEditor) return;
        borderToolsOpen = false;
        toolbar.style.display = "none";
        textEditor.style.display = "block";
        textEditor.focus();
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(textEditor);
        range.collapse(false);
        selection?.removeAllRanges();
        selection?.addRange(range);
      };
      contextualAction("Rotation", "Tourner la forme de 15 degrés", () => updateAttrs({ rotation: (Number(current.attrs["rotation"]) || 0) + 15 }));
      contextualAction("Texte", "Modifier le texte dans la forme", beginTextEditing);
      contextualAction("Image", "Ajouter ou remplacer l’image dans la forme", () => fileInput.click());
      contextualAction("Position", "Aligner la forme à gauche, au centre ou à droite", () => { const positions = ["left", "center", "right"]; const index = positions.indexOf(String(current.attrs["align"] || "center")); updateAttrs({ align: positions[(index + 1) % positions.length] }); });
      contextualAction("Plus", "Afficher ou masquer les réglages supplémentaires", () => {
        const expanded = toolbar.dataset["expanded"] === "true";
        toolbar.dataset["expanded"] = String(!expanded);
        toolbar.querySelectorAll<HTMLElement>('[data-secondary="true"]').forEach(el => { el.hidden = expanded; });
      });
      contextualAction("Supprimer", "Supprimer définitivement la forme sélectionnée du document", () => {
        const position = typeof getPos === "function" ? getPos() : undefined;
        if (typeof position !== "number" || editor.isDestroyed) return;
        editor.commands.setNodeSelection(position);
        editor.commands.deleteSelection();
      });
      // Un toucher au milieu de la forme commence immédiatement la saisie.
      // Les commandes de contour ne s'ouvrent que dans la bande périphérique.
      dom.addEventListener("click", event => {
        if (!(event.target instanceof Element) || event.target.closest(
          ".writer-shape-toolbar,.writer-shape-text-editor,.writer-shape-resize-handle,.writer-shape-rotate-handle",
        )) return;
        const rect = svg.getBoundingClientRect();
        if (!rect.width || !rect.height) { beginTextEditing(); return; }
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const edgeX = Math.max(9, rect.width * 0.06);
        const edgeY = Math.max(9, rect.height * 0.06);
        const onBorder = x <= edgeX || x >= rect.width - edgeX || y <= edgeY || y >= rect.height - edgeY;
        if (onBorder) {
          // Un appui sur le contour doit sélectionner explicitement le nœud :
          // selon le navigateur mobile, le clic d'un NodeView atomique ne déclenche
          // pas toujours selectNode(), ce qui laissait les poignées invisibles.
          const position = typeof getPos === "function" ? getPos() : undefined;
          if (typeof position === "number") {
            editor.commands.setNodeSelection(position);
          }
          borderToolsOpen = true;
          if (textEditor) textEditor.style.display = "none";
          toolbar.style.display = "flex";
          syncToolbar();
          show(true);
        } else {
          beginTextEditing();
        }
      });
      dom.append(textEditor);
      const specs = [
        ["nw","0%","0%","nwse-resize","translate(-50%,-50%)"],
        ["n","50%","0%","ns-resize","translate(-50%,-50%)"],
        ["ne","100%","0%","nesw-resize","translate(-50%,-50%)"],
        ["e","100%","50%","ew-resize","translate(-50%,-50%)"],
        ["se","100%","100%","nwse-resize","translate(-50%,-50%)"],
        ["s","50%","100%","ns-resize","translate(-50%,-50%)"],
        ["sw","0%","100%","nesw-resize","translate(-50%,-50%)"],
        ["w","0%","50%","ew-resize","translate(-50%,-50%)"],
      ] as const;
      const handles = specs.map(([direction,left,top,cursor,handleTransform]) => {
        const button = document.createElement("button");
        button.type = "button"; button.className = "writer-shape-resize-handle";
        button.setAttribute("aria-label", `Redimensionner la forme ${direction}`);
        button.title = `Agrandir ou rétrécir la forme vers ${direction}`;
        button.style.cssText = `display:none;position:absolute;z-index:31;left:${left};top:${top};width:22px;height:22px;min-width:22px;min-height:22px;padding:0;transform:${handleTransform};border:2px solid #2563eb;border-radius:50%;background:#fff;touch-action:none;cursor:${cursor};`;
        button.addEventListener("pointerdown", event => {
          event.preventDefault(); event.stopPropagation();
          const x = event.clientX, y = event.clientY;
          const w = Number(current.attrs["width"]) || 240, h = Number(current.attrs["height"]) || 150;
          const offsetX = Number(current.attrs["offsetX"]) || 0, offsetY = Number(current.attrs["offsetY"]) || 0;
          // Les gestes sont mesurés en pixels écran ; les attributs restent en unités document.
          const bounds = dom.getBoundingClientRect();
          const scaleX = bounds.width > 0 ? bounds.width / Math.max(1, w) : 1;
          const scaleY = bounds.height > 0 ? bounds.height / Math.max(1, h) : 1;
          const move = (e: PointerEvent) => {
            e.preventDefault();
            const deltaX = (e.clientX - x) / scaleX;
            const deltaY = (e.clientY - y) / scaleY;
            updateAttrs({
              width: Math.round(Math.max(24,Math.min(1200,w + (direction.includes("e") ? deltaX : direction.includes("w") ? -deltaX : 0)))),
              height: Math.round(Math.max(24,Math.min(1200,h + (direction.includes("s") ? deltaY : direction.includes("n") ? -deltaY : 0)))),
              // Pour les poignées ouest/nord, le bord opposé reste fixe.
              offsetX: Math.round(Math.max(-1200, Math.min(1200, offsetX + (direction.includes("w") ? deltaX : 0)))),
              offsetY: Math.round(Math.max(-1200, Math.min(1200, offsetY + (direction.includes("n") ? deltaY : 0)))),
            });
          };
          const finish = () => { window.removeEventListener("pointermove",move); window.removeEventListener("pointerup",finish); window.removeEventListener("pointercancel",finish); };
          window.addEventListener("pointermove",move); window.addEventListener("pointerup",finish,{once:true}); window.addEventListener("pointercancel",finish,{once:true});
        });
        dom.append(button); return button;
      });
      const rotateHandle = document.createElement("button");
      rotateHandle.type = "button";
      rotateHandle.className = "writer-shape-rotate-handle writer-shape-rotate-command";
      rotateHandle.setAttribute("aria-label", "Tourner la forme de 15 degrés");
      rotateHandle.title = "Tourner la forme de 15° ou faire glisser pour pivoter";
      rotateHandle.textContent = "↻";
      rotateHandle.addEventListener("click", event => {
        event.preventDefault(); event.stopPropagation();
        updateAttrs({ rotation: ((Number(current.attrs["rotation"]) || 0) + 15) % 360 });
      });
      rotateHandle.style.cssText = "display:none;position:absolute;z-index:32;left:50%;top:-20px;width:22px;height:22px;padding:0;transform:translateX(-50%);border:1px solid #2563eb;border-radius:50%;background:#fff;color:#1d4ed8;font-size:16px;line-height:20px;touch-action:none;";
      rotateHandle.addEventListener("pointerdown", event => {
        event.preventDefault(); event.stopPropagation();
        const rect = dom.getBoundingClientRect();
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        const initialAngle = Math.atan2(event.clientY - cy, event.clientX - cx);
        const baseRotation = Number(current.attrs["rotation"]) || 0;
        const move = (e: PointerEvent) => {
          const angle = Math.atan2(e.clientY - cy, e.clientX - cx);
          const degrees = Math.round(baseRotation + (angle - initialAngle) * 180 / Math.PI);
          updateAttrs({ rotation: (degrees % 360 + 360) % 360 });
        };
        const finish = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", finish); };
        window.addEventListener("pointermove", move); window.addEventListener("pointerup", finish, { once: true }); window.addEventListener("pointercancel", finish, { once: true });
      });
      handles.push(rotateHandle);
      render(current);
      const syncToolbar = () => {
        const values: Record<string, string> = {
          "Couleur du contour": color(current.attrs["stroke"], "#1e3a8a"),
          "Couleur de remplissage": color(current.attrs["fill"], "#ffffff"),
          "Épaisseur du contour": String(Math.max(1, Math.min(12, Number(current.attrs["strokeWidth"]) || 2))),
          "Texte à l’intérieur de la forme": String(current.attrs["text"] || ""),
          "Couleur du texte": color(current.attrs["textColor"], "#172033"),
          "Taille du texte": String(Math.max(8, Math.min(32, Number(current.attrs["textSize"]) || 12))),
          "Image à l’intérieur de la forme (URL HTTPS)": String(current.attrs["imageSrc"] || ""),
        };
        for (const [label, value] of Object.entries(values)) {
          const input = toolbar.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
          if (input && input.value !== value) input.value = value;
        }
        fillToggle.textContent = current.attrs["fill"] === "none" ? "Remplir" : "Transparent";
      };
      const show = (yes: boolean) => {
        toolbar.style.display = yes && borderToolsOpen ? "flex" : "none";
        handles.forEach(h => h.style.display = yes ? "block" : "none");
        if (yes && borderToolsOpen) {
          const rect = dom.getBoundingClientRect();
          const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
          const toolbarWidth = Math.min(toolbar.scrollWidth || 360, Math.max(160, viewportWidth - 16));
          const leftOffset = Math.max(8 - rect.left, Math.min(0, viewportWidth - 8 - rect.left - toolbarWidth));
          toolbar.style.maxWidth = "calc(100vw - 16px)";
          toolbar.style.left = `${leftOffset}px`;
        }
      };
      syncToolbar();
      // Garantir que la poignée de rotation reste un enfant direct du NodeView.
      rotateHandle.classList.add("writer-shape-rotate-command");
      rotateHandle.setAttribute("aria-label", "Tourner la forme de 15 degrés");
      if (rotateHandle.parentElement !== dom) dom.insertBefore(rotateHandle, toolbar);
      return {
        dom,
        update: next => { if (next.type !== current.type) return false; current = next; render(current); syncToolbar(); show(dom.classList.contains("ProseMirror-selectednode")); return true; },
        selectNode: () => { dom.classList.add("ProseMirror-selectednode"); show(true); },
        deselectNode: () => { borderToolsOpen = false; dom.classList.remove("ProseMirror-selectednode"); show(false); },
        stopEvent: event => event.target instanceof HTMLElement && !!event.target.closest(".writer-shape-toolbar,.writer-shape-text-editor,.writer-shape-resize-handle,.writer-shape-rotate-handle"),
        ignoreMutation: () => true,
        destroy: () => { destroyed = true; },
      };
    };
  },
  parseHTML() { return [{ tag: "svg[data-bersa-vector-shape]" }]; },
  renderHTML({ node, HTMLAttributes }) {
    const shape = writerShapeSvg(node.attrs as Record<string, unknown>);
    const text = String(node.attrs["text"] || "");
    const textColor = typeof node.attrs["textColor"] === "string" && /^#[0-9a-f]{6}$/i.test(String(node.attrs["textColor"])) ? String(node.attrs["textColor"]) : "#172033";
    const textSize = Math.max(8, Math.min(32, Number(node.attrs["textSize"]) || 12));
    const textFontFamily = String(node.attrs["textFontFamily"] || "Arial").slice(0, 120);
    const textAlign = ["left", "center", "right"].includes(String(node.attrs["textAlign"])) ? String(node.attrs["textAlign"]) : "center";
    const textAnchor = textAlign === "left" ? "start" : textAlign === "right" ? "end" : "middle";
    const textX = textAlign === "left" ? 8 : textAlign === "right" ? 152 : 80;
    const textLayout = layoutWriterShapeText(text, shape.width, shape.height, textSize);
    const textRunLines = layoutWriterShapeTextRuns(text, node.attrs["textRuns"], textLayout.lines, { fontFamily: textFontFamily, fontSize: textLayout.fontSize, color: textColor });
    const imageSrc = String(node.attrs["imageSrc"] || "");
    const safeImage = /^(https:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/i.test(imageSrc) ? imageSrc : "";
    const shapeId = String(node.attrs["shapeId"] || "writer-shape");
    const offsetX = Math.max(-1200, Math.min(1200, Number(node.attrs["offsetX"]) || 0));
    const offsetY = Math.max(-1200, Math.min(1200, Number(node.attrs["offsetY"]) || 0));
    const clipId = `bersa-shape-clip-${shapeId.replace(/[^a-zA-Z0-9_-]/g, "")}-${++writerShapeExportClipSequence}`;
    return ["svg", mergeAttributes(HTMLAttributes, {
      xmlns: "http://www.w3.org/2000/svg",
      "data-bersa-vector-shape": "true",
      "aria-label": shape.name,
      viewBox: "0 0 160 100",
      preserveAspectRatio: "xMidYMid meet",
      class: "writer-vector-shape",
      "data-bersa-offset-x": String(offsetX),
      "data-bersa-offset-y": String(offsetY),
      style: `display:block;width:min(100%, ${shape.width}px);height:auto;aspect-ratio:${shape.width}/${shape.height};overflow:visible;margin-left:${shape.align === "right" ? "auto" : "0"};margin-right:${shape.align === "left" ? "auto" : shape.align === "center" ? "auto" : "0"};`,
    }),
      ["defs", {}, ["clipPath", { id: clipId, clipPathUnits: "userSpaceOnUse" }, ["path", { d: shape.path }]]],
      ["g", { transform: `rotate(${shape.rotation} 80 50)` },
        ...(safeImage ? [["image", { href: safeImage, x: 0, y: 0, width: 160, height: 100, preserveAspectRatio: "xMidYMid slice", "clip-path": `url(#${clipId})` }] as const] : []),
        ["path", { d: shape.path, fill: safeImage ? "none" : shape.fill, stroke: shape.stroke, "stroke-width": shape.strokeWidth, "stroke-linecap": "round", "stroke-linejoin": "round" }],
        ...(text ? [["text", { "text-anchor": textAnchor, "font-size": textLayout.fontSize, "font-family": textFontFamily, "xml:space": "preserve", fill: textColor, "pointer-events": "none", "clip-path": `url(#${clipId})` }, ...textRunLines.flatMap((line, lineIndex) => line.length ? line.map((run, runIndex) => ["tspan", { ...(runIndex === 0 ? { x: textX, y: textLayout.firstY + lineIndex * textLayout.lineHeight } : {}), "font-family": run.fontFamily, "font-size": run.fontSize, fill: run.color, ...(run.bold ? { "font-weight": "bold" } : {}), ...(run.italic ? { "font-style": "italic" } : {}), ...(run.underline ? { "text-decoration": "underline" } : {}) }, run.text] as const) : [["tspan", { x: textX, y: textLayout.firstY + lineIndex * textLayout.lineHeight, "font-family": textFontFamily, "font-size": textLayout.fontSize, fill: textColor }, ""] as const])] as const] : []),
      ],
    ];
  },
});


/** Réordonne une forme sélectionnée parmi les blocs voisins du document. */
export function moveWriterShape(
  editor: import("@tiptap/react").Editor,
  direction: "up" | "down",
): boolean {
  const selection = editor.state.selection;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== "writerShape") return false;

  const parent = selection.$from.parent;
  const index = selection.$from.index();
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= parent.childCount) return false;

  // Remplace le contenu du parent en une seule transaction : les blocs voisins
  // sont déplacés sans les recréer ni laisser de paragraphe fantôme.
  const children = Array.from({ length: parent.childCount }, (_, childIndex) => parent.child(childIndex));
  const selected = children[index];
  const target = children[targetIndex];
  if (!selected || !target) return false;
  children[index] = target;
  children[targetIndex] = selected;

  const parentStart = selection.$from.start();
  const selectedIndexAfterMove = targetIndex;
  const selectedPosition = parentStart + children
    .slice(0, selectedIndexAfterMove)
    .reduce((position, node) => position + node.nodeSize, 0);

  const transaction = editor.state.tr.replaceWith(
    parentStart,
    parentStart + parent.content.size,
    Fragment.fromArray(children),
  );
  transaction.setSelection(NodeSelection.create(transaction.doc, selectedPosition));
  editor.view.dispatch(transaction.scrollIntoView());
  return true;
}
