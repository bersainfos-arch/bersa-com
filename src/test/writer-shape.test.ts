import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WRITER_SHAPE_NAMES, WriterShape, writerShapeSvg, moveWriterShape, layoutWriterShapeText } from "@/lib/writer-shape";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

describe("mise en page du texte dans les formes", () => {
  it("retourne les lignes selon la largeur disponible au lieu de laisser déborder les mots", () => {
    const narrow = layoutWriterShapeText("Une phrase longue qui doit rester dans la forme", 120, 90, 14);
    const wide = layoutWriterShapeText("Une phrase longue qui doit rester dans la forme", 360, 90, 14);
    expect(narrow.lines.length).toBeGreaterThan(wide.lines.length);
    expect(narrow.lines.every(line => line.length > 0)).toBe(true);
    expect(narrow.lines.join("")).toBe("Une phrase longue qui doit rester dans la forme");
  });

  it("réduit la taille du texte dans une forme basse et conserve tout le contenu", () => {
    const layout = layoutWriterShapeText("Texte très long à conserver intégralement dans cette forme", 180, 48, 18);
    expect(layout.fontSize).toBeLessThan(18);
    expect(layout.lines.join("")).toBe("Texte très long à conserver intégralement dans cette forme");
    expect(layout.lines.length * layout.lineHeight).toBeLessThanOrEqual(36.1);
  });

  it("préserve les espaces répétés, les tabulations, les lignes vides et les espaces de fin", () => {
    const source = "  Début  avec\\tune tabulation\\n\\nFin  ";
    const layout = layoutWriterShapeText(source, 1200, 600, 12);
    expect(layout.lines.join("\\n")).toBe(source);
  });
});

