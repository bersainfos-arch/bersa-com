import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { WriterPageNode } from "@/lib/writer-page-node";
import { createWriterImageNodeView } from "@/lib/writer-image-node-view";

const WriterDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "writerPage+",
});

const WriterImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: { default: null },
      height: { default: null },
      writerRotation: { default: 0 },
      writerCrop: { default: "0,0,0,0" },
      writerPosition: { default: "inline" },
      writerOffsetX: { default: 0 },
      writerOffsetY: { default: 0 },
    };
  },
  addNodeView() {
    return ({ node, editor, getPos }) => createWriterImageNodeView(node, editor.view, getPos);
  },
});

describe("rognage attaché au vrai contenu de la feuille", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  it("attend les dimensions intrinsèques avant de fixer le cadre de la photo", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png" } }] }] }],
      },
    });
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const wrapper = image.closest<HTMLElement>(".writer-image-node")!;
    const pageContent = image.closest(".writer-page-node-content") as HTMLElement;
    Object.defineProperty(pageContent, "clientWidth", { configurable: true, value: 600 });

    // Avant load, aucune taille fictive ne doit être imposée au cadre.
    expect(image.style.width).toBe("");
    expect(image.style.height).toBe("");
    expect(wrapper.style.width).toBe("auto");

    Object.defineProperty(image, "naturalWidth", { configurable: true, value: 1200 });
    Object.defineProperty(image, "naturalHeight", { configurable: true, value: 800 });
    image.dispatchEvent(new Event("load"));

    expect(image.style.width).toBe("600px");
    expect(image.style.height).toBe("400px");
  });

  it("affiche uniquement les huit commandes photo principales dans l’ordre validé", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png" } }] }] }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const toolbar = editor.view.dom.querySelector<HTMLElement>(".writer-image-node-toolbar")!;
    const labels = Array.from(toolbar.querySelectorAll<HTMLButtonElement>("button"))
      .filter(button => !button.hidden)
      .map(button => button.textContent?.trim());
    expect(labels.slice(0, 8)).toEqual([
      "✂Rogner", "↻Tourner", "▧Remplacer", "×Supprimer",
      "☷Habillage", "↔Taille", "◯Forme", "⋯Plus",
    ]);
    expect(labels).toHaveLength(8);
  });

  it("garde le cadre de sélection à la largeur intrinsèque de l’image en habillage flottant", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png", writerWrap: "square" } }] }] }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const imageNode = editor.view.dom.querySelector<HTMLElement>(".writer-image-node");
    expect(imageNode?.style.width).toBe("auto");
    expect(imageNode?.style.maxWidth).toBe("100%");
    expect(imageNode?.style.minWidth).toBe("0");
    expect(imageNode?.style.display).toBe("inline-flex");
  });
  it("centre réellement le conteneur de l’image sur la feuille", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png", writerPosition: "center" } }] }] }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const imageNode = editor.view.dom.querySelector<HTMLElement>(".writer-image-node");
    expect(imageNode?.style.display).toBe("flex");
    // JSDOM ne calcule pas fit-content ; la largeur intrinsèque est appliquée après le chargement réel. 
    expect(imageNode?.style.width).toBe("auto");
    expect(imageNode?.style.margin).toBe("8px auto");
    expect(imageNode?.style.float).toBe("none");
  });

  it("sélectionne l’image sans sélectionner le texte et permet de la déplacer sur la feuille", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [
          { type: "text", text: "Avant " },
          { type: "image", attrs: { src: "/photo.png", writerOffsetX: 0, writerOffsetY: 0 } },
          { type: "text", text: " après" },
        ] }] }],
      },
    });
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const wrapper = image.closest<HTMLElement>(".writer-image-node")!;
    const pointer = (type: string, x: number, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { button: { value: 0 }, pointerId: { value: 7 }, clientX: { value: x }, clientY: { value: y } });
      return event;
    };
    let imagePosition = -1;
    editor!.state.doc.descendants((candidate, position) => { if (candidate.type.name === "image") imagePosition = position; });
    editor!.view.dispatch(editor!.state.tr.setSelection(NodeSelection.create(editor!.state.doc, imagePosition)));
    const moveHandle = wrapper.querySelector<HTMLButtonElement>(".writer-image-node-move")!;
    moveHandle.dispatchEvent(pointer("pointerdown", 10, 20));
    document.dispatchEvent(pointer("pointermove", 42, 55));
    document.dispatchEvent(pointer("pointerup", 42, 55));
    let movedAttrs: Record<string, unknown> | undefined;
    editor!.state.doc.descendants(candidate => { if (candidate.type.name === "image") movedAttrs = candidate.attrs; });
    expect(movedAttrs?.["writerOffsetX"]).toBe(32);
    expect(movedAttrs?.["writerOffsetY"]).toBe(35);
    expect(wrapper.style.transform).toBe("translate(32px, 35px)");
  });

  it("bloque le déplacement de l’image aux limites du vrai papier", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [
          { type: "image", attrs: { src: "/photo.png", writerOffsetX: 0, writerOffsetY: 0 } },
        ] }] }],
      },
    });
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const wrapper = image.closest<HTMLElement>(".writer-image-node")!;
    const pageContent = image.closest<HTMLElement>(".writer-page-node-content")!;
    const rect = (left: number, top: number, width: number, height: number) => ({
      x: left, y: top, left, top, right: left + width, bottom: top + height, width, height,
      toJSON: () => ({}),
    });
    pageContent.getBoundingClientRect = () => rect(100, 200, 400, 500) as DOMRect;
    wrapper.getBoundingClientRect = () => rect(150, 250, 100, 100) as DOMRect;
    let imagePosition = -1;
    editor!.state.doc.descendants((candidate, position) => { if (candidate.type.name === "image") imagePosition = position; });
    editor!.view.dispatch(editor!.state.tr.setSelection(NodeSelection.create(editor!.state.doc, imagePosition)));
    const moveHandle = wrapper.querySelector<HTMLButtonElement>(".writer-image-node-move")!;
    const pointer = (type: string, x: number, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { button: { value: 0 }, pointerId: { value: 9 }, clientX: { value: x }, clientY: { value: y } });
      return event;
    };
    moveHandle.dispatchEvent(pointer("pointerdown", 10, 20));
    document.dispatchEvent(pointer("pointermove", 2000, 2000));
    document.dispatchEvent(pointer("pointerup", 2000, 2000));
    let movedAttrs: Record<string, unknown> | undefined;
    editor!.state.doc.descendants(candidate => { if (candidate.type.name === "image") movedAttrs = candidate.attrs; });
    // 14 px sont réservés aux poignées tactiles : le cadre reste intégralement dans la feuille.
    expect(movedAttrs?.["writerOffsetX"]).toBe(236);
    expect(movedAttrs?.["writerOffsetY"]).toBe(336);
    expect(wrapper.style.transform).toBe("translate(236px, 336px)");
  });

  it("monte le cadre de rognage dans le nœud image du contenu de page", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageId: "paper-1" },
          content: [{
            type: "paragraph",
            content: [{ type: "image", attrs: { src: "/photo.png", alt: "Photo de test", writerCrop: "0,0,0,0", writerRotation: 0 } }],
          }],
        }],
      },
    });

    const imagePosition = (() => {
      let found = -1;
      editor!.state.doc.descendants((node, position) => {
        if (node.type.name === "image") found = position;
      });
      return found;
    })();
    expect(imagePosition).toBeGreaterThan(-1);
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));

    const imageNode = editor.view.dom.querySelector(".writer-page-node-content .writer-image-node");
    expect(imageNode).not.toBeNull();
    expect(imageNode?.parentElement?.closest(".writer-page-node")).not.toBeNull();
    expect(imageNode?.querySelector(".writer-image-node-crop-region")).not.toBeNull();
    expect(imageNode?.querySelector(".writer-image-node-controls")?.hasAttribute("hidden")).toBe(false);
    expect(imageNode?.querySelectorAll(".writer-image-node-handle")).toHaveLength(8);
    expect(editor.view.dom.querySelector(".writer-paper-image-handles")).toBeNull();
  });

  it("enregistre un geste de rognage dans le document, en une seule validation", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png", writerRotation: 0, writerCrop: "0,0,0,0" } }] }],
        }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => {
      if (node.type.name === "image") imagePosition = position;
    });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    image.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100,
      toJSON: () => ({}),
    });
    const handle = editor.view.dom.querySelector<HTMLButtonElement>(".writer-image-node-e")!;
    const pointerEvent = (type: string, x: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        clientX: { value: x },
        clientY: { value: 0 },
        pointerId: { value: 1 },
      });
      return event;
    };
    handle.dispatchEvent(pointerEvent("pointerdown", 0));
    document.dispatchEvent(pointerEvent("pointermove", -20));
    expect(image.style.clipPath).not.toBe("inset(0% 0% 0% 0%)");
    document.dispatchEvent(pointerEvent("pointerup", -20));
    const updated = editor.state.doc.nodeAt(imagePosition);
    expect(updated?.attrs["writerCrop"]).not.toBe("0,0,0,0");
    expect(image.style.clipPath).not.toBe("inset(0% 0% 0% 0%)");
  });

  it("redimensionne le cadre de page selon l’encombrement réel après rotation", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{
          type: "image", attrs: { src: "/photo.png", width: 120, height: 60, writerRotation: 90 },
        }] }] }],
      },
    });
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const frame = image.closest<HTMLElement>(".writer-image-node")!;
    expect(image.style.width).toBe("120px");
    expect(image.style.height).toBe("60px");
    expect(frame.style.width).toBe("60px");
    expect(frame.style.height).toBe("120px");
  });

  it("préserve les dimensions intrinsèques de la photo lorsque son cadre est tourné", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{
          type: "image", attrs: { src: "/photo-tournee.png", width: 120, height: 60, writerRotation: 90 },
        }] }] }],
      },
    });
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const frame = image.closest<HTMLElement>(".writer-image-node")!;
    expect(image.style.width).toBe("120px");
    expect(image.style.height).toBe("60px");
    expect(image.style.maxWidth).toBe("none");
    expect(frame.style.width).toBe("60px");
    expect(frame.style.height).toBe("120px");
  });

  it("ne présente qu’une commande de rotation sur l’image et enregistre le pivot", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png", writerRotation: 0 } }] }] }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const controls = editor.view.dom.querySelector(".writer-image-node-controls")!;
    const rotateButtons = controls.querySelectorAll<HTMLButtonElement>('[aria-label="Pivoter l’image de 90 degrés"]');
    expect(rotateButtons).toHaveLength(1);
    rotateButtons[0]?.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
    rotateButtons[0]?.click();
    let rotation: unknown;
    editor.state.doc.descendants(node => { if (node.type.name === "image") rotation = node.attrs["writerRotation"]; });
    expect(rotation).toBe(90);
  });

  it("ajuste l’image à toute la surface utile de la page sans dépasser ses proportions", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png", writerRotation: 0 } }] }] }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const pageContent = image.closest(".writer-page-node-content") as HTMLElement;
    Object.defineProperty(pageContent, "clientWidth", { configurable: true, value: 600 });
    Object.defineProperty(pageContent, "clientHeight", { configurable: true, value: 900 });
    Object.defineProperty(image, "naturalWidth", { configurable: true, value: 1200 });
    Object.defineProperty(image, "naturalHeight", { configurable: true, value: 800 });
    const fit = editor.view.dom.querySelector<HTMLButtonElement>('.writer-image-node-toolbar button[title="Ajuster l’image à toute la largeur utile du papier"]')!;
    fit.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
    fit.click();
    let saved: Record<string, unknown> | null = null;
    editor.state.doc.descendants(node => { if (node.type.name === "image") saved = node.attrs; });
    expect(saved?.["width"]).toBe(600);
    expect(saved?.["height"]).toBe(400);
  });

  it("recalcule la taille d’une image lorsque le papier change de largeur sans modifier ses dimensions enregistrées", async () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo-responsive.png", width: 500, height: 250 } }] }] }],
      },
    });
    await Promise.resolve();
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const pageContent = image.closest(".writer-page-node-content") as HTMLElement;
    let availableWidth = 600;
    Object.defineProperty(pageContent, "clientWidth", { configurable: true, get: () => availableWidth });
    Object.defineProperty(pageContent, "clientHeight", { configurable: true, value: 900 });

    availableWidth = 300;
    editor.view.dom.dispatchEvent(new Event("writer-layout-change"));
    expect(image.style.width).toBe("300px");
    expect(image.style.height).toBe("150px");

    availableWidth = 700;
    editor.view.dom.dispatchEvent(new Event("writer-layout-change"));
    expect(image.style.width).toBe("500px");
    expect(image.style.height).toBe("250px");

    let saved: Record<string, unknown> | null = null;
    editor.state.doc.descendants(node => { if (node.type.name === "image") saved = node.attrs; });
    expect(saved?.["width"]).toBe(500);
    expect(saved?.["height"]).toBe(250);
  });

  it("adapte automatiquement une photo portrait importée aux dimensions utiles de la page", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/portrait-importee.png" } }] }] }],
      },
    });
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const frame = image.closest<HTMLElement>(".writer-image-node")!;
    const pageContent = image.closest(".writer-page-node-content") as HTMLElement;
    Object.defineProperty(pageContent, "clientWidth", { configurable: true, value: 600 });
    Object.defineProperty(pageContent, "clientHeight", { configurable: true, value: 500 });
    Object.defineProperty(image, "naturalWidth", { configurable: true, value: 1200 });
    Object.defineProperty(image, "naturalHeight", { configurable: true, value: 2400 });
    image.dispatchEvent(new Event("load"));
    expect(image.style.width).toBe("250px");
    expect(image.style.height).toBe("500px");
    expect(frame.style.width).toBe("250px");
    expect(frame.style.height).toBe("500px");
    expect(Number.parseFloat(image.style.width) / Number.parseFloat(image.style.height)).toBeCloseTo(0.5);
  });

  it("respecte les dimensions CSS en pourcentage d’une image importée", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/import-css.png", width: "50%" } }] }] }],
      },
    });
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const pageContent = image.closest(".writer-page-node-content") as HTMLElement;
    Object.defineProperty(pageContent, "clientWidth", { configurable: true, value: 600 });
    Object.defineProperty(pageContent, "clientHeight", { configurable: true, value: 900 });
    Object.defineProperty(image, "naturalWidth", { configurable: true, value: 1200 });
    Object.defineProperty(image, "naturalHeight", { configurable: true, value: 800 });
    image.dispatchEvent(new Event("load"));
    expect(image.style.width).toBe("300px");
    expect(image.style.height).toBe("200px");
  });

  it("redimensionne l’image sur la feuille et conserve ses proportions", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png", width: 100, height: 100, writerRotation: 0, writerCrop: "0,0,0,0" } }] }] }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    image.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100,
      toJSON: () => ({}),
    });
    const handle = editor.view.dom.querySelector<HTMLButtonElement>(".writer-image-node-resize-se")!;
    const pointerEvent = (type: string, x: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { clientX: { value: x }, clientY: { value: 0 }, pointerId: { value: 2 } });
      return event;
    };
    handle.dispatchEvent(pointerEvent("pointerdown", 0));
    document.dispatchEvent(pointerEvent("pointermove", 40));
    expect(image.style.width).toBe("140px");
    expect(image.style.height).toBe("140px");
    document.dispatchEvent(pointerEvent("pointerup", 40));
    let saved: Record<string, unknown> | null = null;
    editor.state.doc.descendants(node => { if (node.type.name === "image") saved = node.attrs; });
    expect(saved?.["width"]).toBe(140);
    expect(saved?.["height"]).toBe(140);
  });


  it("réduit réellement le cadre affiché au rognage et restaure l’image entière en mode cadrage", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{
            type: "image",
            attrs: { src: "/photo.png", width: 200, height: 100, writerCrop: "10,30,30,10" },
          }] }],
        }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    expect(image.style.width).toBe("120px");
    expect(image.style.height).toBe("60px");
    expect(image.style.objectFit).toBe("cover");
    expect(image.style.objectPosition).toBe("25% 25%");

    const crop = editor.view.dom.querySelector<HTMLButtonElement>('.writer-image-node-toolbar button[aria-label="Activer le rognage"]')!;
    crop.click();
    expect(image.style.width).toBe("200px");
    expect(image.style.height).toBe("100px");
    expect(image.style.objectFit).toBe("fill");
    crop.click();
    expect(image.style.width).toBe("120px");
    expect(image.style.height).toBe("60px");
  });

  it("affiche les quatre poignées de redimensionnement aux coins du cadre", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/portrait.png", width: 80, height: 160 } }] }] }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    expect(editor.view.dom.querySelectorAll(".writer-image-node-resize")).toHaveLength(4);
    for (const corner of ["nw", "ne", "se", "sw"]) {
      expect(editor.view.dom.querySelector(`.writer-image-node-resize-${corner}`)).not.toBeNull();
    }
  });

  it("met à jour largeur et hauteur du cadre en direct depuis le coin supérieur gauche d’une photo verticale", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{ type: "writerPage", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/portrait.png", width: 80, height: 160, writerRotation: 0 } }] }] }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const frame = image.closest<HTMLElement>(".writer-image-node")!;
    image.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 80, bottom: 160, width: 80, height: 160,
      toJSON: () => ({}),
    });
    const handle = editor.view.dom.querySelector<HTMLButtonElement>(".writer-image-node-resize-nw")!;
    const pointerEvent = (type: string, x: number, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { clientX: { value: x }, clientY: { value: y }, pointerId: { value: 9 } });
      return event;
    };
    handle.dispatchEvent(pointerEvent("pointerdown", 0, 0));
    document.dispatchEvent(pointerEvent("pointermove", -20, -40));
    expect(image.style.width).toBe("100px");
    expect(image.style.height).toBe("200px");
    expect(frame.style.width).toBe("100px");
    expect(frame.style.height).toBe("200px");
    document.dispatchEvent(pointerEvent("pointerup", -20, -40));
    const updatedImages: Array<{ attrs: Record<string, unknown> }> = [];
    editor.state.doc.descendants(node => {
      if (node.type.name === "image") updatedImages.push(node as unknown as { attrs: Record<string, unknown> });
    });
    expect(updatedImages[0]?.attrs["width"]).toBe(100);
    expect(updatedImages[0]?.attrs["height"]).toBe(200);
  });

  it("limite le redimensionnement à la largeur et à la hauteur utiles de la feuille", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{
            type: "image",
            attrs: { src: "/photo.png", width: 100, height: 200, writerRotation: 0 },
          }] }],
        }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => { if (node.type.name === "image") imagePosition = position; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image")!;
    const pageContent = image.closest(".writer-page-node-content") as HTMLElement;
    Object.defineProperty(pageContent, "clientWidth", { configurable: true, value: 100 });
    Object.defineProperty(pageContent, "clientHeight", { configurable: true, value: 100 });
    image.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 200, width: 100, height: 200,
      toJSON: () => ({}),
    });
    const handle = editor.view.dom.querySelector<HTMLButtonElement>(".writer-image-node-resize-se")!;
    const pointerEvent = (type: string, x: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { clientX: { value: x }, clientY: { value: 0 }, pointerId: { value: 3 } });
      return event;
    };
    handle.dispatchEvent(pointerEvent("pointerdown", 0));
    document.dispatchEvent(pointerEvent("pointermove", 500));
    expect(image.style.width).toBe("50px");
    expect(image.style.height).toBe("100px");
    document.dispatchEvent(pointerEvent("pointerup", 500));
    let saved: Record<string, unknown> | null = null;
    editor.state.doc.descendants(node => { if (node.type.name === "image") saved = node.attrs; });
    expect(saved?.["width"]).toBe(50);
    expect(saved?.["height"]).toBe(100);
  });

});
