import { BERSA_MICRO_CONFIG, countBersaParameters } from "./shared/architecture.ts";
import type { BersaArtifactStore } from "./shared/artifact-store.ts";
import { decodeBersaArtifactManifest } from "./shared/artifact-store.ts";
import { loadBersaRuntimeFromArtifacts } from "./shared/runtime-factory.ts";
import { BersaModelRuntime } from "./shared/runtime.ts";
import { decodeBersaTokenizer, type BersaTokenizer } from "./shared/tokenizer-runtime.ts";
import { fitBersaMessagesToContext } from "./shared/context-window.ts";

const MODEL_NAME = BERSA_MICRO_CONFIG.name;
const MAX_ARTIFACT_BYTES = 32 * 1024 * 1024;
const MAX_TENSOR_BYTES = 8 * 1024 * 1024;
const MAX_WEIGHT_BYTES = 8 * 1024 * 1024;
const MAX_NEW_TOKENS = 96;
const STORAGE_PREFIX = "bersa-ai/";

type VersionRecord = {
  versionId: string;
  modelName: string;
  status: string;
  artifactPrefix: string;
  artifactManifestKey: string;
  artifactManifestSha256: string;
  tokenizerSha256: string;
  validation?: { passed?: boolean; promotionEligible?: boolean } | null;
};

type LoadedEngine = {
  versionId: string;
  runtime: BersaModelRuntime;
  tokenizer: BersaTokenizer;
  loadedAt: number;
};

const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const legacyServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
const serviceRoleKey = legacyServiceRoleKey || (() => {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
    return keys["default"] ?? "";
  } catch {
    return "";
  }
})();
const publishableKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim()
  || (() => {
    try {
      const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}") as Record<string, string>;
      return keys["default"] ?? "";
    } catch {
      return "";
    }
  })();
const serviceHeaders: Record<string, string> = {
  apikey: serviceRoleKey,
  authorization: `Bearer ${serviceRoleKey}`,

};
const storageBucket = Deno.env.get("BERSA_AI_STORAGE_BUCKET")?.trim() || "bersa-lm-storage";

if (!supabaseUrl || !serviceRoleKey) {
  console.error("BERSA-MICRO Edge Function is missing its private Supabase storage configuration.");
}

