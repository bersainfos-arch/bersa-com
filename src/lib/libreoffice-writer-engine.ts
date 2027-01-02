/**
 * Thin, testable boundary between BERSA's mobile UI and the LibreOfficeKit
 * WebAssembly runtime. This is deliberately not a second pagination engine:
 * page geometry and rendered pixels must come from LibreOfficeKit.
 *
 * The concrete Emscripten/LOK runtime is supplied separately once its pinned
 * upstream build artifacts are available. Never silently fall back to the
 * legacy HTML paginator from this boundary.
 */
export type LibreOfficeWriterFormat = "odt" | "docx" | "doc" | "rtf" | "pdf" | "txt" | "html";

export type LibreOfficeWriterPageRect = {
  /** LibreOfficeKit document coordinates are Twips (1/1440 inch). */
  x: number;
  y: number;
  width: number;
  height: number;
};

export type LibreOfficeWriterDocumentSize = {
  width: number;
  height: number;
};

export type LibreOfficeWriterTileRequest = {
  /** Document coordinates in Twips, matching LibreOfficeKit paintTile. */
  x: number;
  y: number;
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
};

export type LibreOfficeWriterTile = {
  width: number;
  height: number;
  /** RGBA pixels written by the LibreOfficeKit bridge. */
  pixels: Uint8Array;
};

export type LibreOfficeWriterEvent =
  | { type: "tiles-invalidated"; payload: string }
  | { type: "document-size-changed"; width: number; height: number }
  | { type: "text-selection"; payload: string }
  | { type: "cursor-changed"; payload: string }
  | { type: "command-state-changed"; payload: string }
  | { type: "other"; code: number; payload: string };

export type LibreOfficeWriterKeyEvent = {
  /** LOK_KEYEVENT_KEYINPUT = 0; LOK_KEYEVENT_KEYUP = 1. */
  type: 0 | 1;
  charCode: number;
  keyCode: number;
};

export type LibreOfficeWriterMouseEvent = {
  /** LOK_MOUSEEVENT_MOUSEBUTTONDOWN = 0, UP = 1, MOVE = 2. */
  type: 0 | 1 | 2;
  x: number;
  y: number;
  count: number;
  buttons: number;
  modifiers: number;
};

/**
 * Contract implemented by the pinned Emscripten bridge around the C LOK API.
 * Its methods map to documentLoad/saveAs/getDocumentSize/paintTile,
 * postKeyEvent/postMouseEvent/postUnoCommand and registerCallback.
 */
export interface LibreOfficeWriterRuntime {
  initialize(): Promise<void>;
  openDocument(name: string, bytes: Uint8Array): Promise<void>;
  closeDocument(): Promise<void>;
  getPageRectangles(): Promise<LibreOfficeWriterPageRect[]>;
  getDocumentSize(): Promise<LibreOfficeWriterDocumentSize>;
  paintTile(request: LibreOfficeWriterTileRequest): Promise<LibreOfficeWriterTile>;
  postKeyEvent(event: LibreOfficeWriterKeyEvent): void;
  postMouseEvent(event: LibreOfficeWriterMouseEvent): void;
  postUnoCommand(command: string, argumentsJson?: string, notifyWhenFinished?: boolean): void;
  saveAs(format: LibreOfficeWriterFormat): Promise<Uint8Array>;
  subscribe(listener: (event: LibreOfficeWriterEvent) => void): () => void;
  dispose(): Promise<void>;
}

export type LibreOfficeWriterRuntimeFactory = () => Promise<LibreOfficeWriterRuntime>;

export type LibreOfficeWriterSessionState =
  | "idle"
  | "initializing"
  | "ready"
  | "opening"
  | "document-open"
  | "disposed";

