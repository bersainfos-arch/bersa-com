/**
 * Single-flight lifecycle manager for the native BERSA engine.
 * It coordinates startup and shutdown but does not decide where artifacts live.
 */
export type BersaEngineLifecycleState = "unloaded" | "loading" | "ready" | "unloading" | "unavailable";

export interface BersaEngineLifecycleSnapshot {
  readonly state: BersaEngineLifecycleState;
  readonly versionId: string | null;
  readonly lastError: string | null;
}

export class BersaEngineLifecycle<T> {
  private stateValue: BersaEngineLifecycleState = "unloaded";
  private value: T | null = null;
  private pendingLoad: Promise<T> | null = null;
  private lastErrorValue: string | null = null;

  status(): BersaEngineLifecycleSnapshot {
    const candidate = this.value as (T & { versionId?: unknown }) | null;
    return {
      state: this.stateValue,
      versionId: typeof candidate?.versionId === "string" ? candidate.versionId : null,
      lastError: this.lastErrorValue,
    };
  }

  /** Concurrent callers share one startup operation; failed startup is retryable. */
  load(factory: () => Promise<T>): Promise<T> {
    if (this.stateValue === "ready" && this.value !== null) return Promise.resolve(this.value);
    if (this.pendingLoad) return this.pendingLoad;
    if (this.stateValue === "unloading") return Promise.reject(new Error("BERSA engine is shutting down."));

    this.stateValue = "loading";
    this.lastErrorValue = null;
    const operation = Promise.resolve().then(factory).then((loaded) => {
      if (loaded === null || loaded === undefined) throw new Error("BERSA engine loader returned no engine.");
      this.value = loaded;
      this.stateValue = "ready";
      return loaded;
    }).catch((error: unknown) => {
      this.value = null;
      this.stateValue = "unavailable";
      this.lastErrorValue = error instanceof Error ? error.message : "Unknown BERSA engine startup error.";
      throw error;
    }).finally(() => {
      if (this.pendingLoad === operation) this.pendingLoad = null;
    });
    this.pendingLoad = operation;
    return operation;
  }

  /** Returns the loaded engine only while the lifecycle is ready. */
  get(): T {
    if (this.stateValue !== "ready" || this.value === null) {
      throw new Error("BERSA native engine is not ready.");
    }
    return this.value;
  }

  /** Refuses shutdown while a startup is in flight; caller supplies cleanup. */
  async unload(dispose: (value: T) => void | Promise<void>): Promise<void> {
    if (this.stateValue === "loading" || this.pendingLoad) {
      throw new Error("Cannot unload BERSA engine while startup is in progress.");
    }
    if (this.stateValue === "unloading") throw new Error("BERSA engine is already shutting down.");
    if (this.value === null) {
      this.stateValue = "unloaded";
      this.lastErrorValue = null;
      return;
    }
    const current = this.value;
    this.stateValue = "unloading";
    try {
      await dispose(current);
      this.value = null;
      this.stateValue = "unloaded";
      this.lastErrorValue = null;
    } catch (error) {
      this.value = current;
      this.stateValue = "ready";
      this.lastErrorValue = error instanceof Error ? error.message : "Unknown BERSA engine shutdown error.";
      throw error;
    }
  }
}