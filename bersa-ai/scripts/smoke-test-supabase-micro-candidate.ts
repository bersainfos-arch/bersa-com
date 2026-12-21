/**
 * Read-only inference smoke test for a validated or unvalidated BERSA-MICRO version.
 * It loads the exact versioned INT8 weights from private Supabase, verifies
 * manifest/tokenizer/report hashes, and streams a short response. It never
 * validates, promotes or activates the candidate.
 */
import { countBersaParameters } from "../model/architecture";
import { decodeBersaArtifactManifest } from "../model/artifact-store";
import { loadBersaRuntimeFromArtifacts } from "../model/runtime-factory";
import { decodeBersaTokenizer } from "../model/tokenizer-checkpoint";
import { getBersaModelVersionRecord } from "../model/model-version-registry";
import { getBersaServerSupabaseArtifactStore } from "../model/supabase-artifact-store.server";
import { estimateBersaModelLoadMemory, assertBersaModelLoadFitsMemoryBudget } from "../model/load-memory-budget";
import { resolveBersaPrivateHostModelProfile } from "../src/private-host-model-profile";
import { createNativeBersaProvider } from "../src/native-provider";
import { measureBersaNodeAvailableMemoryBytes } from "../src/node-memory-budget.server";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required BERSA candidate smoke setting: ${name}.`);
  return value;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * A non-empty stream is not enough: random or collapsed token output must
 * never be reported as a successful conversational inference test.
 * This conservative lexical gate checks length, word diversity and relevance
 * to the exact French prompt. Human review is still required for activation.
 */
function assertUsefulFrenchAnswer(text: string): void {
  const normalized = text.normalize("NFKC").toLocaleLowerCase("fr")
    .replace(/[^\p{L}\p{N}'’-]+/gu, " ").trim();
  const words = normalized.split(/\s+/).filter(Boolean);
  const uniqueWords = new Set(words);
  const relevantTerms = /\b(recherche|scientifique|science|méthode|méthod|connaissance|question|observation|hypothèse|preuve|donnée|résultat|étude|savoir)\b/u;

  if (text.length < 45 || words.length < 8) {
    throw new Error("Generated answer is too short to demonstrate a useful French response.");
  }
  if (uniqueWords.size / words.length < 0.55) {
    throw new Error("Generated answer shows excessive repetition; candidate inference is not usable.");
  }
  if (!relevantTerms.test(normalized)) {
    throw new Error("Generated answer does not address the scientific-research prompt in French.");
  }
}

async function main(): Promise<void> {
  required("SUPABASE_URL");
  required("SUPABASE_SERVICE_ROLE_KEY");
  const versionId = required("BERSA_CANDIDATE_VERSION_ID");
  const profile = resolveBersaPrivateHostModelProfile("BERSA-MICRO");
  const config = profile.config;
  const store = getBersaServerSupabaseArtifactStore();

  process.stdout.write(`[smoke] loading version record ${versionId}\n`);
  const version = await getBersaModelVersionRecord(store, versionId);
  process.stdout.write(`[smoke] version record loaded; status=${version.status}\n`);
  if ((version.status !== "candidate" && version.status !== "validated") || version.modelName !== config.name) {
    throw new Error("Smoke test accepts only a candidate or validated BERSA-MICRO version; active and archived versions are excluded.");
  }
  const expectedManifestKey = `${version.artifactPrefix.replace(/\/+$/g, "")}/manifest.json`;
  if (version.artifactManifestKey !== expectedManifestKey) {
    throw new Error("Candidate manifest key does not match its immutable artifact prefix.");
  }

  process.stdout.write("[smoke] verifying model manifest\n");
  const manifestBytes = await store.get(version.artifactManifestKey);
  if (!manifestBytes) throw new Error("Candidate artifact manifest is missing.");
  if (await sha256Hex(manifestBytes) !== version.artifactManifestSha256) {
    throw new Error("Candidate artifact manifest SHA-256 mismatch.");
  }
  const manifest = decodeBersaArtifactManifest(manifestBytes);
  if (manifest.modelName !== config.name
    || manifest.totalParameterCount !== countBersaParameters(config).total) {
    throw new Error("Candidate artifact manifest does not match the BERSA-MICRO architecture.");
  }

  process.stdout.write("[smoke] verifying tokenizer\n");
  const tokenizerBytes = await store.get(`${version.artifactPrefix}/tokenizer.json`);
  if (!tokenizerBytes || tokenizerBytes.byteLength > 8 * 1024 * 1024) {
    throw new Error("Candidate tokenizer is missing or exceeds the Micro loading limit.");
  }
  if (await sha256Hex(tokenizerBytes) !== version.tokenizerSha256) {
    throw new Error("Candidate tokenizer SHA-256 mismatch.");
  }
  const tokenizer = decodeBersaTokenizer(tokenizerBytes);
  if (tokenizer.tokens.length !== config.vocabularySize) {
    throw new Error("Candidate tokenizer vocabulary does not match BERSA-MICRO.");
  }

  let trainingReport: unknown = null;
  if (version.trainingReportKey && version.trainingReportSha256) {
    const reportBytes = await store.get(version.trainingReportKey);
    if (!reportBytes || await sha256Hex(reportBytes) !== version.trainingReportSha256) {
      throw new Error("Candidate training report is missing or its SHA-256 does not match.");
    }
    trainingReport = JSON.parse(new TextDecoder().decode(reportBytes));
  }

  const maximumTensorBytes = manifest.tensors.reduce(
    (maximum, tensor) => Math.max(maximum, tensor.byteLength), 0,
  );
  process.stdout.write("[smoke] measuring available memory and load budget\n");
  const availableMemoryBytes = await measureBersaNodeAvailableMemoryBytes();
  const memoryEstimate = estimateBersaModelLoadMemory(config, {
    maximumTensorArtifactBytes: maximumTensorBytes,
    tokenizerBytes: tokenizerBytes.byteLength,
    runtimeReserveBytes: 64 * 1024 * 1024,
  });
  assertBersaModelLoadFitsMemoryBudget(memoryEstimate, availableMemoryBytes);

  process.stdout.write("[smoke] loading actual model weights into native runtime\n");
  const runtime = await loadBersaRuntimeFromArtifacts(store, config, {
    prefix: version.artifactPrefix,
    maximumArtifactBytes: 32 * 1024 * 1024,
    maximumTensorArtifactBytes: profile.maximumTensorArtifactBytes,
    maximumFloat32WeightBytes: profile.maximumTensorArtifactBytes,
    manifestBytes,
  }, {
    maximumWeightBytes: profile.maximumTensorArtifactBytes,
    maximumNewTokens: 48,
  });

  try {
    process.stdout.write("[smoke] model loaded; checking native provider health\n");
    const provider = createNativeBersaProvider({ runtime, tokenizer });
    if (!await provider.health()) throw new Error("Native BERSA-MICRO runtime did not become healthy.");
    const startedAt = Date.now();
    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      messages: [
        { role: "system", content: "Tu es BERSA-MICRO. Réponds en français, brièvement et sans inventer de source." },
        { role: "user", content: "Bonjour. Explique en une phrase ce qu'est la recherche scientifique." },
      ],
      temperature: 0.2,
      maxTokens: 48,
    })) chunks.push(chunk);
    const rawGeneratedText = chunks.join("");
    process.stdout.write(`[smoke] raw stream=${JSON.stringify(rawGeneratedText)}\n`);
    const generatedText = rawGeneratedText.trim();
    process.stdout.write(`[smoke] stream ended; chunks=${chunks.length}, rawCharacters=${rawGeneratedText.length}, trimmedCharacters=${generatedText.length}\n`);
    if (!generatedText) throw new Error("Candidate loaded but produced no streamed text.");
    assertUsefulFrenchAnswer(generatedText);
    process.stdout.write(JSON.stringify({
      status: "candidate-native-inference-smoke-passed",
      versionId,
      modelName: version.modelName,
      parameterCount: manifest.totalParameterCount,
      vocabularySize: tokenizer.tokens.length,
      contextWindow: config.maximumSequenceLength,
      streamedChunks: chunks.length,
      generatedCharacters: generatedText.length,
      generatedText,
      inferenceMilliseconds: Date.now() - startedAt,
      availableMemoryBytes,
      estimatedLoadMemoryBytes: memoryEstimate.estimatedPeakBytes,
      candidateStatus: version.status,
      validationReport: version.validation,
      trainingReport,
      activated: false,
      persistentStore: "Supabase Storage",
      qualityGate: "minimum French length, lexical diversity and prompt relevance",
      humanReviewRequiredBeforeActivation: true,
    }) + "\n");
  } finally {
    runtime.unload();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA candidate smoke failure.";
  process.stderr.write(`BERSA-MICRO candidate smoke failed: ${message}\n`);
  process.exitCode = 1;
});
