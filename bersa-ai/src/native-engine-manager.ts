/**
 * Owns the lifecycle of the native BERSA chat engine.
 *
 * This manager is intentionally provider-neutral at the lifecycle boundary:
 * artifact loading is injected, while shutdown releases the native runtime's
 * model-weight reference. It does not introduce an inference vendor or API key.
 */
import { BersaEngineLifecycle, type BersaEngineLifecycleSnapshot } from "../model/engine-lifecycle";
import type { BersaArtifactStore } from "../model/artifact-store";
import type { BersaActiveRuntimeLoadOptions } from "../model/active-model-loader";
import {
  loadActiveNativeBersaProvider,
  loadNativeBersaProviderFromR2,
  type BersaLoadedNativeProvider,
} from "./native-provider";
import type { BersaProvider } from "./types";
import type { BersaR2Bucket } from "../model/cloudflare-r2-store";

export class BersaNativeEngineManager {
  private readonly lifecycle = new BersaEngineLifecycle<BersaLoadedNativeProvider>();

  /** Concurrent startup requests share one artifact load and one runtime. */
  load(factory: () => Promise<BersaLoadedNativeProvider>): Promise<BersaLoadedNativeProvider> {
    return this.lifecycle.load(factory);
  }

  loadFromStore(
    store: BersaArtifactStore,
    options: BersaActiveRuntimeLoadOptions,
  ): Promise<BersaLoadedNativeProvider> {
    return this.load(() => loadActiveNativeBersaProvider(store, options));
  }

  loadFromR2(
    bucket: BersaR2Bucket,
    options: BersaActiveRuntimeLoadOptions,
  ): Promise<BersaLoadedNativeProvider> {
    return this.load(() => loadNativeBersaProviderFromR2(bucket, options));
  }

  /** Returns the native provider only after a validated model is ready. */
  provider(): BersaProvider {
    return this.lifecycle.get().provider;
  }

  status(): BersaEngineLifecycleSnapshot {
    return this.lifecycle.status();
  }

  /** Releases model weights; runtime refuses shutdown while generation is active. */
  unload(): Promise<void> {
    return this.lifecycle.unload((loaded) => loaded.runtime.unload());
  }
}