describe("galerie vectorielle Writer", () => {
  it("propose au moins cent formes distinctes inspirées des formes Office", () => {
    expect(WRITER_SHAPE_NAMES.length).toBeGreaterThanOrEqual(100);
    expect(new Set(WRITER_SHAPE_NAMES).size).toBe(WRITER_SHAPE_NAMES.length);
    const paths = WRITER_SHAPE_NAMES.map(name => writerShapeSvg({ shape: name }).path);
    expect(new Set(paths).size).toBe(WRITER_SHAPE_NAMES.length);
  });

  it("produit un tracé vectoriel exploitable pour chaque forme", () => {
    for (const name of WRITER_SHAPE_NAMES) {
      const shape = writerShapeSvg({ shape: name, width: 320, height: 180, fill: "#fff2cc" });
      expect(shape.name).toBe(name);
      expect(shape.path).toMatch(/^[mM]/);
      expect(shape.markup).toContain('stroke="#1e3a8a"');
      expect(shape.width).toBe(320);
      expect(shape.height).toBe(180);
    }
  });

  it("conserve un tracé libre vectoriel et rejette les commandes SVG dangereuses", () => {
    const drawing = writerShapeSvg({ shape: "Dessin libre", customPath: "M 2 4 L 80 50 L 150 90", width: 320, height: 180, stroke: "#0f766e" });
    expect(drawing.name).toBe("Dessin libre");
    expect(drawing.path).toBe("M 2 4 L 80 50 L 150 90");
    expect(drawing.markup).toContain(drawing.path);
    const unsafe = writerShapeSvg({ shape: "Dessin libre", customPath: "<script>alert(1)</script>" });
    expect(unsafe.path).not.toContain("<script>");
    expect(unsafe.name).toBe("Rectangle");
    expect(unsafe.path).toBeTruthy();
    for (const name of ["Dessin manuscrit", "Dessin au stylet", "Dessin au crayon"]) {
      const freehand = writerShapeSvg({ shape: name, customPath: "M 4 8 L 80 50 L 156 92" });
      expect(freehand.name).toBe(name);
      expect(freehand.path).toBe("M 4 8 L 80 50 L 156 92");
    }
  });
  it("conserve plusieurs traits disjoints d’un dessin manuscrit après export et réouverture", () => {
    const customPath = "M 4 8 L 20 24 L 36 40 M 72 12 L 90 30 M 120 60 L 150 92";
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Dessin manuscrit", customPath, width: 320, height: 180,
        stroke: "#0f766e", strokeWidth: 3, shapeId: "multi-stroke-roundtrip",
      } }] },
    });
    const initial = editor.getJSON().content?.[0]?.attrs;
    expect(initial?.["customPath"]).toBe(customPath);
    const svg = editor.view.dom.querySelector("svg.writer-vector-shape");
    expect(svg?.querySelector("path")?.getAttribute("d")).toBe(customPath);

    const savedHtml = editor.getHTML();
    expect(savedHtml).toContain('data-bersa-custom-path="M 4 8 L 20 24 L 36 40 M 72 12 L 90 30 M 120 60 L 150 92"');
    const reopened = new Editor({ extensions: [StarterKit, WriterShape], content: savedHtml });
    try {
      const restored = reopened.getJSON().content?.[0]?.attrs;
      expect(restored).toMatchObject({
        shape: "Dessin manuscrit", customPath, width: 320, height: 180,
        stroke: "#0f766e", strokeWidth: 3, shapeId: "multi-stroke-roundtrip",
      });
      const restoredSvg = reopened.view.dom.querySelector("svg.writer-vector-shape");
      expect(restoredSvg?.querySelector("path")?.getAttribute("d")).toBe(customPath);
    } finally {
      reopened.destroy();
    }
  });

  it("préserve les attributs d’une forme après export HTML et réouverture", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Étoile à 5 branches", width: 360, height: 180, fill: "#fff2cc",
        stroke: "#1e3a8a", strokeWidth: 6, rotation: 27, align: "right",
        text: "Titre de forme", textColor: "#b91c1c", textSize: 18,
        imageSrc: "https://example.com/shape-photo.png", shapeId: "shape-roundtrip", offsetX: 14, offsetY: -8,
      } }] },
    });
    const savedHtml = editor.getHTML();
    expect(savedHtml).toContain('data-bersa-shape="Étoile à 5 branches"');
    expect(savedHtml).toContain('data-bersa-fill="#fff2cc"');
    expect(savedHtml).toContain('data-bersa-stroke-width="6"');
    expect(savedHtml).toContain('data-bersa-rotation="27"');
    expect(savedHtml).toContain('data-bersa-align="right"');
    expect(savedHtml).toContain('data-bersa-text="Titre de forme"');
    expect(savedHtml).toContain('data-bersa-text-color="#b91c1c"');
    expect(savedHtml).toContain('data-bersa-text-size="18"');
    expect(savedHtml).toContain('data-bersa-image-src="https://example.com/shape-photo.png"');
    expect(savedHtml).toContain('data-bersa-shape-id="shape-roundtrip"');
    expect(savedHtml).toContain('data-bersa-offset-x="14"');
    expect(savedHtml).toContain('data-bersa-offset-y="-8"');

    const reopened = new Editor({ extensions: [StarterKit, WriterShape], content: savedHtml });
    try {
      let restored: Record<string, unknown> | null = null;
      reopened.state.doc.descendants(node => {
        if (node.type.name === "writerShape") restored = node.attrs as Record<string, unknown>;
      });
      expect(restored).toMatchObject({
        shape: "Étoile à 5 branches", width: 360, height: 180, fill: "#fff2cc",
        stroke: "#1e3a8a", strokeWidth: 6, rotation: 27, align: "right",
        text: "Titre de forme", textColor: "#b91c1c", textSize: 18,
        imageSrc: "https://example.com/shape-photo.png", shapeId: "shape-roundtrip", offsetX: 14, offsetY: -8,
      });
    } finally {
      reopened.destroy();
    }
  });

  it("affiche les formes sur la feuille avec un véritable élément du namespace SVG", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Triangle", width: 240, height: 150, fill: "#fff2cc",
        stroke: "#1e3a8a", strokeWidth: 4, shapeId: "shape-visible-paper",
      } }] },
    });
    const shape = editor.view.dom.querySelector("svg.writer-vector-shape");
    expect(shape).not.toBeNull();
    expect(shape?.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(shape?.querySelector("g > path")?.getAttribute("d")).toBeTruthy();
    expect(shape?.querySelector("g > path")?.getAttribute("fill")).toBe("#fff2cc");
    expect(shape?.getAttribute("data-bersa-vector-shape")).toBe("true");
  });

  it("évite les collisions de clipPath entre formes copiées avec le même identifiant", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [
        { type: "writerShape", attrs: { shape: "Triangle", shapeId: "copied-shape", imageSrc: "https://example.com/a.png" } },
        { type: "writerShape", attrs: { shape: "Étoile", shapeId: "copied-shape", imageSrc: "https://example.com/b.png" } },
      ] },
    });
    const clipIds = Array.from(editor.view.dom.querySelectorAll("svg.writer-vector-shape clipPath"))
      .map(clip => clip.getAttribute("id"));
    expect(clipIds).toHaveLength(2);
    expect(new Set(clipIds).size).toBe(2);
    const imageClipIds = Array.from(editor.view.dom.querySelectorAll("svg.writer-vector-shape image"))
      .map(image => image.getAttribute("clip-path"));
    expect(new Set(imageClipIds).size).toBe(2);
  });

  it("affiche les huit poignées à la sélection et garde les commandes de contour fermées", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 240, height: 150, stroke: "#1e3a8a", strokeWidth: 2,
        shapeId: "shape-edit-controls",
      } }] },
    });
    const position = 0;
    editor.commands.setNodeSelection(position);
    const wrapper = editor.view.dom.querySelector<HTMLElement>(".writer-shape-node");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelectorAll(".writer-shape-resize-handle")).toHaveLength(8);
    expect(wrapper?.querySelector<HTMLButtonElement>(".writer-shape-resize-handle")?.style.width).toBe("22px");
    expect(wrapper?.querySelector<HTMLButtonElement>('[aria-label="Redimensionner la forme nw"]')?.style.transform).toBe("translate(-50%,-50%)");
    expect(wrapper?.querySelector<HTMLButtonElement>('[aria-label="Redimensionner la forme se"]')?.style.transform).toBe("translate(-50%,-50%)");
    expect(wrapper?.style.width).toBe("240px");
    expect(wrapper?.style.maxWidth).toBe("100%");
    expect(wrapper?.querySelector("svg.writer-vector-shape")?.getAttribute("style")).toContain("width:100%");
    expect(wrapper?.querySelectorAll(".writer-shape-resize-handle")).toHaveLength(8);
    expect(wrapper?.querySelector(".writer-shape-rotate-command")).not.toBeNull();
    expect(wrapper?.querySelector('[aria-label="Tourner la forme de 15 degrés"]')).not.toBeNull();
    expect(wrapper?.querySelector('[aria-label="Écrire dans la forme"]')).not.toBeNull();
    expect(wrapper?.querySelector('[aria-label="Choisir une image depuis le téléphone"]')).not.toBeNull();
    expect(wrapper?.querySelector(".writer-shape-toolbar")).not.toBeNull();
    expect(wrapper?.querySelector('[aria-label="Couleur du contour"]')).not.toBeNull();
    expect(wrapper?.querySelector('[aria-label="Couleur de remplissage"]')).not.toBeNull();
    expect(wrapper?.querySelector<HTMLElement>(".writer-shape-toolbar")?.style.display).toBe("none");
    expect(wrapper?.querySelector('[aria-label="Basculer le remplissage transparent"]')).toHaveTextContent("Remplir");
    expect(wrapper?.querySelector<HTMLInputElement>('[aria-label="Épaisseur du contour"]')?.max).toBe("12");
    expect(wrapper?.querySelector<HTMLInputElement>('[aria-label="Taille du texte"]')?.min).toBe("8");
    expect(wrapper?.querySelector('[aria-label="Texte à l’intérieur de la forme"]')).not.toBeNull();
    expect(wrapper?.querySelector('[aria-label="Image à l’intérieur de la forme (URL HTTPS)"]')).not.toBeNull();
  });

  it("affiche les huit commandes contextuelles de forme dans l’ordre validé et réserve les réglages à Plus", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 240, height: 150, shapeId: "shape-contextual-toolbar",
      } }] },
    });
    const wrapper = editor.view.dom.querySelector<HTMLElement>(".writer-shape-node")!;
    const toolbar = wrapper.querySelector<HTMLElement>(".writer-shape-toolbar")!;
    const visible = Array.from(toolbar.querySelectorAll<HTMLButtonElement>("button"))
      .filter(button => !button.hidden)
      .map(button => button.textContent?.trim());
    expect(visible.slice(0, 9)).toEqual([
      "▧Remplissage", "◫Contour", "━Épaisseur", "↻Rotation",
      "TtTexte", "▣Image", "↔Position", "⋯Plus", "Supprimer",
    ]);
    expect(visible).toHaveLength(9);
    const remove = toolbar.querySelector<HTMLButtonElement>('[aria-label="Supprimer définitivement la forme sélectionnée du document"]');
    expect(remove).not.toBeNull();
    expect(remove?.querySelector("svg path[d='M3 6h18']")).not.toBeNull();
    toolbar.querySelector<HTMLButtonElement>('[aria-label="Afficher ou masquer les réglages supplémentaires"]')?.click();
    expect(toolbar.querySelector<HTMLInputElement>('[aria-label="Épaisseur du contour"]')?.hidden).toBe(false);
    expect(toolbar.querySelector<HTMLInputElement>('[aria-label="Texte à l’intérieur de la forme"]')?.hidden).toBe(false);
    toolbar.querySelector<HTMLButtonElement>('[aria-label="Supprimer définitivement la forme sélectionnée du document"]')?.click();
    expect(editor.getJSON().content?.some(node => node.type === "writerShape")).toBe(false);
  });

  it("rend les poignées visibles dès le toucher du contour sur mobile", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 240, height: 150, shapeId: "shape-border-touch",
      } }] },
    });
    const wrapper = editor.view.dom.querySelector<HTMLElement>(".writer-shape-node");
    const svg = wrapper?.querySelector<SVGSVGElement>("svg.writer-vector-shape");
    expect(wrapper).not.toBeNull();
    expect(svg).not.toBeNull();
    if (!wrapper || !svg) return;
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 240, bottom: 150, width: 240, height: 150,
      toJSON: () => ({}),
    } as DOMRect);
    wrapper.dispatchEvent(new MouseEvent("click", {
      bubbles: true, cancelable: true, clientX: 2, clientY: 2,
    }));
    expect(editor.isActive("writerShape")).toBe(true);
    expect(wrapper.querySelector<HTMLButtonElement>('[aria-label="Redimensionner la forme nw"]')?.style.display).toBe("block");
    expect(wrapper.querySelector<HTMLButtonElement>('[aria-label="Redimensionner la forme se"]')?.style.display).toBe("block");
  });

  it("permet d’ajouter du texte ou une image avec les commandes principales sans doublons", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 240, height: 150, text: "", imageSrc: "",
      } }] },
    });
    const wrapper = editor.view.dom.querySelector<HTMLElement>(".writer-shape-node");
    const toolbar = wrapper?.querySelector<HTMLElement>(".writer-shape-toolbar");
    const addText = wrapper?.querySelector<HTMLButtonElement>('[aria-label="Modifier le texte dans la forme"]');
    const addImage = wrapper?.querySelector<HTMLButtonElement>('[aria-label="Ajouter ou remplacer l’image dans la forme"]');
    const textEditor = wrapper?.querySelector<HTMLElement>('[aria-label="Écrire dans la forme"]');
    const fileInput = wrapper?.querySelector<HTMLInputElement>('[aria-label="Choisir une image depuis le téléphone"]');
    expect(addText).not.toBeNull();
    expect(addImage).not.toBeNull();
    expect(wrapper?.querySelectorAll('[aria-label="Ajouter un texte"],[aria-label="Ajouter une image"]')).toHaveLength(0);
    expect(fileInput?.style.display).toBe("none");
    if (toolbar) toolbar.style.display = "flex";
    addText?.click();
    expect(textEditor?.style.display).toBe("block");
    if (toolbar) toolbar.style.display = "flex";
    const openFilePicker = vi.spyOn(fileInput!, "click");
    addImage?.click();
    expect(openFilePicker).toHaveBeenCalledTimes(1);
  });

  it("permet de saisir du texte dans la forme et de la tourner par incréments", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 240, height: 150, rotation: 0, text: "",
        shapeId: "shape-interaction",
      } }] },
    });
    editor.commands.setNodeSelection(0);
    const wrapper = editor.view.dom.querySelector<HTMLElement>(".writer-shape-node");
    const textEditor = wrapper?.querySelector<HTMLElement>('[aria-label="Écrire dans la forme"]');
    expect(wrapper).not.toBeNull();
    expect(textEditor).not.toBeNull();
    expect(textEditor?.style.border).toBe("0px");
    expect(textEditor?.style.background).toBe("transparent");
    expect(textEditor?.style.boxShadow).toBe("none");

    const svg = wrapper?.querySelector<SVGSVGElement>("svg.writer-vector-shape");
    if (svg) vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 240, bottom: 150, width: 240, height: 150,
      toJSON: () => ({}),
    } as DOMRect);
    wrapper?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 120, clientY: 75 }));
    expect(textEditor?.style.display).toBe("block");
    if (textEditor) {
      textEditor.textContent = "Texte saisi dans la forme";
      textEditor.dispatchEvent(new FocusEvent("blur"));
    }
    expect(editor.getJSON().content?.[0]?.attrs?.["text"]).toBe("Texte saisi dans la forme");

    textEditor?.dispatchEvent(new FocusEvent("blur"));
    wrapper?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 2, clientY: 75 }));
    expect(wrapper?.querySelector<HTMLElement>(".writer-shape-toolbar")?.style.display).toBe("flex");
    const strokeInput = wrapper?.querySelector<HTMLInputElement>('[aria-label="Couleur du contour"]');
    expect(strokeInput).not.toBeNull();
    if (strokeInput) {
      strokeInput.value = "#ff0000";
      strokeInput.dispatchEvent(new Event("change", { bubbles: true }));
    }
    expect(editor.getJSON().content?.[0]?.attrs?.["stroke"]).toBe("#ff0000");

    const rotate = wrapper?.querySelector<HTMLButtonElement>(".writer-shape-rotate-command");
    expect(rotate).not.toBeNull();
    rotate?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(editor.getJSON().content?.[0]?.attrs?.["rotation"]).toBe(15);
  });

  it("affiche la police et l’alignement importés dès l’ouverture de l’éditeur de forme", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", text: "Texte importé", textFontFamily: "Georgia",
        textAlign: "left", textSize: 16, shapeId: "shape-imported-text-style",
      } }] },
    });
    const textEditor = editor.view.dom.querySelector<HTMLElement>('[aria-label="Écrire dans la forme"]');
    expect(textEditor?.style.fontFamily).toBe("Georgia");
    expect(textEditor?.style.textAlign).toBe("left");
    expect(textEditor?.style.fontSize).toBe("16px");
  });

  it("conserve intégralement un texte de forme de plus de 12 000 caractères par les deux éditeurs", () => {
    const longText = "Texte long de forme ".repeat(700).trim();
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 360, height: 180, text: "",
        shapeId: "shape-long-text",
      } }] },
    });
    editor.commands.setNodeSelection(0);
    const wrapper = editor.view.dom.querySelector<HTMLElement>(".writer-shape-node");
    const textEditor = wrapper?.querySelector<HTMLElement>('[aria-label="Écrire dans la forme"]');
    expect(textEditor).not.toBeNull();
    if (!textEditor || !wrapper) return;

    textEditor.textContent = longText;
    textEditor.dispatchEvent(new FocusEvent("blur"));
    expect(editor.getJSON().content?.[0]?.attrs?.["text"]).toBe(longText);
    expect(editor.getHTML()).toContain(longText);

    const toolbar = wrapper.querySelector<HTMLElement>(".writer-shape-toolbar");
    if (toolbar) toolbar.style.display = "flex";
    const textInput = wrapper.querySelector<HTMLInputElement>('[aria-label="Texte à l’intérieur de la forme"]');
    expect(textInput).not.toBeNull();
    if (!textInput) return;
    textInput.value = longText;
    textInput.dispatchEvent(new Event("change", { bubbles: true }));
    expect(editor.getJSON().content?.[0]?.attrs?.["text"]).toBe(longText);
  });

  it("redimensionne la forme dans les huit directions", () => {
    const cases = [
      ["nw", 230, 130, 10, 20], ["n", 240, 130, 0, 20], ["ne", 250, 130, 0, 20], ["e", 250, 150, 0, 0],
      ["se", 250, 170, 0, 0], ["s", 240, 170, 0, 0], ["sw", 230, 170, 10, 0], ["w", 230, 150, 10, 0],
    ] as const;
    for (const [direction, expectedWidth, expectedHeight, expectedOffsetX, expectedOffsetY] of cases) {
      const instance = new Editor({
        extensions: [StarterKit, WriterShape],
        content: { type: "doc", content: [{ type: "writerShape", attrs: {
          shape: "Rectangle", width: 240, height: 150, shapeId: `resize-${direction}`,
        } }] },
      });
      try {
        instance.commands.setNodeSelection(0);
        const handle = instance.view.dom.querySelector<HTMLButtonElement>(
          `[aria-label="Redimensionner la forme ${direction}"]`,
        );
        expect(handle).not.toBeNull();
        handle?.dispatchEvent(new MouseEvent("pointerdown", {
          bubbles: true, cancelable: true, clientX: 100, clientY: 100,
        }));
        window.dispatchEvent(new MouseEvent("pointermove", {
          bubbles: true, clientX: 110, clientY: 120,
        }));
        window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
        const attrs = instance.getJSON().content?.[0]?.attrs;
        expect(attrs?.["width"]).toBe(expectedWidth);
        expect(attrs?.["height"]).toBe(expectedHeight);
        expect(attrs?.["offsetX"]).toBe(expectedOffsetX);
        expect(attrs?.["offsetY"]).toBe(expectedOffsetY);
      } finally {
        instance.destroy();
      }
    }
  });

  it("compense le zoom du papier pendant le redimensionnement tactile", () => {
    const instance = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 240, height: 150, shapeId: "resize-zoom",
      } }] },
    });
    try {
      instance.commands.setNodeSelection(0);
      const wrapper = instance.view.dom.querySelector<HTMLElement>(".writer-shape-node");
      const handle = instance.view.dom.querySelector<HTMLButtonElement>('[aria-label="Redimensionner la forme e"]');
      expect(wrapper).not.toBeNull();
      expect(handle).not.toBeNull();
      if (!wrapper || !handle) return;
      Object.defineProperty(wrapper, "getBoundingClientRect", { configurable: true, value: () => ({
        x: 0, y: 0, left: 0, top: 0, right: 480, bottom: 300, width: 480, height: 300,
        toJSON: () => ({}),
      } as DOMRect) });
      handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientX: 100, clientY: 100 }));
      window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 120, clientY: 120 }));
      window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
      expect(instance.getJSON().content?.[0]?.attrs).toMatchObject({ width: 250, height: 150 });
    } finally {
      instance.destroy();
    }
  });

  it("maintient l’image dans le contour de la forme, même après rotation", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle arrondi", width: 280, height: 160, fill: "#fff2cc",
        stroke: "#2563eb", imageSrc: "https://example.com/photo.png", rotation: 35,
        text: "Titre\nDeuxième ligne", textColor: "#b91c1c", textSize: 18,
      } }] },
    });
    const svg = editor.view.dom.querySelector("svg.writer-vector-shape");
    const image = svg?.querySelector("image");
    const clip = svg?.querySelector("clipPath");
    const group = svg?.querySelector("g");
    expect(image?.getAttribute("href")).toBe("https://example.com/photo.png");
    expect(image?.getAttribute("x")).toBe("0");
    expect(image?.getAttribute("y")).toBe("0");
    expect(image?.getAttribute("width")).toBe("160");
    expect(image?.getAttribute("height")).toBe("100");
    expect(image?.getAttribute("preserveAspectRatio")).toBe("xMidYMid slice");
    expect(image?.getAttribute("clip-path")).toBe(`url(#${clip?.getAttribute("id")})`);
    expect(clip?.getAttribute("clipPathUnits")).toBe("userSpaceOnUse");
    expect(clip?.hasAttribute("transform")).toBe(false);
    expect(group?.getAttribute("transform")).toBe("rotate(35 80 50)");
    expect(svg?.querySelector("g > path")?.getAttribute("fill")).toBe("none");
    expect(svg?.querySelectorAll("text tspan")).toHaveLength(2);
    expect(svg?.querySelector("text")?.getAttribute("fill")).toBe("#b91c1c");
    expect(svg?.querySelector("text")?.getAttribute("font-size")).toBe("18");

    const exported = editor.getHTML();
    const exportedSvg = new DOMParser().parseFromString(exported, "text/html").querySelector("svg.writer-vector-shape");
    const exportedClip = exportedSvg?.querySelector("clipPath");
    const exportedGroup = exportedSvg?.querySelector("g");
    const exportedImage = exportedGroup?.querySelector("image");
    expect(exportedImage?.getAttribute("width")).toBe("160");
    expect(exportedImage?.getAttribute("height")).toBe("100");
    expect(exportedClip?.getAttribute("clipPathUnits")).toBe("userSpaceOnUse");
    expect(exportedClip?.hasAttribute("transform")).toBe(false);
    expect(exportedGroup?.getAttribute("transform")).toBe("rotate(35 80 50)");
    expect(exportedImage?.getAttribute("clip-path")).toBe(`url(#${exportedClip?.getAttribute("id")})`);
  });

  it("attribue un masque distinct aux images de formes copiées à l’export", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [
        { type: "writerShape", attrs: { shape: "Triangle", shapeId: "copie-identique", imageSrc: "https://example.com/a.png" } },
        { type: "writerShape", attrs: { shape: "Étoile", shapeId: "copie-identique", imageSrc: "https://example.com/b.png" } },
      ] },
    });
    const exported = new DOMParser().parseFromString(editor.getHTML(), "text/html");
    const shapes = Array.from(exported.querySelectorAll("svg.writer-vector-shape"));
    const clipIds = shapes.map(shape => shape.querySelector("clipPath")?.getAttribute("id"));
    const imageClipRefs = shapes.map(shape => shape.querySelector("image")?.getAttribute("clip-path"));
    expect(shapes).toHaveLength(2);
    expect(new Set(clipIds).size).toBe(2);
    expect(imageClipRefs).toEqual(clipIds.map(id => `url(#${id})`));
  });

  it("applique et conserve le remplissage, l’épaisseur et la mise en forme du texte", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "writerShape", attrs: {
        shape: "Rectangle", width: 240, height: 150, fill: "none", strokeWidth: 2,
        text: "Avant", textColor: "#172033", textSize: 12, shapeId: "shape-format-controls",
      } }] },
    });
    editor.commands.setNodeSelection(0);
    const wrapper = editor.view.dom.querySelector<HTMLElement>(".writer-shape-node");
    expect(wrapper).not.toBeNull();

    const change = (label: string, value: string) => {
      const input = wrapper?.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
      expect(input).not.toBeNull();
      if (input) {
        input.value = value;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    };

    change("Couleur de remplissage", "#fff2cc");
    expect(editor.getJSON().content?.[0]?.attrs?.["fill"]).toBe("#fff2cc");
    const toggle = wrapper?.querySelector<HTMLButtonElement>('[aria-label="Basculer le remplissage transparent"]');
    expect(toggle).not.toBeNull();
    toggle?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(editor.getJSON().content?.[0]?.attrs?.["fill"]).toBe("none");
    toggle?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(editor.getJSON().content?.[0]?.attrs?.["fill"]).toBe("#fff2cc");

    change("Épaisseur du contour", "5");
    change("Couleur du texte", "#b91c1c");
    change("Taille du texte", "20");
    change("Texte à l’intérieur de la forme", "Titre validé");
    expect(editor.getJSON().content?.[0]?.attrs).toMatchObject({
      strokeWidth: 5, textColor: "#b91c1c", textSize: 20, text: "Titre validé",
    });
    const svg = editor.view.dom.querySelector("svg.writer-vector-shape");
    expect(svg?.querySelector("g > path")?.getAttribute("fill")).toBe("#fff2cc");
    expect(svg?.querySelector("text")?.getAttribute("fill")).toBe("#b91c1c");
    expect(svg?.querySelector("text")?.getAttribute("font-size")).toBe("20");
  });

  it("propose au moins 100 formes vectorielles Word-like", () => {
    expect(WRITER_SHAPE_NAMES.length).toBeGreaterThanOrEqual(100);
  });

  it("utilise un contour fin par défaut pour les formes insérées", () => {
    expect(writerShapeSvg({}).strokeWidth).toBe(2);
  });

  it("protège les noms inconnus et les dimensions hors limites", () => {
    const shape = writerShapeSvg({ shape: "forme inconnue", width: 5000, height: 1 });
    expect(shape.name).toBe("Rectangle");
    expect(shape.width).toBe(1200);
    expect(shape.height).toBe(24);
  });
  it("conserve rotation et alignement dans le tracé vectoriel", () => {
    const shape = writerShapeSvg({ shape: "Flèche", rotation: 45, align: "right" });
    expect(shape.markup).toContain('rotate(45 80 50)');
    expect(shape.rotation).toBe(45);
    expect(shape.align).toBe("right");
  });

  it("insère une forme comme vrai nœud du document et la conserve dans le HTML", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Avant" }] }] },
    });
    editor.commands.setTextSelection(3);
    const shapeId = "shape-integration-test";
    const inserted = editor.chain().focus().insertContent({
      type: "writerShape",
      attrs: { shape: "Triangle", width: 240, height: 150, fill: "none", stroke: "#1e3a8a", strokeWidth: 4, shapeId },
    }).run();

    expect(inserted).toBe(true);
    const shapePosition: { value: number | null } = { value: null };
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "writerShape" && node.attrs["shapeId"] === shapeId) {
        shapePosition.value = pos;
        return false;
      }
      return true;
    });
    expect(shapePosition.value).not.toBeNull();
    expect(editor.getHTML()).toContain('data-bersa-vector-shape="true"');
    expect(editor.getHTML()).toContain('data-bersa-shape="Triangle"');
    expect(editor.getHTML()).toContain('data-bersa-shape-id="shape-integration-test"');
    if (shapePosition.value !== null) {
      editor.commands.setNodeSelection(shapePosition.value);
      expect(editor.isActive("writerShape")).toBe(true);
    }
  });

  it("réorganise une forme sélectionnée vers le haut et le bas du document", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: {
        type: "doc",
        content: [
          { type: "writerShape", attrs: { shape: "Rectangle" } },
          { type: "paragraph", content: [{ type: "text", text: "Bloc intermédiaire" }] },
          { type: "writerShape", attrs: { shape: "Cercle" } },
        ],
      },
    });
    let circlePosition = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "writerShape" && node.attrs["shape"] === "Cercle") circlePosition = pos;
    });
    const blockOrder = () => editor!.state.doc.content.content.map(node => node.type.name);
    expect(blockOrder().slice(0, 3)).toEqual(["writerShape", "paragraph", "writerShape"]);
    editor.commands.setNodeSelection(circlePosition);
    expect(moveWriterShape(editor, "up")).toBe(true);
    expect(blockOrder().slice(0, 3)).toEqual(["writerShape", "writerShape", "paragraph"]);
    expect(moveWriterShape(editor, "down")).toBe(true);
    expect(blockOrder().slice(0, 3)).toEqual(["writerShape", "paragraph", "writerShape"]);
  });

});