class SupabaseArtifactStore implements BersaArtifactStore {
  async get(key: string): Promise<Uint8Array | null> {
    if (!/^[a-zA-Z0-9._/-]+$/.test(key) || key.includes("..")) {
      throw new Error("Invalid BERSA artifact key.");
    }
    const encodedPath = (STORAGE_PREFIX + key).split("/").map(encodeURIComponent).join("/");
    const response = await fetch(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(storageBucket)}/${encodedPath}`,
      {
        headers: serviceHeaders,
        cache: "no-store",
      },
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`BERSA artifact storage returned HTTP ${response.status}.`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async put(_key: string, _value: Uint8Array, _metadata?: Readonly<Record<string, string>>): Promise<void> {
    throw new Error("BERSA inference storage is read-only.");
  }
}

const artifactStore = new SupabaseArtifactStore();

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function authenticateUser(request: Request): Promise<string | null> {
  const authorization = request.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(authorization) || !publishableKey) return null;
  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: publishableKey, authorization },
    cache: "no-store",
  });
  if (!response.ok) return null;
  const user = await response.json() as { id?: unknown };
  return typeof user.id === "string" && user.id ? user.id : null;
}

async function getActiveVersionId(): Promise<string | null> {
  const response = await fetch(
    `${supabaseUrl}/rest/v1/rpc/bersa_get_active_model_version`,
    {
      method: "POST",
      headers: { ...serviceHeaders, "content-type": "application/json" },
      body: JSON.stringify({ p_model_name: MODEL_NAME }),
      cache: "no-store",
    },
  );
  if (!response.ok) throw new Error(`BERSA active-model RPC returned HTTP ${response.status}.`);
  const result = await response.json() as {
    pointer?: { versionId?: unknown } | null;
  };
  const versionId = result?.pointer?.versionId;
  return typeof versionId === "string" && versionId.trim() ? versionId : null;
}

async function loadEngine(versionId: string, expectedStatus: "candidate" | "active"): Promise<LoadedEngine> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(versionId)) {
    throw new Error("Invalid BERSA model version identifier.");
  }
  const versionBytes = await artifactStore.get(`model-versions/${versionId}/version.json`);
  if (!versionBytes) throw new Error("BERSA model version record is missing.");
  const version = JSON.parse(new TextDecoder().decode(versionBytes)) as VersionRecord;
  // Candidate smoke tests may inspect a technically validated version, but this
  // diagnostic path never activates it. Production inference still requires
  // the separately promoted active status and promotionEligible validation.
  const statusEligible = expectedStatus === "active"
    ? version.status === "active"
    : version.status === "candidate" || version.status === "validated";
  if (version.versionId !== versionId || version.modelName !== MODEL_NAME || !statusEligible) {
    throw new Error("BERSA model version is not eligible for this inference mode.");
  }
  if (expectedStatus === "active" && (version.validation?.passed !== true || version.validation.promotionEligible !== true)) {
    throw new Error("BERSA active model has no passing independent validation report.");
  }
  const expectedManifestKey = `${version.artifactPrefix.replace(/\/+$/g, "")}/manifest.json`;
  if (version.artifactManifestKey !== expectedManifestKey) {
    throw new Error("BERSA model manifest key does not match its immutable artifact prefix.");
  }

  const manifestBytes = await artifactStore.get(version.artifactManifestKey);
  if (!manifestBytes || await sha256Hex(manifestBytes) !== version.artifactManifestSha256) {
    throw new Error("BERSA model manifest is missing or its SHA-256 is invalid.");
  }
  const manifest = decodeBersaArtifactManifest(manifestBytes);
  const expectedParameterCount = countBersaParameters(BERSA_MICRO_CONFIG).total;
  if (manifest.modelName !== MODEL_NAME || manifest.totalParameterCount !== expectedParameterCount) {
    throw new Error(
      "BERSA model manifest mismatch: model=" + manifest.modelName
      + ", parameters=" + manifest.totalParameterCount
      + ", expectedModel=" + MODEL_NAME
      + ", expectedParameters=" + expectedParameterCount
      + ", tensors=" + manifest.tensors.map((tensor) =>
        tensor.name + "[" + tensor.shape.join("x") + "]=" + tensor.byteLength
      ).join(";") + ".",
    );
  }

  const tokenizerBytes = await artifactStore.get(`${version.artifactPrefix}/tokenizer.json`);
  if (!tokenizerBytes || tokenizerBytes.byteLength > 8 * 1024 * 1024
    || await sha256Hex(tokenizerBytes) !== version.tokenizerSha256) {
    throw new Error("BERSA tokenizer is missing, oversized or has an invalid SHA-256.");
  }
  const tokenizer = decodeBersaTokenizer(tokenizerBytes);
  if (tokenizer.tokens.length !== BERSA_MICRO_CONFIG.vocabularySize) {
    throw new Error("BERSA tokenizer vocabulary does not match the Micro architecture.");
  }

  const runtime = await loadBersaRuntimeFromArtifacts(artifactStore, BERSA_MICRO_CONFIG, {
    prefix: version.artifactPrefix,
    maximumArtifactBytes: MAX_ARTIFACT_BYTES,
    maximumTensorArtifactBytes: MAX_TENSOR_BYTES,
    maximumFloat32WeightBytes: MAX_WEIGHT_BYTES,
    manifestBytes,
    maximumConcurrentTensors: 8,
  }, {
    maximumWeightBytes: MAX_WEIGHT_BYTES,
    maximumNewTokens: MAX_NEW_TOKENS,
  });
  if (!runtime.status().loaded) {
    runtime.unload();
    throw new Error("BERSA-MICRO runtime did not become ready.");
  }
  return { versionId, runtime, tokenizer, loadedAt: Date.now() };
}

let cachedActiveEngine: LoadedEngine | null = null;
let activeEngineLoad: Promise<LoadedEngine> | null = null;
let cachedCandidateEngine: LoadedEngine | null = null;
let candidateEngineLoad: Promise<LoadedEngine> | null = null;
let inferenceQueue: Promise<void> = Promise.resolve();
const requestWindows = new Map<string, { startedAt: number; count: number }>();

async function getActiveEngine(versionId: string): Promise<LoadedEngine> {
  if (cachedActiveEngine?.versionId === versionId && cachedActiveEngine.runtime.status().loaded) {
    return cachedActiveEngine;
  }
  if (activeEngineLoad) {
    const loaded = await activeEngineLoad;
    if (loaded.versionId === versionId) return loaded;
  }
  activeEngineLoad = loadEngine(versionId, "active");
  try {
    const loaded = await activeEngineLoad;
    const previous = cachedActiveEngine;
    cachedActiveEngine = loaded;
    if (previous && previous.versionId !== versionId) {
      try { previous.runtime.unload(); } catch { /* an in-flight request releases it naturally */ }
    }
    return loaded;
  } finally {
    activeEngineLoad = null;
  }
}

async function getCandidateEngine(versionId: string): Promise<LoadedEngine> {
  if (cachedCandidateEngine?.versionId === versionId && cachedCandidateEngine.runtime.status().loaded) {
    return cachedCandidateEngine;
  }
  if (candidateEngineLoad) {
    const loaded = await candidateEngineLoad;
    if (loaded.versionId === versionId) return loaded;
  }
  candidateEngineLoad = loadEngine(versionId, "candidate");
  try {
    const loaded = await candidateEngineLoad;
    const previous = cachedCandidateEngine;
    cachedCandidateEngine = loaded;
    if (previous && previous.versionId !== versionId) {
      try { previous.runtime.unload(); } catch { /* an in-flight diagnostic releases it naturally */ }
    }
    return loaded;
  } finally {
    candidateEngineLoad = null;
  }
}

async function withInferenceQueue<T>(operation: () => Promise<T>): Promise<T> {
  const previous = inferenceQueue;
  let release!: () => void;
  inferenceQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

function consumeUserRateLimit(userId: string): boolean {
  const now = Date.now();
  const existing = requestWindows.get(userId);
  if (!existing || now - existing.startedAt >= 60_000) {
    requestWindows.set(userId, { startedAt: now, count: 1 });
    if (requestWindows.size > 2_000) {
      for (const [key, value] of requestWindows) {
        if (now - value.startedAt >= 60_000) requestWindows.delete(key);
      }
    }
    return true;
  }
  if (existing.count >= 20) return false;
  existing.count += 1;
  return true;
}

function validateMessages(value: unknown): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  if (!Array.isArray(value) || value.length === 0 || value.length > 32) {
    throw new Error("BERSA chat requires between 1 and 32 messages.");
  }
  let totalBytes = 0;
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid BERSA message.");
    const message = item as Record<string, unknown>;
    if (message.role !== "system" && message.role !== "user" && message.role !== "assistant") {
      throw new Error("Invalid BERSA message role.");
    }
    if (typeof message.content !== "string" || message.content.length > 12_000) {
      throw new Error("Invalid or oversized BERSA message content.");
    }
    totalBytes += new TextEncoder().encode(message.content).byteLength;
    if (totalBytes > 24_000) throw new Error("BERSA conversation exceeds the edge request limit.");
    messages.push({ role: message.role, content: message.content });
  }
  return messages;
}

function buildPrompt(messages: readonly { role: "system" | "user" | "assistant"; content: string }[]): string {
  return messages.map((message) =>
    `<| ${message.role} |>\n${message.content.trim()}\n`
  ).join("\n") + "<| assistant |>\n";
}

function generationOptions(
  tokenizer: BersaTokenizer,
  requestedTokens: unknown,
  requestedTemperature: unknown,
) {
  const maxNewTokens = Math.min(
    MAX_NEW_TOKENS,
    Math.max(1, Number.isFinite(requestedTokens) ? Math.floor(Number(requestedTokens)) : MAX_NEW_TOKENS),
  );
  const temperature = Number.isFinite(requestedTemperature)
    ? Math.min(1.2, Math.max(0, Number(requestedTemperature)))
    : 0.4;
  return {
    maxNewTokens,
    temperature,
    topK: Math.min(40, tokenizer.tokens.length),
    eosTokenId: 3,
    bannedTokenIds: tokenizer.tokens.flatMap((token, tokenId) =>
      tokenId === 0 || tokenId === 1 || tokenId === 2 || token.startsWith("<unused_")
        ? [tokenId] : []),
  };
}

function sseChunk(content: string): Uint8Array {
  return new TextEncoder().encode(
    "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n",
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

Deno.serve(async (request: Request): Promise<Response> => {
  try {
    if (!supabaseUrl || !serviceRoleKey) return jsonResponse({ error: "BERSA inference storage is not configured." }, 503);
    if (request.method === "OPTIONS") return new Response(null, { status: 204 });
    if (request.method === "GET") {
      const activeVersionId = await getActiveVersionId();
      return jsonResponse({
        status: activeVersionId ? "active-model-present" : "no-active-model",
        modelName: MODEL_NAME,
        activeVersionId,
        cachedVersionId: cachedActiveEngine?.versionId ?? null,
      });
    }
    if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

    const authorization = request.headers.get("authorization") ?? "";
    const bearerToken = authorization.replace(/^Bearer\s+/i, "").trim();
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 32_000) {
      return jsonResponse({ error: "BERSA request is too large." }, 413);
    }
    const payload = JSON.parse(raw) as Record<string, unknown>;
    if (payload.mode === "candidate_smoke" || payload.mode === "candidate_stream_smoke") {
      if (!legacyServiceRoleKey || bearerToken !== legacyServiceRoleKey || typeof payload.versionId !== "string") {
        return jsonResponse({ error: "Candidate smoke access requires the private service-role credential." }, 403);
      }
      const messages = validateMessages(payload.messages ?? [
        { role: "system", content: "Tu es BERSA-MICRO. Réponds en français, brièvement." },
        { role: "user", content: "Explique en une phrase ce qu'est la recherche scientifique." },
      ]);
      const loadStartedAt = Date.now();
      const engine = await getCandidateEngine(payload.versionId);
      const loadMilliseconds = Date.now() - loadStartedAt;
      const options = generationOptions(
        engine.tokenizer,
        Math.min(MAX_NEW_TOKENS, Number(payload.maxTokens) || 32),
        Number.isFinite(payload.temperature) ? Number(payload.temperature) : 0.2,
      );
      const maximumPromptTokens = Math.max(
        1, BERSA_MICRO_CONFIG.maximumSequenceLength - options.maxNewTokens,
      );
      const fittedMessages = fitBersaMessagesToContext(
        messages,
        maximumPromptTokens,
        (candidate) => 1 + engine.tokenizer.encode(buildPrompt(candidate)).length,
      );
      if (!fittedMessages) {
        return jsonResponse({ error: "System instructions and the latest message exceed the BERSA-MICRO context window." }, 413);
      }
      const promptTokenIds = [2, ...engine.tokenizer.encode(buildPrompt(fittedMessages))];
      if (payload.mode === "candidate_smoke") {
        const generationStartedAt = Date.now();
        const generated = await withInferenceQueue(async () =>
          engine.runtime.generate(promptTokenIds, options)
        );
        const generatedText = engine.tokenizer.decode(generated.generatedTokenIds).trim();
        if (!generatedText) return jsonResponse({ error: "Candidate produced no text." }, 502);
        return jsonResponse({
          status: "candidate-edge-inference-smoke-passed",
          versionId: engine.versionId,
          modelName: MODEL_NAME,
          parameterCount: countBersaParameters(BERSA_MICRO_CONFIG).total,
          generatedText,
          generatedCharacters: generatedText.length,
          generatedTokens: generated.generatedTokenIds.length,
          loadMilliseconds,
          generationMilliseconds: Date.now() - generationStartedAt,
          activated: false,
        });
      }

      let cancelled = false;
      let iterator: AsyncGenerator<{ tokenId: number }, unknown, unknown> | null = null;
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            await withInferenceQueue(async () => {
              if (request.signal.aborted || cancelled) return;
              iterator = engine.runtime.stream(promptTokenIds, {
                ...options,
                ...(request.signal ? { signal: request.signal } : {}),
              });
              for await (const event of iterator) {
                if (request.signal.aborted || cancelled) return;
                const chunk = engine.tokenizer.decode([event.tokenId]);
                if (chunk) controller.enqueue(sseChunk(chunk));
              }
            });
            if (!request.signal.aborted && !cancelled) {
              controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
              controller.close();
            }
          } catch (error) {
            console.error("BERSA-MICRO candidate stream smoke failed:", error);
            if (!request.signal.aborted && !cancelled) {
              controller.enqueue(new TextEncoder().encode(
                "data: " + JSON.stringify({ error: "BERSA-MICRO candidate stream failed." }) + "\n\n",
              ));
              controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
              controller.close();
            }
          } finally {
            iterator = null;
          }
        },
        cancel() {
          cancelled = true;
          void iterator?.return?.(undefined);
        },
      });
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          "x-content-type-options": "nosniff",
        },
      });
    }

    const userId = await authenticateUser(request);
    if (!userId) return jsonResponse({ error: "Authenticated user access is required for chat inference." }, 401);
    if (!consumeUserRateLimit(userId)) return jsonResponse({ error: "BERSA inference rate limit exceeded." }, 429);
    if (payload.versionId !== undefined) return jsonResponse({ error: "Chat cannot select an untrusted model version." }, 400);

    const activeVersionId = await getActiveVersionId();
    if (!activeVersionId) return jsonResponse({ error: "No independently validated BERSA-MICRO version is active." }, 503);
    const messages = validateMessages(payload.messages);
    const engine = await getActiveEngine(activeVersionId);
    const options = generationOptions(engine.tokenizer, payload.maxTokens, payload.temperature);
    const maximumPromptTokens = Math.max(
      1, BERSA_MICRO_CONFIG.maximumSequenceLength - options.maxNewTokens,
    );
    const fittedMessages = fitBersaMessagesToContext(
      messages,
      maximumPromptTokens,
      (candidate) => 1 + engine.tokenizer.encode(buildPrompt(candidate)).length,
    );
    if (!fittedMessages) {
      return jsonResponse({ error: "System instructions and the latest message exceed the BERSA-MICRO context window." }, 413);
    }
    const promptTokenIds = [2, ...engine.tokenizer.encode(buildPrompt(fittedMessages))];
    let cancelled = false;
    let iterator: AsyncGenerator<{ tokenId: number }, unknown, unknown> | null = null;
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          await withInferenceQueue(async () => {
            if (request.signal.aborted || cancelled) return;
            iterator = engine.runtime.stream(promptTokenIds, {
              ...options,
              ...(request.signal ? { signal: request.signal } : {}),
            });
            for await (const event of iterator) {
              if (request.signal.aborted || cancelled) return;
              const chunk = engine.tokenizer.decode([event.tokenId]);
              if (chunk) controller.enqueue(sseChunk(chunk));
            }
          });
          if (!request.signal.aborted && !cancelled) {
            controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
            controller.close();
          }
        } catch (error) {
          console.error("BERSA-MICRO edge inference failed:", error);
          if (!request.signal.aborted && !cancelled) {
            controller.enqueue(new TextEncoder().encode(
              "data: " + JSON.stringify({ error: "BERSA-MICRO generation failed." }) + "\n\n",
            ));
            controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
            controller.close();
          }
        } finally {
          iterator = null;
        }
      },
      cancel() {
        cancelled = true;
        void iterator?.return?.(undefined);
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error("BERSA-MICRO Edge Function request failed:", error);
    return jsonResponse({ error: "BERSA-MICRO inference is temporarily unavailable." }, 503);
  }
});
