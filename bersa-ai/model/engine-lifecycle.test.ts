import { describe, expect, it } from "vitest";
import { BersaEngineLifecycle } from "./engine-lifecycle";

describe("BERSA engine lifecycle", () => {
  it("deduplicates concurrent startup calls", async () => {
    const lifecycle = new BersaEngineLifecycle<{ versionId: string }>();
    let starts = 0;
    const factory = async () => { starts += 1; return { versionId: "v1" }; };
    const [first, second] = await Promise.all([lifecycle.load(factory), lifecycle.load(factory)]);
    expect(first).toBe(second);
    expect(starts).toBe(1);
    expect(lifecycle.status()).toEqual({ state: "ready", versionId: "v1", lastError: null });
  });

  it("refuses shutdown during startup without cancelling the shared load", async () => {
    const lifecycle = new BersaEngineLifecycle<{ versionId: string }>();
    let finish!: (value: { versionId: string }) => void;
    const pending = lifecycle.load(() => new Promise((resolve) => { finish = resolve; }));
    await expect(lifecycle.unload(() => undefined)).rejects.toThrow("startup is in progress");
    expect(lifecycle.status().state).toBe("loading");
    finish({ versionId: "v-started" });
    await expect(pending).resolves.toMatchObject({ versionId: "v-started" });
    expect(lifecycle.status()).toEqual({ state: "ready", versionId: "v-started", lastError: null });
  });

  it("rejects an empty loader result and permits a clean retry", async () => {
    const lifecycle = new BersaEngineLifecycle<object>();
    await expect(lifecycle.load(async () => null as unknown as object)).rejects.toThrow("returned no engine");
    expect(lifecycle.status().state).toBe("unavailable");
    await expect(lifecycle.load(async () => ({}))).resolves.toEqual({});
    expect(lifecycle.status().state).toBe("ready");
  });

  it("marks startup unavailable after failure and permits retry", async () => {
    const lifecycle = new BersaEngineLifecycle<string>();
    await expect(lifecycle.load(async () => { throw new Error("artifact missing"); })).rejects.toThrow("artifact missing");
    expect(lifecycle.status().state).toBe("unavailable");
    await expect(lifecycle.load(async () => "ready")).resolves.toBe("ready");
    expect(lifecycle.status().state).toBe("ready");
  });

  it("refuses access before ready and disposes a ready engine", async () => {
    const lifecycle = new BersaEngineLifecycle<{ versionId: string }>();
    expect(() => lifecycle.get()).toThrow("not ready");
    await lifecycle.load(async () => ({ versionId: "v2" }));
    let disposed = false;
    await lifecycle.unload(() => { disposed = true; });
    expect(disposed).toBe(true);
    expect(lifecycle.status().state).toBe("unloaded");
    expect(() => lifecycle.get()).toThrow("not ready");
  });

  it("restores ready state if disposal fails", async () => {
    const lifecycle = new BersaEngineLifecycle<string>();
    await lifecycle.load(async () => "engine");
    await expect(lifecycle.unload(() => { throw new Error("busy"); })).rejects.toThrow("busy");
    expect(lifecycle.get()).toBe("engine");
    expect(lifecycle.status().state).toBe("ready");
  });
});