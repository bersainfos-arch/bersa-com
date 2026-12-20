/**
 * Read-only diagnostic for a real BERSA-owned private compute host.
 *
 * Run with Bun after configuring the private artifact directory. This script
 * measures the current process/container; it never creates storage, starts
 * training, downloads a corpus, or changes the model registry.
 */
import { planBersaModelCapacity } from "../model/capacity-planner";
import { measureBersaPrivateHostCapacity } from "../model/private-host-capacity-measurement.server";

function positiveIntegerEnvironment(name: string): number {
  const raw = process.env[name]?.trim() ?? "";
  const value = Number(raw);
  if (!raw || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be set to a positive integer byte count.`);
  }
  return value;
}

async function main(): Promise<void> {
  const requiredDiskBytes = positiveIntegerEnvironment("BERSA_PREFLIGHT_REQUIRED_DISK_BYTES");
  const maximumTokenizerBytes = positiveIntegerEnvironment("BERSA_PREFLIGHT_MAX_TOKENIZER_BYTES");
  const runtimeReserveBytes = process.env["BERSA_PREFLIGHT_RUNTIME_RESERVE_BYTES"]?.trim()
    ? positiveIntegerEnvironment("BERSA_PREFLIGHT_RUNTIME_RESERVE_BYTES")
    : 64 * 1024 * 1024;

  const host = await measureBersaPrivateHostCapacity({ requiredDiskBytes });
  const plan = planBersaModelCapacity({
    measurements: host.measurements,
    requiredDiskBytes,
    maximumTokenizerBytes,
    runtimeReserveBytes,
    requestedModelName: process.env["BERSA_AI_MODEL"]?.trim() || "BERSA-MICRO",
  });

  const report = {
    status: plan.selected ? "capacity-fit-performance-unverified" : "blocked",
    artifactRootDirectory: host.artifactRootDirectory,
    memorySource: host.memorySource,
    diskSource: host.diskSource,
    measurements: host.measurements,
    selectedProfile: plan.selected?.config.name ?? null,
    selectedParameterCount: plan.selectedParameterCount,
    assessment: plan.assessment,
    rejectedProfiles: plan.rejected,
    reason: plan.reason,
    trainingStarted: false,
    registryChanged: false,
    corpusRead: false,
  };
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (!plan.selected) process.exitCode = 2;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA host preflight failure.";
  process.stderr.write(`BERSA private-host preflight blocked: ${message}\n`);
  process.exitCode = 2;
});
