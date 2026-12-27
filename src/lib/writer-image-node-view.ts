import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import type { EditorView, NodeView } from "@tiptap/pm/view";
import {
  parseWriterCrop,
  resolveWriterImageDimension,
  serializeWriterCrop,
  updateWriterCropFromDrag,
  type WriterCropHandle,
} from "./writer-image-model";

const HANDLES: readonly WriterCropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

// Normalise les petites erreurs de précision trigonométrique avant écriture CSS.
const toCssPixels = (value: number) => `${Math.round(value * 1000) / 1000}px`;

function setImageAttributes(image: HTMLImageElement, node: ProseMirrorNode) {
  const attrs = node.attrs as Record<string, unknown>;
  if (typeof attrs["src"] === "string") {
    if (image.getAttribute("src") !== attrs["src"]) image.src = attrs["src"];
  } else image.removeAttribute("src");
  for (const key of ["alt", "title"] as const) {
    const value = attrs[key];
    if (typeof value === "string" && value) image.setAttribute(key, value);
    else image.removeAttribute(key);
  }
  if (attrs["width"] != null) image.style.width = typeof attrs["width"] === "number" ? `${attrs["width"]}px` : String(attrs["width"]);
  else image.style.removeProperty("width");
  if (attrs["height"] != null) image.style.height = typeof attrs["height"] === "number" ? `${attrs["height"]}px` : String(attrs["height"]);
  else image.style.removeProperty("height");
  const rotation = Number(attrs["writerRotation"]) || 0;
  image.style.transform = rotation ? `rotate(${rotation}deg)` : "";
  image.style.clipPath = "none";
  const filters: Record<string, string> = {
    grayscale: "grayscale(1)", sepia: "sepia(1)", vivid: "saturate(1.7) contrast(1.08)",
    warm: "sepia(.25) saturate(1.2)", cool: "hue-rotate(18deg) saturate(.9)",
  };
  image.style.filter = filters[String(attrs["writerFilter"])] || "";
  const shape = String(attrs["writerShape"] || "original");
  const cornerRadius = Math.max(0, Math.min(100, Number(attrs["writerCornerRadius"] ?? 0) || 0));
  image.style.borderRadius = shape === "circle" ? "50%" : shape === "oval" ? "50% / 35%" : cornerRadius ? `${cornerRadius}px` : "0";
  image.style.objectFit = shape === "original" ? "" : "cover";
  image.style.aspectRatio = shape === "square" || shape === "circle" ? "1 / 1" : "";
  const flipX = attrs["writerFlipH"] ? -1 : 1;
  const flipY = attrs["writerFlipV"] ? -1 : 1;
  image.style.transform = `rotate(${rotation}deg) scale(${flipX}, ${flipY})`;
  const borderWidth = Math.max(0, Math.min(20, Number(attrs["writerBorderWidth"]) || 0));
  image.style.border = borderWidth ? `${borderWidth}px ${String(attrs["writerBorderStyle"] || "solid")} ${String(attrs["writerBorderColor"] || "#3976c6")}` : "none";
  const shadows: Record<string,string> = { soft: "0 2px 8px rgba(0,0,0,.22)", medium: "0 5px 14px rgba(0,0,0,.3)", strong: "0 8px 22px rgba(0,0,0,.42)" };
  const glows: Record<string, string> = { soft: "0 0 8px rgba(59,130,246,.55)", blue: "0 0 13px rgba(37,99,235,.8)", gold: "0 0 13px rgba(217,119,6,.75)" };
  image.style.boxShadow = [shadows[String(attrs["writerShadow"])] || "", glows[String(attrs["writerGlow"])] || ""].filter(Boolean).join(", ") || "none";
  const softEdges = Math.max(0, Math.min(45, Number(attrs["writerSoftEdges"]) || 0));
  image.style.maskImage = softEdges ? `radial-gradient(ellipse, #000 ${100 - softEdges}%, transparent 100%)` : "";
  (image.style as CSSStyleDeclaration & { webkitMaskImage?: string }).webkitMaskImage = image.style.maskImage;
  image.style.opacity = String(Math.max(0, Math.min(100, Number(attrs["writerOpacity"] ?? 100))) / 100);
  const brightness = Math.max(50, Math.min(200, Number(attrs["writerBrightness"]) || 100));
  const contrast = Math.max(50, Math.min(200, Number(attrs["writerContrast"]) || 100));
  const saturation = Math.max(0, Math.min(200, Number(attrs["writerSaturation"]) || 100));
  const hue = Math.max(-180, Math.min(180, Number(attrs["writerHue"]) || 0));
  const temperature = Math.max(-100, Math.min(100, Number(attrs["writerTemperature"]) || 0));
  const blur = Math.max(0, Math.min(12, Number(attrs["writerBlur"]) || 0));
  image.style.filter = [filters[String(attrs["writerFilter"])] || "", `brightness(${brightness}%)`, `contrast(${contrast}%)`, `saturate(${saturation}%)`, `hue-rotate(${hue + temperature * -.12}deg)`, `sepia(${Math.max(0, temperature) / 220})`, `blur(${blur}px)`, glows[String(attrs["writerGlow"])] ? "drop-shadow(0 0 5px rgba(37,99,235,.35))" : ""].filter(Boolean).join(" ");
}

