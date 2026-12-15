import { describe, expect, it } from "vitest";
import { BersaNativeEngineManager } from "./native-engine-manager";
import type { BersaLoadedNativeProvider } from "./native-provider";

function fakeLoaded(versionId: string, onUnload: () => void = () => {}): BersaLoadedNativeProvider {
  return {
    versionId,
    provider: {
      kind: "self-hosted",
      generate: async () => "réponse",
      stream: async function* () { yield "réponse"; },
      health: async () => true,
    },
    runtime: {
      unload: onUnload,
    } as unknown as BersaLoadedNativeProvider["runtime"],
  };
}

describe("BERSA native engine manager", () => {
  it("loads once for concurrent callers and exposes the provider only when ready", async () => {
    const manager = new BersaNativeEngineManager();
    let loads = 0;
    const factory = async () => {
      loads += 1;
      return fakeLoaded("candidate-1");
    };

    const [first, second] = await Promise.all([manager.load(factory), manager.load(factory)]);
    expect(first).toBe(second);
    expect(loads).toBe(1);
    expect(manager.status()).toEqual({
      state: "ready",
      versionId: "candidate-1",
      lastError: null,
    });
    expect(await manager.provider().health()).toBe(true);
  });

  it("reports unavailable after a failed load and permits a retry", async () => {
    const manager = new BersaNativeEngineManager();
    await expect(manager.load(async () => { throw new Error("artifact unavailable"); }))
      .rejects.toThrow("artifact unavailable");
    expect(manager.status().state).toBe("unavailable");

    await manager.load(async () => fakeLoaded("candidate-2"));
    expect(manager.status().versionId).toBe("candidate-2");
  });

  it("releases the runtime and returns to unloaded state", async () => {
    const manager = new BersaNativeEngineManager();
    let released = false;
    await manager.load(async () => fakeLoaded("candidate-3", () => { released = true; }));

    await manager.unload();

    expect(released).toBe(true);
    expect(manager.status()).toEqual({
      state: "unloaded",
      versionId: null,
      lastError: null,
    });
    expect(() => manager.provider()).toThrow("not ready");
  });

  it("keeps the engine ready when runtime refuses shutdown", async () => {
    const manager = new BersaNativeEngineManager();
    await manager.load(async () => fakeLoaded("candidate-4", () => {
      throw new Error("generation still active");
    }));

    await expect(manager.unload()).rejects.toThrow("generation still active");
    expect(manager.status().state).toBe("ready");
    expect(await manager.provider().health()).toBe(true);
  });
});