export class LibreOfficeWriterEngine {
  private runtime: LibreOfficeWriterRuntime | null = null;
  private state: LibreOfficeWriterSessionState = "idle";
  private initializePromise: Promise<void> | null = null;
  private unsubscribeRuntime: (() => void) | null = null;
  private listeners = new Set<(event: LibreOfficeWriterEvent) => void>();
  private pageRects: LibreOfficeWriterPageRect[] = [];
  private documentSize: LibreOfficeWriterDocumentSize | null = null;

  constructor(private readonly createRuntime: LibreOfficeWriterRuntimeFactory) {}

  getState(): LibreOfficeWriterSessionState {
    return this.state;
  }

  getPages(): readonly LibreOfficeWriterPageRect[] {
    return this.pageRects;
  }

  getSize(): LibreOfficeWriterDocumentSize | null {
    return this.documentSize;
  }

  subscribe(listener: (event: LibreOfficeWriterEvent) => void): () => void {
    if (this.state === "disposed") throw new Error("Le moteur LibreOffice Writer est fermé.");
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async initialize(): Promise<void> {
    if (this.state === "disposed") throw new Error("Le moteur LibreOffice Writer est fermé.");
    if (this.runtime && (this.state === "ready" || this.state === "document-open")) return;
    if (this.initializePromise) return this.initializePromise;

    this.state = "initializing";
    this.initializePromise = (async () => {
      let runtime: LibreOfficeWriterRuntime | null = null;
      try {
        runtime = await this.createRuntime();
        await runtime.initialize();
        this.runtime = runtime;
        this.unsubscribeRuntime = runtime.subscribe(event => {
          if (this.state === "disposed") return;
          if (event.type === "document-size-changed") {
            this.documentSize = { width: event.width, height: event.height };
          }
          for (const listener of this.listeners) {
            try { listener(event); } catch { /* An observer must not break the LOK callback loop. */ }
          }
        });
        this.state = "ready";
      } catch (error) {
        if (runtime) await runtime.dispose().catch(() => undefined);
        this.state = "idle";
        throw error;
      }
    })().finally(() => {
      this.initializePromise = null;
    });
    return this.initializePromise;
  }

  async openDocument(name: string, bytes: Uint8Array): Promise<void> {
    if (!name.trim()) throw new Error("Le nom du document est obligatoire.");
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
      throw new Error("Le document est vide ou son contenu est invalide.");
    }
    await this.initialize();
    if (this.state === "opening") throw new Error("Un chargement de document LibreOffice Writer est déjà en cours.");
    const runtime = this.requireRuntime();
    if (this.state === "document-open") await runtime.closeDocument();
    this.pageRects = [];
    this.documentSize = null;
    this.state = "opening";
    try {
      await runtime.openDocument(name, bytes);
      const [rectangles, size] = await Promise.all([
        runtime.getPageRectangles(),
        runtime.getDocumentSize(),
      ]);
      this.validatePageGeometry(rectangles, size);
      this.pageRects = rectangles;
      this.documentSize = size;
      this.state = "document-open";
    } catch (error) {
      this.state = "ready";
      this.pageRects = [];
      this.documentSize = null;
      await runtime.closeDocument().catch(() => undefined);
      throw error;
    }
  }

  async renderTile(request: LibreOfficeWriterTileRequest): Promise<LibreOfficeWriterTile> {
    const runtime = this.requireOpenDocument();
    this.validateTileRequest(request);
    const tile = await runtime.paintTile(request);
    if (tile.width !== request.pixelWidth || tile.height !== request.pixelHeight) {
      throw new Error("LibreOfficeKit a retourné une tuile de dimensions inattendues.");
    }
    if (!(tile.pixels instanceof Uint8Array) || tile.pixels.byteLength !== tile.width * tile.height * 4) {
      throw new Error("Le tampon RGBA de la tuile LibreOfficeKit est incomplet.");
    }
    return tile;
  }

  postKeyEvent(event: LibreOfficeWriterKeyEvent): void {
    if (![event.charCode, event.keyCode].every(Number.isInteger)) throw new Error("Les codes clavier LibreOfficeKit doivent être des entiers.");
    this.requireOpenDocument().postKeyEvent(event);
  }