export function createWriterImageNodeView(
  initialNode: ProseMirrorNode,
  view: EditorView,
  getPos: () => number | undefined,
): NodeView {
  let node = initialNode;
  let selected = false;
  let cropMode = false;
  type CropDrag = { mode: "crop"; handle: WriterCropHandle; x: number; y: number; width: number; height: number; screenScale: number; rotation: number; flipX: number; flipY: number; initial: ReturnType<typeof parseWriterCrop>; current: ReturnType<typeof parseWriterCrop> };
  type ResizeDrag = { mode: "resize"; x: number; y: number; width: number; height: number; aspect: number; visibleWidthRatio: number; visibleHeightRatio: number; screenScale: number; cornerX: -1 | 1; cornerY: -1 | 1; nextWidth: number; nextHeight: number };
  type RotateDrag = { mode: "rotate"; centerX: number; centerY: number; lastAngle: number; accumulatedDelta: number; initialRotation: number; nextRotation: number };
  type MoveDrag = { mode: "move"; pos: number; x: number; y: number; offsetX: number; offsetY: number; nextX: number; nextY: number; minX: number; maxX: number; minY: number; maxY: number };
  let drag: CropDrag | ResizeDrag | RotateDrag | MoveDrag | null = null;
  let sourceSize = { width: 0, height: 0 };

  const dom = document.createElement("span");
  dom.className = "writer-image-node";
  dom.contentEditable = "false";
  const image = document.createElement("img");
  image.className = "writer-image-node-image";
  image.draggable = false;
  const reflection = document.createElement("img");
  reflection.className = "writer-image-reflection";
  reflection.alt = "";
  reflection.setAttribute("aria-hidden", "true");
  reflection.draggable = false;
  const controls = document.createElement("span");
  controls.className = "writer-image-node-controls";
  controls.setAttribute("aria-label", "Commandes de l’image sur la feuille");
  const region = document.createElement("span");
  region.className = "writer-image-node-crop-region";
  const frame = document.createElement("span");
  frame.className = "writer-image-node-crop-frame";
  const annotation = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  annotation.classList.add("writer-image-annotation");
  annotation.setAttribute("viewBox", "0 0 100 100");
  annotation.setAttribute("preserveAspectRatio", "none");
  const overlay = document.createElement("span");
  overlay.className = "writer-image-overlay";
  overlay.setAttribute("aria-label", "Texte superposé à l’image");
  const toolBar = document.createElement("span");
  toolBar.className = "writer-image-node-toolbar";

  const dispatchAttrs = (attrs: Record<string, unknown>) => {
    let pos = getPos();
    if (typeof pos !== "number") {
      const selection = view.state.selection;
      if (selection instanceof NodeSelection && selection.node.type.name === "image") pos = selection.from;
    }
    if (typeof pos !== "number" || view.state.doc.nodeAt(pos)?.type.name !== "image") {
      pos = undefined;
      try {
        const domPosition = view.posAtDOM(dom, 0);
        if (view.state.doc.nodeAt(domPosition)?.type.name === "image") pos = domPosition;
        else if (view.state.doc.nodeAt(domPosition - 1)?.type.name === "image") pos = domPosition - 1;
      } catch { /* fallback par ordre des images ci-dessous */ }
    }
    if (typeof pos !== "number") {
      const domIndex = Array.from(view.dom.querySelectorAll<HTMLElement>(".writer-image-node")).indexOf(dom);
      const imagePositions: number[] = [];
      view.state.doc.descendants((candidate, candidatePos) => { if (candidate.type.name === "image") imagePositions.push(candidatePos); });
      if (domIndex >= 0) pos = imagePositions[domIndex];
    }
    if (typeof pos !== "number" || view.state.doc.nodeAt(pos)?.type.name !== "image") return;
    const selectedNode = view.state.doc.nodeAt(pos);
    const groupId = String(selectedNode?.attrs["writerGroupId"] || "");
    if (selectedNode?.type.name === "image" && groupId) {
      let transaction = view.state.tr;
      let count = 0;
      view.state.doc.descendants((candidate, candidatePos) => {
        if (candidate.type.name === "image" && candidate.attrs["writerGroupId"] === groupId) {
          transaction = transaction.setNodeMarkup(candidatePos, undefined, { ...candidate.attrs, ...attrs });
          count += 1;
        }
      });
      if (count) { view.dispatch(transaction); return; }
    }
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
  };
  const handleButtons = HANDLES.map(handle => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `writer-image-node-handle writer-image-node-${handle}`;
    button.setAttribute("aria-label", `Rogner l’image depuis ${handle}`);
    button.title = "Faire glisser pour rogner";
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      event.stopPropagation();
      const rect = image.getBoundingClientRect();
      const width = Math.max(1, image.offsetWidth || rect.width);
      const height = Math.max(1, image.offsetHeight || rect.height);
      const rotation = Number(node.attrs["writerRotation"]) || 0;
      const radians = rotation * Math.PI / 180;
      const cosine = Math.abs(Math.cos(radians));
      const sine = Math.abs(Math.sin(radians));
      const expectedWidth = cosine * width + sine * height;
      const expectedHeight = sine * width + cosine * height;
      const screenScale = ((rect.width / expectedWidth) + (rect.height / expectedHeight)) / 2 || 1;
      const current = parseWriterCrop(node.attrs["writerCrop"]);
      drag = {
        mode: "crop", handle, x: event.clientX, y: event.clientY, width, height, screenScale, rotation,
        flipX: node.attrs["writerFlipH"] ? -1 : 1, flipY: node.attrs["writerFlipV"] ? -1 : 1,
        initial: current, current,
      };
      try { button.setPointerCapture(event.pointerId); } catch { /* document listeners remain available */ }
    });
    return button;
  });
  region.append(frame, ...handleButtons);
  const renderCrop = (crop: ReturnType<typeof parseWriterCrop>) => {
    image.style.clipPath = "none";
    region.style.top = `${crop.top}%`;
    region.style.right = `${crop.right}%`;
    region.style.bottom = `${crop.bottom}%`;
    region.style.left = `${crop.left}%`;
    const visibleWidth = Math.max(1, 100 - crop.left - crop.right);
    const visibleHeight = Math.max(1, 100 - crop.top - crop.bottom);
    const originX = Math.max(0, Math.min(100, (50 - crop.left) / visibleWidth * 100));
    const originY = Math.max(0, Math.min(100, (50 - crop.top) / visibleHeight * 100));
    region.style.transformOrigin = String(originX) + "% " + String(originY) + "%";
    region.style.transform = image.style.transform;
  };
  const render = () => {
    setImageAttributes(image, node);
    // Ne jamais transformer l'état « image pas encore chargée » en une image de 1 × 1 px.
    // L'ancien rendu écrivait 1px inline avant le chargement ; au déclenchement de load,
    // offsetWidth valait alors 1 et masquait définitivement naturalWidth/naturalHeight.
    const attrs = node.attrs as Record<string, unknown>;
    const measuredWidth = image.offsetWidth || image.clientWidth;
    const measuredHeight = image.offsetHeight || image.clientHeight;
    const pageContent = dom.closest<HTMLElement>(".writer-page-node")?.querySelector<HTMLElement>(".writer-page-node-content");
    const availableWidth = Math.max(1, pageContent?.clientWidth || (dom.parentElement instanceof HTMLElement ? dom.parentElement.clientWidth : 0) || window.innerWidth);
    const availableHeight = Math.max(1, pageContent?.clientHeight || window.innerHeight);
    const declaredWidth = resolveWriterImageDimension(attrs["width"], availableWidth);
    const declaredHeight = resolveWriterImageDimension(attrs["height"], availableHeight);
    const hasDeclaredWidth = declaredWidth != null;
    const hasDeclaredHeight = declaredHeight != null;
    const declaredWidthPx = declaredWidth ?? 0;
    const declaredHeightPx = declaredHeight ?? 0;
    const intrinsicWidth = image.naturalWidth || (hasDeclaredWidth ? declaredWidth : measuredWidth) || sourceSize.width;
    const intrinsicHeight = image.naturalHeight || (hasDeclaredHeight ? declaredHeight : measuredHeight) || sourceSize.height;
    const dimensionsReady = intrinsicWidth > 1 && intrinsicHeight > 1;
    const fullWidth = Math.max(1, intrinsicWidth || 1);
    const fullHeight = Math.max(1, intrinsicHeight || 1);
    if (dimensionsReady) sourceSize = { width: fullWidth, height: fullHeight };
    const crop = parseWriterCrop(node.attrs["writerCrop"]);
    const visibleWidthRatio = Math.max(0.1, (100 - crop.left - crop.right) / 100);
    const visibleHeightRatio = Math.max(0.1, (100 - crop.top - crop.bottom) / 100);
    const horizontalCrop = crop.left + crop.right;
    const verticalCrop = crop.top + crop.bottom;
    let frameWidth = 0;
    let frameHeight = 0;
    if (dimensionsReady) {
      const requestedWidth = hasDeclaredWidth && hasDeclaredHeight
        ? declaredWidthPx
        : hasDeclaredWidth
          ? declaredWidthPx
          : hasDeclaredHeight
            ? declaredHeightPx * fullWidth / fullHeight
            : fullWidth;
      const requestedHeight = hasDeclaredWidth && hasDeclaredHeight
        ? declaredHeightPx
        : requestedWidth * fullHeight / fullWidth;
      const rotation = (Number(node.attrs["writerRotation"]) || 0) * Math.PI / 180;
      const cosine = Math.abs(Math.cos(rotation));
      const sine = Math.abs(Math.sin(rotation));
      const rotatedRequestedWidth = requestedWidth * cosine + requestedHeight * sine;
      const rotatedRequestedHeight = requestedWidth * sine + requestedHeight * cosine;
      // Une photo importée doit tenir dans les deux dimensions utiles du papier.
      // La contrainte verticale est indispensable pour les originaux portrait
      // et pour les images dont le cadre tourne de 90° ou davantage.
      const scale = Math.min(
        1,
        availableWidth / Math.max(1, rotatedRequestedWidth),
        availableHeight / Math.max(1, rotatedRequestedHeight),
      );
      const displayWidth = requestedWidth * scale * (cropMode ? 1 : visibleWidthRatio);
      const displayHeight = requestedHeight * scale * (cropMode ? 1 : visibleHeightRatio);
      image.style.width = `${Math.max(1, displayWidth)}px`;
      image.style.height = `${Math.max(1, displayHeight)}px`;
      // Le cadre porte déjà la boîte englobante tournée ; limiter l’image
      // enfant à la largeur du cadre écraserait son ratio après une rotation.
      image.style.maxWidth = "none";
      // Le cadre de sélection réserve l'encombrement visuel après rotation,
      // et non l'ancien rectangle non tourné de l'élément img.
      frameWidth = displayWidth * cosine + displayHeight * sine;
      frameHeight = displayWidth * sine + displayHeight * cosine;
    } else {
      image.style.removeProperty("width");
      image.style.removeProperty("height");
      image.style.removeProperty("max-width");
    }
    const hasCrop = horizontalCrop > 0 || verticalCrop > 0;
    const shape = String(node.attrs["writerShape"] || "original");
    image.style.objectFit = cropMode ? "fill" : (hasCrop || shape !== "original" ? "cover" : "fill");
    image.style.objectPosition = `${horizontalCrop ? crop.left / horizontalCrop * 100 : 50}% ${verticalCrop ? crop.top / verticalCrop * 100 : 50}%`;
    const reflectionEnabled = Boolean(node.attrs["writerReflection"]);
    reflection.hidden = !reflectionEnabled;
    if (reflectionEnabled && image.src) reflection.src = image.src;
    else reflection.removeAttribute("src");
    const wrap = String(node.attrs["writerWrap"] || "inline");
    const position = String(node.attrs["writerPosition"] || "inline");
    dom.dataset["writerWrap"] = wrap;
    dom.dataset["writerPosition"] = position;
    dom.dataset["writerLayer"] = String(node.attrs["writerLayer"] || "front");
    // Le cadre épouse exactement l'encombrement de la photo, y compris après rotation.
    // Sa largeur/hauteur suivent les dimensions intrinsèques visibles, jamais la ligne de texte.
    const shrinkToContent = wrap === "top-bottom" || position === "center";
    dom.style.display = shrinkToContent ? "flex" : "inline-flex";
    dom.style.width = frameWidth > 0 ? toCssPixels(Math.max(1, frameWidth)) : "auto";
    dom.style.height = frameHeight > 0 ? toCssPixels(Math.max(1, frameHeight)) : "auto";
    dom.style.minWidth = "0";
    dom.style.minHeight = "0";
    dom.style.maxWidth = "100%";
    dom.style.boxSizing = "border-box";
    dom.style.position = "relative";
    dom.style.alignItems = "center";
    dom.style.float = position === "left" || position === "right" ? position : ["square", "tight", "through"].includes(wrap) ? "left" : "none";
    dom.style.justifyContent = "center";
    dom.style.clear = wrap === "top-bottom" ? "both" : "none";
    dom.style.verticalAlign = "middle";
    dom.style.margin = position === "center" ? "8px auto" : position === "left" || ["square", "tight", "through"].includes(wrap) && position === "inline" ? "4px 12px 8px 0" : position === "right" ? "4px 0 8px 12px" : "4px 0";
    dom.style.zIndex = String(node.attrs["writerLayer"] === "back" ? 0 : 2);
    // Décaler visuellement l’image sans écraser les marges d’alignement (notamment « centré »)
    // ni modifier la marge utilisée par l’habillage du texte.
    // Recalculer les limites sur le rectangle réel de la zone imprimable.
    // Les anciens offsets hors feuille sont ainsi ramenés dans le papier dès le rendu.
    dom.style.transform = "none";
    const pageBounds = dom.closest<HTMLElement>(".writer-page-node")?.querySelector<HTMLElement>(".writer-page-node-content")?.getBoundingClientRect();
    const frameBounds = dom.getBoundingClientRect();
    const safeInset = 14; // réserve la place des poignées tactiles autour de l’image sélectionnée
    const hasPageGeometry = Boolean(pageBounds && pageBounds.width > 0 && pageBounds.height > 0 && frameBounds.width > 0 && frameBounds.height > 0);
    const minOffsetX = hasPageGeometry ? pageBounds!.left + safeInset - frameBounds.left : -1000;
    const maxOffsetX = hasPageGeometry ? pageBounds!.right - safeInset - frameBounds.right : 1000;
    const minOffsetY = hasPageGeometry ? pageBounds!.top + safeInset - frameBounds.top : -1000;
    const maxOffsetY = hasPageGeometry ? pageBounds!.bottom - safeInset - frameBounds.bottom : 1000;
    const clampOffset = (value: number, min: number, max: number) => max < min ? (min + max) / 2 : Math.max(min, Math.min(max, value));
    const offsetX = clampOffset(Number(node.attrs["writerOffsetX"]) || 0, minOffsetX, maxOffsetX);
    const offsetY = clampOffset(Number(node.attrs["writerOffsetY"]) || 0, minOffsetY, maxOffsetY);
    dom.dataset["writerBoundedOffsetX"] = String(offsetX);
    dom.dataset["writerBoundedOffsetY"] = String(offsetY);
    dom.style.transform = offsetX || offsetY ? `translate(${offsetX}px, ${offsetY}px)` : "none";
    dom.style.maxWidth = "100%";
    dom.classList.toggle("is-selected", selected);
    dom.classList.toggle("is-crop-mode", cropMode);
    controls.hidden = !selected;
    region.hidden = !selected || !cropMode;
    const annotationShape = String(node.attrs["writerOverlayShape"] || "none");
    annotation.replaceChildren();
    annotation.style.display = annotationShape === "none" ? "none" : "block";
    if (annotationShape !== "none") {
      const color = String(node.attrs["writerOverlayColor"] || "#ffffff");
      const addShape = (tag: string, attrs: Record<string, string>) => {
        const shape = document.createElementNS("http://www.w3.org/2000/svg", tag);
        Object.entries(attrs).forEach(([key, value]) => shape.setAttribute(key, value));
        shape.setAttribute("fill", "none");
        shape.setAttribute("stroke", color);
        shape.setAttribute("stroke-width", "2.5");
        shape.setAttribute("vector-effect", "non-scaling-stroke");
        annotation.append(shape);
      };
      if (annotationShape === "rectangle") addShape("rect", { x: "12", y: "12", width: "76", height: "76", rx: "2" });
      else if (annotationShape === "ellipse") addShape("ellipse", { cx: "50", cy: "50", rx: "36", ry: "28" });
      else if (annotationShape === "line") addShape("path", { d: "M 12 82 L 88 18" });
      else if (annotationShape === "arrow") {
        addShape("path", { d: "M 12 82 L 84 22" });
        addShape("path", { d: "M 62 22 L 84 22 L 84 44" });
      }
    }
    overlay.textContent = String(node.attrs["writerOverlayText"] || "");
    overlay.style.color = String(node.attrs["writerOverlayColor"] || "#ffffff");
    overlay.hidden = !overlay.textContent;
    renderCrop(parseWriterCrop(node.attrs["writerCrop"]));
  };
  const onMove = (event: PointerEvent) => {
    if (!drag) return;
    if (drag.mode === "move") {
      drag.nextX = Math.max(drag.minX, Math.min(drag.maxX, drag.offsetX + event.clientX - drag.x));
      drag.nextY = Math.max(drag.minY, Math.min(drag.maxY, drag.offsetY + event.clientY - drag.y));
      dom.style.transform = `translate(${drag.nextX}px, ${drag.nextY}px)`;
      return;
    }
    if (drag.mode === "rotate") {
      const angle = Math.atan2(event.clientY - drag.centerY, event.clientX - drag.centerX) * 180 / Math.PI;
      let delta = angle - drag.lastAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      drag.lastAngle = angle;
      drag.accumulatedDelta += delta;
      drag.nextRotation = drag.initialRotation + drag.accumulatedDelta;
      image.style.transform = `rotate(${drag.nextRotation}deg) scale(${node.attrs["writerFlipH"] ? -1 : 1}, ${node.attrs["writerFlipV"] ? -1 : 1})`;
      const width = Number.parseFloat(image.style.width) || image.offsetWidth || 1;
      const height = Number.parseFloat(image.style.height) || image.offsetHeight || 1;
      const radians = drag.nextRotation * Math.PI / 180;
      const cosine = Math.abs(Math.cos(radians));
      const sine = Math.abs(Math.sin(radians));
      dom.style.width = toCssPixels(Math.max(1, width * cosine + height * sine));
      dom.style.height = toCssPixels(Math.max(1, width * sine + height * cosine));
      return;
    }
    if (drag.mode === "crop") {
      const screenX = event.clientX - drag.x;
      const screenY = event.clientY - drag.y;
      const radians = drag.rotation * Math.PI / 180;
      const localX = (screenX * Math.cos(radians) + screenY * Math.sin(radians)) / drag.screenScale * drag.flipX;
      const localY = (-screenX * Math.sin(radians) + screenY * Math.cos(radians)) / drag.screenScale * drag.flipY;
      const dx = localX / drag.width * 100;
      const dy = localY / drag.height * 100;
      drag.current = updateWriterCropFromDrag(drag.initial, drag.handle, dx, dy);
      renderCrop(drag.current);
      return;
    }
    const pageContent = dom.closest<HTMLElement>(".writer-page-node")?.querySelector<HTMLElement>(".writer-page-node-content");
    const availableWidth = Math.max(40, pageContent?.clientWidth || (dom.parentElement instanceof HTMLElement ? dom.parentElement.clientWidth : 0) || window.innerWidth);
    const availableHeight = Math.max(30, pageContent?.clientHeight || window.innerHeight);
    const screenDeltaX = event.clientX - drag.x;
    const screenDeltaY = event.clientY - drag.y;
    const rotation = (Number(node.attrs["writerRotation"]) || 0) * Math.PI / 180;
    // Ramener le geste écran dans les axes propres de la photo : fonctionne
    // pour les quatre coins, les photos portrait/paysage et tout angle de rotation.
    const localDeltaX = (screenDeltaX * Math.cos(rotation) + screenDeltaY * Math.sin(rotation)) / drag.screenScale;
    const localDeltaY = (-screenDeltaX * Math.sin(rotation) + screenDeltaY * Math.cos(rotation)) / drag.screenScale;
    const widthFromX = drag.width + drag.cornerX * localDeltaX / drag.visibleWidthRatio;
    const widthFromY = drag.width + drag.cornerY * localDeltaY / drag.visibleHeightRatio * drag.aspect;
    const widthDeltaX = widthFromX - drag.width;
    const widthDeltaY = widthFromY - drag.width;
    const preferredWidth = Math.abs(widthDeltaX) >= Math.abs(widthDeltaY) ? widthFromX : widthFromY;
    const cosine = Math.abs(Math.cos(rotation));
    const sine = Math.abs(Math.sin(rotation));
    const baseVisibleWidth = drag.width * drag.visibleWidthRatio;
    const baseVisibleHeight = drag.height * drag.visibleHeightRatio;
    const widthFactor = baseVisibleWidth * cosine + baseVisibleHeight * sine;
    const heightFactor = baseVisibleWidth * sine + baseVisibleHeight * cosine;
    const maxScale = Math.min(availableWidth / Math.max(1, widthFactor), availableHeight / Math.max(1, heightFactor));
    const maxWidth = Math.max(40, drag.width * maxScale);
    const nextWidth = Math.max(40, Math.min(maxWidth, preferredWidth));
    drag.nextWidth = nextWidth;
    drag.nextHeight = Math.max(30, nextWidth / drag.aspect);
    const visibleWidth = drag.nextWidth * drag.visibleWidthRatio;
    const visibleHeight = drag.nextHeight * drag.visibleHeightRatio;
    image.style.width = toCssPixels(visibleWidth);
    image.style.height = toCssPixels(visibleHeight);
    image.style.objectFit = "cover";
    // Mettre à jour le cadre pendant le geste, pas seulement après pointerup.
    dom.style.width = toCssPixels(Math.max(1, visibleWidth * cosine + visibleHeight * sine));
    dom.style.height = toCssPixels(Math.max(1, visibleWidth * sine + visibleHeight * cosine));
  };
  const onUp = () => {
    if (!drag) return;
    const finished = drag;
    drag = null;
    if (finished.mode === "move") {
      if (Math.abs(finished.nextX - finished.offsetX) > 1 || Math.abs(finished.nextY - finished.offsetY) > 1) {
        const current = view.state.doc.nodeAt(finished.pos);
        if (current?.type.name === "image") {
          view.dispatch(view.state.tr.setNodeMarkup(finished.pos, undefined, {
            ...current.attrs,
            writerOffsetX: Math.round(finished.nextX),
            writerOffsetY: Math.round(finished.nextY),
          }));
        } else render();
      } else render();
      return;
    }
    if (finished.mode === "rotate") {
      dispatchAttrs({ writerRotation: Math.round(finished.nextRotation * 10) / 10 });
      return;
    }
    if (finished.mode === "resize") {
      if (Math.abs(finished.nextWidth - finished.width) > 1) dispatchAttrs({ width: Math.round(finished.nextWidth), height: Math.round(finished.nextHeight) });
      else render();
      return;
    }
    if (serializeWriterCrop(finished.current) !== serializeWriterCrop(finished.initial)) dispatchAttrs({ writerCrop: serializeWriterCrop(finished.current) });
    else render();
  };
  const onCancel = () => { if (!drag) return; drag = null; render(); };
  // Le glissement de la photo déplace le nœud image sur la feuille ; il ne crée
  // jamais de sélection de texte ni de curseur dans le contenu du paragraphe.
  const beginMove = (event: PointerEvent) => {
    // Certains événements synthétiques mobiles ne renseignent pas button ; les accepter.
    if (typeof event.button === "number" && event.button !== 0) return;
    let pos: number | undefined = getPos();
    if (typeof pos !== "number" || view.state.doc.nodeAt(pos)?.type.name !== "image") {
      pos = undefined;
      if (view.state.selection instanceof NodeSelection && view.state.selection.node.type.name === "image") {
        pos = view.state.selection.from;
      }
      try {
        const domPosition = view.posAtDOM(dom, 0);
        if (view.state.doc.nodeAt(domPosition)?.type.name === "image") pos = domPosition;
        else if (view.state.doc.nodeAt(domPosition - 1)?.type.name === "image") pos = domPosition - 1;
      } catch { /* fallback par parcours du document ci-dessous */ }
    }
    if (typeof pos !== "number") {
      view.state.doc.descendants((candidate, candidatePos) => {
        if (candidate === node) pos = candidatePos;
      });
    }
    if (typeof pos !== "number") {
      const domIndex = Array.from(view.dom.querySelectorAll<HTMLElement>(".writer-image-node")).indexOf(dom);
      const imagePositions: number[] = [];
      view.state.doc.descendants((candidate, candidatePos) => { if (candidate.type.name === "image") imagePositions.push(candidatePos); });
      if (domIndex >= 0) pos = imagePositions[domIndex];
    }
    if (typeof pos !== "number" || view.state.doc.nodeAt(pos)?.type.name !== "image") return;
    event.preventDefault();
    event.stopPropagation();
    if (!(view.state.selection instanceof NodeSelection) || view.state.selection.from !== pos) {
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
    }
    // La normalisation de page peut remapper le nœud pendant la sélection ;
    // mémoriser la position après cette transaction, pas celle d’avant le geste.
    const selectedPosition = view.state.selection instanceof NodeSelection
      && view.state.selection.node.type.name === "image"
      ? view.state.selection.from
      : getPos();
    if (typeof selectedPosition === "number" && view.state.doc.nodeAt(selectedPosition)?.type.name === "image") {
      pos = selectedPosition;
    }
    selected = true;
    const offsetX = Number(dom.dataset["writerBoundedOffsetX"] ?? node.attrs["writerOffsetX"]) || 0;
    const offsetY = Number(dom.dataset["writerBoundedOffsetY"] ?? node.attrs["writerOffsetY"]) || 0;
    // Le déplacement est borné au vrai papier (zone de contenu), jamais au bureau gris.
    const pageContent = dom.closest<HTMLElement>(".writer-page-node")?.querySelector<HTMLElement>(".writer-page-node-content");
    const pageBounds = pageContent?.getBoundingClientRect();
    const frameBounds = dom.getBoundingClientRect();
    const hasPageGeometry = Boolean(pageBounds && pageBounds.width > 0 && pageBounds.height > 0 && frameBounds.width > 0 && frameBounds.height > 0);
    const safeInset = 14;
    const baseLeft = frameBounds.left - offsetX;
    const baseTop = frameBounds.top - offsetY;
    const minX = hasPageGeometry ? pageBounds!.left + safeInset - baseLeft : -1000;
    const maxX = hasPageGeometry ? pageBounds!.right - safeInset - (baseLeft + frameBounds.width) : 1000;
    const minY = hasPageGeometry ? pageBounds!.top + safeInset - baseTop : -1000;
    const maxY = hasPageGeometry ? pageBounds!.bottom - safeInset - (baseTop + frameBounds.height) : 1000;
    const clampOffset = (value: number, min: number, max: number) => max < min ? (min + max) / 2 : Math.max(min, Math.min(max, value));
    const boundedX = clampOffset(offsetX, minX, maxX);
    const boundedY = clampOffset(offsetY, minY, maxY);
    drag = { mode: "move", pos, x: event.clientX, y: event.clientY, offsetX: boundedX, offsetY: boundedY, nextX: boundedX, nextY: boundedY, minX, maxX, minY, maxY };
    try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* les écouteurs document restent actifs */ }
    render();
  };
  image.addEventListener("pointerdown", beginMove);
  const rotate = (delta: number) => dispatchAttrs({ writerRotation: (Number(node.attrs["writerRotation"]) || 0) + delta });
  const reset = () => dispatchAttrs({ writerCrop: "0,0,0,0" });
  const rotateButton = document.createElement("button");
  rotateButton.type = "button"; rotateButton.textContent = "↶"; rotateButton.title = "Pivoter l’image de 90°"; rotateButton.setAttribute("aria-label", "Pivoter l’image de 90 degrés");
  rotateButton.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); rotate(90); });
  const fillPage = document.createElement("button");
  fillPage.type = "button"; fillPage.textContent = "Pleine page"; fillPage.title = "Ajuster l’image à toute la largeur utile du papier";
  fillPage.addEventListener("click", event => {
    event.preventDefault(); event.stopPropagation();
    const pageContent = dom.closest<HTMLElement>(".writer-page-node")?.querySelector<HTMLElement>(".writer-page-node-content")
      ?? dom.parentElement;
    const availableWidth = Math.max(1, pageContent?.clientWidth || image.clientWidth || window.innerWidth);
    const availableHeight = Math.max(1, pageContent?.clientHeight || window.innerHeight);
    const naturalWidth = Math.max(1, (sourceSize.width > 1 ? sourceSize.width : 0) || image.naturalWidth || image.clientWidth);
    const naturalHeight = Math.max(1, (sourceSize.height > 1 ? sourceSize.height : 0) || image.naturalHeight || image.clientHeight);
    if (naturalWidth <= 1 || naturalHeight <= 1) return;
    const crop = parseWriterCrop(node.attrs["writerCrop"]);
    const visibleWidth = naturalWidth * (100 - crop.left - crop.right) / 100;
    const visibleHeight = naturalHeight * (100 - crop.top - crop.bottom) / 100;
    const rotation = (Number(node.attrs["writerRotation"]) || 0) * Math.PI / 180;
    const cosine = Math.abs(Math.cos(rotation));
    const sine = Math.abs(Math.sin(rotation));
    const rotatedWidth = visibleWidth * cosine + visibleHeight * sine;
    const rotatedHeight = visibleWidth * sine + visibleHeight * cosine;
    const scale = Math.min(availableWidth / Math.max(1, rotatedWidth), availableHeight / Math.max(1, rotatedHeight));
    dispatchAttrs({ width: Math.round(naturalWidth * scale), height: Math.round(naturalHeight * scale) });
  });
  const cropButton = document.createElement("button");
  cropButton.type = "button";
  cropButton.textContent = "Rogner";
  cropButton.title = "Activer ou quitter le mode de rognage";
  cropButton.setAttribute("aria-label", "Activer le rognage");
  cropButton.setAttribute("aria-pressed", "false");
  cropButton.addEventListener("click", event => {
    event.preventDefault(); event.stopPropagation();
    cropMode = !cropMode;
    cropButton.setAttribute("aria-pressed", String(cropMode));
    cropButton.textContent = cropMode ? "Terminer" : "Rogner";
    render();
  });
  const clear = document.createElement("button");
  clear.type = "button"; clear.textContent = "Réinitialiser"; clear.title = "Annuler le rognage";
  clear.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); reset(); });
  const replaceInput = document.createElement("input");
  replaceInput.type = "file";
  replaceInput.accept = "image/png,image/jpeg,image/webp,image/gif";
  replaceInput.setAttribute("aria-label", "Choisir une photo de remplacement");
  replaceInput.style.display = "none";
  replaceInput.addEventListener("change", () => {
    const file = replaceInput.files?.[0];
    if (!file || file.size > 12 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(reader.result)) {
        dispatchAttrs({ src: reader.result, writerCrop: "0,0,0,0" });
      }
    };
    reader.readAsDataURL(file);
  });
  const makeAction = (label: string, title: string, action: () => void, secondary = false) => {
    const icons: Record<string, string> = {
      "Rogner": "✂", "Tourner": "↻", "Remplacer": "▧", "Supprimer": "×",
      "Habillage": "☷", "Taille": "↔", "Forme": "◯", "Plus": "⋯",
      "Pleine page": "▣", "Réinitialiser": "↺", "Miroir H": "⇋", "Miroir V": "⇵",
    };
    const button = document.createElement("button");
    button.type = "button"; button.title = title;
    button.setAttribute("aria-label", title);
    const icon = document.createElement("span");
    icon.textContent = icons[label] || "•";
    icon.setAttribute("aria-hidden", "true");
    const caption = document.createElement("span");
    caption.textContent = label;
    button.append(icon, caption);
    if (secondary) { button.dataset["secondary"] = "true"; button.hidden = true; }
    button.addEventListener("pointerdown", event => { event.preventDefault(); event.stopPropagation(); });
    button.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); action(); });
    toolBar.append(button);
    return button;
  };
  makeAction("Rogner", "Rogner la photo", () => cropButton.click());
  makeAction("Tourner", "Tourner la photo de 90 degrés", () => rotate(90));
  makeAction("Remplacer", "Remplacer la photo", () => replaceInput.click());
  makeAction("Supprimer", "Supprimer la photo du document", () => {
    let pos = getPos();
    if (typeof pos !== "number" && view.state.selection instanceof NodeSelection && view.state.selection.node.type.name === "image") {
      pos = view.state.selection.from;
    }
    if (typeof pos === "number" && view.state.doc.nodeAt(pos)?.type.name === "image") {
      view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
    }
  });
  const wraps = ["inline", "square", "tight", "through", "top-bottom"] as const;
  makeAction("Habillage", "Changer l’habillage du texte", () => {
    const current = String(node.attrs["writerWrap"] || "inline");
    dispatchAttrs({ writerWrap: wraps[(wraps.indexOf(current as typeof wraps[number]) + 1) % wraps.length] });
  });
  const widthRange = document.createElement("input");
  widthRange.type = "range"; widthRange.min = "40"; widthRange.max = "2000"; widthRange.step = "10";
  widthRange.value = String(Math.max(40, Number(node.attrs["width"]) || image.naturalWidth || image.clientWidth || 300));
  widthRange.setAttribute("aria-label", "Taille et largeur de la photo");
  widthRange.title = "Faire glisser pour redimensionner la photo";
  widthRange.dataset["secondary"] = "true"; widthRange.hidden = true;
  widthRange.addEventListener("pointerdown", event => event.stopPropagation());
  widthRange.addEventListener("input", () => {
    const width = Number(widthRange.value);
    const baseWidth = Math.max(1, Number(node.attrs["width"]) || image.naturalWidth || image.clientWidth || width);
    const baseHeight = Math.max(1, Number(node.attrs["height"]) || image.naturalHeight || image.clientHeight || width);
    dispatchAttrs({ width, height: Math.max(1, Math.round(width * baseHeight / baseWidth)) });
  });
  toolBar.append(widthRange);
  makeAction("Taille", "Ajuster la taille de la photo", () => {
    const expanded = toolBar.dataset["expanded"] === "true";
    toolBar.dataset["expanded"] = String(!expanded);
    widthRange.hidden = expanded;
    if (!expanded) widthRange.focus();
  });
  const shapes = ["original", "square", "circle", "oval"] as const;
  makeAction("Forme", "Changer la forme de la photo", () => {
    const current = String(node.attrs["writerShape"] || "original");
    dispatchAttrs({ writerShape: shapes[(shapes.indexOf(current as typeof shapes[number]) + 1) % shapes.length] });
  });
  makeAction("Plus", "Afficher ou masquer les réglages supplémentaires", () => {
    const expanded = toolBar.dataset["expanded"] === "true";
    toolBar.dataset["expanded"] = String(!expanded);
    toolBar.querySelectorAll<HTMLElement>('[data-secondary="true"]').forEach(el => { el.hidden = expanded; });
  });
  makeAction("Pleine page", "Ajuster la photo à toute la largeur utile du papier", () => fillPage.click(), true);
  makeAction("Réinitialiser", "Annuler le rognage", () => clear.click(), true);
  makeAction("Miroir H", "Retourner horizontalement", () => dispatchAttrs({ writerFlipH: !node.attrs["writerFlipH"] }), true);
  makeAction("Miroir V", "Retourner verticalement", () => dispatchAttrs({ writerFlipV: !node.attrs["writerFlipV"] }), true);
  makeAction("Position", "Changer la position de la photo dans le paragraphe", () => {
    const positions = ["inline", "left", "center", "right"] as const;
    const current = String(node.attrs["writerPosition"] || "inline");
    dispatchAttrs({ writerPosition: positions[(positions.indexOf(current as typeof positions[number]) + 1) % positions.length] });
  }, true);
  makeAction("Calque", "Placer la photo devant ou derrière le texte", () => {
    dispatchAttrs({ writerLayer: node.attrs["writerLayer"] === "back" ? "front" : "back" });
  }, true);
  rotateButton.hidden = true;
  cropButton.hidden = true;
  fillPage.hidden = true;
  clear.hidden = true;
  toolBar.append(replaceInput, rotateButton, cropButton, fillPage, clear);
  const rotationHandle = document.createElement("button");
  rotationHandle.type = "button";
  rotationHandle.className = "writer-image-node-rotate";
  rotationHandle.setAttribute("aria-label", "Rotation libre de l’image");
  rotationHandle.title = "Faire glisser pour tourner librement";
  rotationHandle.textContent = "↻";
  rotationHandle.addEventListener("pointerdown", event => {
    event.preventDefault(); event.stopPropagation();
    const rect = image.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    drag = {
      mode: "rotate",
      centerX,
      centerY,
      lastAngle: Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI,
      accumulatedDelta: 0,
      initialRotation: Number(node.attrs["writerRotation"]) || 0,
      nextRotation: Number(node.attrs["writerRotation"]) || 0,
    };
    try { rotationHandle.setPointerCapture(event.pointerId); } catch { /* document listeners remain available */ }
  });
  for (const button of [rotateButton, fillPage, cropButton, clear, rotationHandle]) {
    button.addEventListener("pointerdown", event => { event.preventDefault(); event.stopPropagation(); });
    button.addEventListener("mousedown", event => { event.preventDefault(); event.stopPropagation(); });
  }
  const resizeHandles = ([
    { corner: "nw", x: -1 as const, y: -1 as const },
    { corner: "ne", x: 1 as const, y: -1 as const },
    { corner: "se", x: 1 as const, y: 1 as const },
    { corner: "sw", x: -1 as const, y: 1 as const },
  ]).map(({ corner, x, y }) => {
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = `writer-image-node-resize writer-image-node-resize-${corner}`;
    handle.setAttribute("aria-label", `Redimensionner l’image depuis le coin ${corner.toUpperCase()}`);
    handle.title = "Faire glisser pour agrandir ou réduire";
    handle.addEventListener("pointerdown", event => {
      event.preventDefault();
      event.stopPropagation();
      const rect = image.getBoundingClientRect();
      const width = Math.max(1, Number(node.attrs["width"]) || sourceSize.width || Number.parseFloat(image.style.width) || rect.width);
      const height = Math.max(1, Number(node.attrs["height"]) || sourceSize.height || Number.parseFloat(image.style.height) || rect.height);
      const crop = parseWriterCrop(node.attrs["writerCrop"]);
      const visibleWidthRatio = Math.max(0.1, (100 - crop.left - crop.right) / 100);
      const visibleHeightRatio = Math.max(0.1, (100 - crop.top - crop.bottom) / 100);
      const rotation = (Number(node.attrs["writerRotation"]) || 0) * Math.PI / 180;
      const cosine = Math.abs(Math.cos(rotation));
      const sine = Math.abs(Math.sin(rotation));
      const displayedWidth = width * visibleWidthRatio;
      const displayedHeight = height * visibleHeightRatio;
      const expectedWidth = cosine * displayedWidth + sine * displayedHeight;
      const screenScale = rect.width / Math.max(1, expectedWidth) || 1;
      drag = {
        mode: "resize", x: event.clientX, y: event.clientY, width, height,
        aspect: width / height, visibleWidthRatio, visibleHeightRatio, screenScale,
        cornerX: x, cornerY: y, nextWidth: width, nextHeight: height,
      };
      try { handle.setPointerCapture(event.pointerId); } catch { /* document listeners remain available */ }
    });
    return handle;
  });
  const moveHandle = document.createElement("button");
  moveHandle.type = "button";
  moveHandle.className = "writer-image-node-move";
  moveHandle.textContent = "✥";
  moveHandle.title = "Faire glisser pour déplacer l’image sur la feuille";
  moveHandle.setAttribute("aria-label", "Déplacer l’image sur la feuille");
  moveHandle.addEventListener("pointerdown", beginMove);
  controls.append(region, toolBar, rotationHandle, moveHandle, ...resizeHandles);
  dom.append(image, reflection, annotation, overlay, controls);
  document.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerup", onUp);
  document.addEventListener("pointercancel", onCancel);
  // Le papier peut changer de format, de marges ou de largeur responsive sans
  // transaction sur le nœud image. Recalculer son cadre sur le signal de mise
  // en page du papier et lors d’un redimensionnement de la fenêtre.
  const refreshGeometry = () => { if (!drag) render(); };
  let layoutRoot: HTMLElement | null = null;
  let destroyed = false;
  // Le NodeView peut être construit pendant le montage de ProseMirror : attendre
  // la fin de la pile de montage avant de lire EditorView.dom.
  queueMicrotask(() => {
    if (destroyed) return;
    try {
      layoutRoot = view.dom;
      layoutRoot.addEventListener("writer-layout-change", refreshGeometry);
    } catch {
      // Le NodeView peut avoir été démonté avant la fin du montage.
    }
  });
  window.addEventListener("resize", refreshGeometry);
  // Installer l’écouteur avant d’affecter la première source : cela évite
  // de manquer l’événement load lorsque le navigateur sert une image du cache.
  image.addEventListener("load", () => render());
  render();
  if (image.complete && image.naturalWidth > 0 && image.naturalHeight > 0) render();

  return {
    dom,
    selectNode() { selected = true; render(); },
    deselectNode() { selected = false; cropMode = false; drag = null; render(); },
    update(nextNode) {
      if (nextNode.type !== node.type) return false;
      node = nextNode;
      render();
      return true;
    },
    stopEvent(event) { return controls.contains(event.target as globalThis.Node); },
    ignoreMutation() { return true; },
    destroy() {
      destroyed = true;
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onCancel);
      layoutRoot?.removeEventListener("writer-layout-change", refreshGeometry);
      window.removeEventListener("resize", refreshGeometry);
    },
  };
}
