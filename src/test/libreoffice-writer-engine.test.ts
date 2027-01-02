import { describe, expect, it, vi } from "vitest";
import {
  LibreOfficeWriterEngine,
  type LibreOfficeWriterRuntime,
  type LibreOfficeWriterEvent,
  type LibreOfficeWriterTileRequest,
} from "@/lib/libreoffice-writer-engine";

function createRuntime() {
  const events = new Set<(event: LibreOfficeWriterEvent) => void>();
  const runtime: LibreOfficeWriterRuntime = {
    initialize: vi.fn(async () => undefined),
    openDocument: vi.fn(async () => undefined),
    closeDocument: vi.fn(async () => undefined),
    getPageRectangles: vi.fn(async () => [{ x: 0, y: 0, width: 11906, height: 16838 }]),
    getDocumentSize: vi.fn(async () => ({ width: 11906, height: 16838 })),
    paintTile: vi.fn(async (request: LibreOfficeWriterTileRequest) => ({
      width: request.pixelWidth,
      height: request.pixelHeight,
      pixels: new Uint8Array(request.pixelWidth * request.pixelHeight * 4),
    })),
    postKeyEvent: vi.fn(),
    postMouseEvent: vi.fn(),
    postUnoCommand: vi.fn(),
    saveAs: vi.fn(async () => new Uint8Array([1, 2, 3])),
    subscribe: vi.fn((listener: (event: LibreOfficeWriterEvent) => void) => {
      events.add(listener);
      return () => events.delete(listener);
    }),
    dispose: vi.fn(async () => undefined),
  };
  return { runtime, emit: (event: LibreOfficeWriterEvent) => events.forEach(listener => listener(event)) };
}

describe("adaptateur du moteur LibreOffice Writer", () => {
  it("initialise une seule instance et récupère les rectangles physiques fournis par LOK", async () => {
    const { runtime } = createRuntime();
    const engine = new LibreOfficeWriterEngine(async () => runtime);
    await Promise.all([engine.initialize(), engine.initialize()]);
    await engine.openDocument("exemple.odt", new Uint8Array([1]));
    expect(runtime.initialize).toHaveBeenCalledTimes(1);
    expect(engine.getState()).toBe("document-open");
    expect(engine.getPages()).toEqual([{ x: 0, y: 0, width: 11906, height: 16838 }]);
    expect(engine.getSize()).toEqual({ width: 11906, height: 16838 });
  });

  it("refuse les faux rectangles, les tuiles invalides et les tampons incomplets", async () => {
    const { runtime } = createRuntime();
    const engine = new LibreOfficeWriterEngine(async () => runtime);
    await engine.openDocument("exemple.odt", new Uint8Array([1]));
    await expect(engine.renderTile({ x: -1, y: 0, width: 100, height: 100, pixelWidth: 10, pixelHeight: 10 }))
      .rejects.toThrow("zone de rendu");
    runtime.paintTile = vi.fn(async () => ({ width: 10, height: 10, pixels: new Uint8Array(4) }));
    await expect(engine.renderTile({ x: 0, y: 0, width: 100, height: 100, pixelWidth: 10, pixelHeight: 10 }))
      .rejects.toThrow("tampon RGBA");
  });

  it("transmet les événements clavier, souris et commandes UNO au moteur sans recalcul HTML", async () => {
    const { runtime } = createRuntime();
    const engine = new LibreOfficeWriterEngine(async () => runtime);
    await engine.openDocument("exemple.odt", new Uint8Array([1]));
    engine.postKeyEvent({ type: 0, charCode: 65, keyCode: 65 });
    engine.postMouseEvent({ type: 0, x: 120, y: 240, count: 1, buttons: 1, modifiers: 0 });
    engine.executeCommand(".uno:Bold", "{}", true);
    expect(runtime.postKeyEvent).toHaveBeenCalledWith({ type: 0, charCode: 65, keyCode: 65 });
    expect(runtime.postMouseEvent).toHaveBeenCalledWith({ type: 0, x: 120, y: 240, count: 1, buttons: 1, modifiers: 0 });
    expect(runtime.postUnoCommand).toHaveBeenCalledWith(".uno:Bold", "{}", true);
    expect(() => engine.executeCommand("Bold")).toThrow("commande UNO");
    expect(() => engine.executeCommand(".uno:Bold", "{")).toThrow("JSON valide");
  });

  it("propage les invalidations de document et exporte uniquement des octets non vides", async () => {
    const { runtime, emit } = createRuntime();
    const engine = new LibreOfficeWriterEngine(async () => runtime);
    const listener = vi.fn();
    engine.subscribe(listener);
    await engine.openDocument("exemple.odt", new Uint8Array([1]));
    emit({ type: "document-size-changed", width: 12000, height: 17000 });
    expect(engine.getSize()).toEqual({ width: 12000, height: 17000 });
    expect(listener).toHaveBeenCalled();
    expect(await engine.saveAs("pdf")).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("ferme proprement le document et interdit toute utilisation après destruction", async () => {
    const { runtime } = createRuntime();
    const engine = new LibreOfficeWriterEngine(async () => runtime);
    await engine.openDocument("exemple.odt", new Uint8Array([1]));
    await engine.closeDocument();
    expect(engine.getState()).toBe("ready");
    await engine.dispose();
    expect(engine.getState()).toBe("disposed");
    await expect(engine.initialize()).rejects.toThrow("fermé");
    expect(runtime.dispose).toHaveBeenCalledTimes(1);
  });

  it("réinitialise son état si le chargement du runtime échoue", async () => {
    const engine = new LibreOfficeWriterEngine(async () => { throw new Error("WASM indisponible"); });
    await expect(engine.initialize()).rejects.toThrow("WASM indisponible");
    expect(engine.getState()).toBe("idle");
  });

  it("n'accepte pas un document vide", async () => {
    const engine = new LibreOfficeWriterEngine(async () => createRuntime().runtime);
    await expect(engine.openDocument("vide.odt", new Uint8Array())).rejects.toThrow("vide");
  });
});