  postMouseEvent(event: LibreOfficeWriterMouseEvent): void {
    if (![event.x, event.y, event.count, event.buttons, event.modifiers].every(Number.isFinite) || event.count < 0) throw new Error("Les coordonnées ou options de souris LibreOfficeKit sont invalides.");
    this.requireOpenDocument().postMouseEvent({ ...event, x: Math.round(event.x), y: Math.round(event.y), count: Math.round(event.count) });
  }

  executeCommand(command: string, argumentsJson?: string, notifyWhenFinished = true): void {
    if (!command.startsWith(".uno:") || command.length <= 5) {
      throw new Error("Une commande UNO LibreOffice valide est requise.");
    }
    if (argumentsJson !== undefined) {
      try {
        JSON.parse(argumentsJson);
      } catch {
        throw new Error("Les arguments de la commande UNO doivent être un JSON valide.");
      }
    }
    this.requireOpenDocument().postUnoCommand(command, argumentsJson, notifyWhenFinished);
  }

  async saveAs(format: LibreOfficeWriterFormat): Promise<Uint8Array> {
    const bytes = await this.requireOpenDocument().saveAs(format);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
      throw new Error("LibreOfficeKit n'a produit aucun contenu lors de l'enregistrement.");
    }
    return bytes;
  }

  async closeDocument(): Promise<void> {
    if (this.state !== "document-open") return;
    await this.requireRuntime().closeDocument();
    this.pageRects = [];
    this.documentSize = null;
    this.state = "ready";
  }

  async dispose(): Promise<void> {
    if (this.state === "disposed") return;
    if (this.initializePromise) await this.initializePromise.catch(() => undefined);
    this.unsubscribeRuntime?.();
    this.unsubscribeRuntime = null;
    this.listeners.clear();
    const runtime = this.runtime;
    this.runtime = null;
    this.pageRects = [];
    this.documentSize = null;
    this.state = "disposed";
    if (runtime) await runtime.dispose();
  }

  private requireRuntime(): LibreOfficeWriterRuntime {
    if (!this.runtime || (this.state !== "ready" && this.state !== "opening" && this.state !== "document-open")) {
      throw new Error("Le moteur LibreOffice Writer n'est pas initialisé.");
    }
    return this.runtime;
  }

  private requireOpenDocument(): LibreOfficeWriterRuntime {
    if (this.state !== "document-open") {
      throw new Error("Aucun document LibreOffice Writer n'est ouvert.");
    }
    return this.requireRuntime();
  }

  private validatePageGeometry(
    rectangles: LibreOfficeWriterPageRect[],
    size: LibreOfficeWriterDocumentSize,
  ): void {
    if (!Array.isArray(rectangles) || rectangles.length === 0) {
      throw new Error("LibreOfficeKit n'a retourné aucune page pour ce document.");
    }
    if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) {
      throw new Error("Les dimensions du document LibreOfficeKit sont invalides.");
    }
    for (const rect of rectangles) {
      if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
        || rect.width <= 0 || rect.height <= 0) {
        throw new Error("LibreOfficeKit a retourné un rectangle de page invalide.");
      }
    }
  }

  private validateTileRequest(request: LibreOfficeWriterTileRequest): void {
    if (![request.x, request.y, request.width, request.height].every(Number.isFinite)
      || request.x < 0 || request.y < 0 || request.width <= 0 || request.height <= 0) {
      throw new Error("La zone de rendu LibreOfficeKit est invalide.");
    }
    if (![request.pixelWidth, request.pixelHeight].every(Number.isInteger)
      || request.pixelWidth <= 0 || request.pixelHeight <= 0
      || request.pixelWidth * request.pixelHeight > 4_194_304) {
      throw new Error("La taille du tampon de rendu LibreOfficeKit dépasse les limites autorisées.");
    }
  }
}
