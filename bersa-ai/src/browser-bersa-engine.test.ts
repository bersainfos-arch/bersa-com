import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBersaBrowserEngine } from "./browser-bersa-engine";

beforeEach(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BERSA browser engine bootstrap", () => {
  it("refuses to initialize outside a browser", () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);
    expect(() => createBersaBrowserEngine({
      repository: { owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png" },
      availableMemoryBytes: 1024 * 1024 * 1024,
    })).toThrow("must be initialized in a browser");
  });

  it("requires an explicit positive memory budget", () => {
    expect(() => createBersaBrowserEngine({
      repository: { owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png" },
      availableMemoryBytes: 0,
    })).toThrow("explicit browser memory budget");
  });

  it("rejects inconsistent artifact and runtime budgets", () => {
    expect(() => createBersaBrowserEngine({
      repository: { owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png" },
      availableMemoryBytes: 1024 * 1024 * 1024,
      maximumFloat32WeightBytes: 600 * 1024 * 1024,
      maximumWeightBytes: 512 * 1024 * 1024,
    })).toThrow("cannot exceed the runtime weight budget");
  });

  it("creates lazily without fetching model artifacts", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const engine = createBersaBrowserEngine({
      repository: { owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png" },
      availableMemoryBytes: 1024 * 1024 * 1024,
    });
    expect(engine.status().state).toBe("unloaded");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("fails closed when no validated active BERSA-LM version is published", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    const engine = createBersaBrowserEngine({
      repository: { owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png" },
      availableMemoryBytes: 1024 * 1024 * 1024,
    });
    await expect(engine.load()).rejects.toThrow("No active BERSA model version is registered");
    expect(engine.status().state).toBe("unavailable");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

});
