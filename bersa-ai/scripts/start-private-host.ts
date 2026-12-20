/**
 * Starts the private BERSA native inference service on a restricted listener.
 *
 * A reverse proxy/tunnel must provide TLS and private network access.
 * The active model loader fails closed if no validated active model exists.
 */
import { resolveBersaPrivateHostModelProfile } from "../src/private-host-model-profile";
import { createBersaLMPrivateHostService } from "../src/bersa-lm-private-host.server";

declare const Bun: {
  serve(options: {
    hostname: string;
    port: number;
    fetch: (request: Request) => Response | Promise<Response>;
  }): { port: number };
};

function readHost(): "127.0.0.1" | "0.0.0.0" {
  const host = process.env["BERSA_NATIVE_COMPUTE_HOST"]?.trim() || "127.0.0.1";
  if (host !== "127.0.0.1" && host !== "0.0.0.0") {
    throw new Error("BERSA_NATIVE_COMPUTE_HOST must be 127.0.0.1 or 0.0.0.0.");
  }
  return host;
}

function readPort(): number {
  const raw = process.env["BERSA_NATIVE_COMPUTE_PORT"]?.trim() || "8788";
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error("BERSA_NATIVE_COMPUTE_PORT must be an integer between 1 and 65535.");
  }
  return port;
}

async function main(): Promise<void> {
  const profile = resolveBersaPrivateHostModelProfile(process.env["BERSA_AI_MODEL"]);
  const modelId = profile.config.name;
  const maximumWeightBytes = profile.maximumTensorArtifactBytes;

  const service = createBersaLMPrivateHostService({
    modelId,
    model: {
      modelName: profile.config.name,
      config: profile.config,
      artifacts: {
        maximumArtifactBytes: 512 * 1024 * 1024,
        maximumTensorArtifactBytes: profile.maximumTensorArtifactBytes,
        maximumFloat32WeightBytes: maximumWeightBytes,
      },
      runtime: { maximumWeightBytes, maximumNewTokens: 512 },
    },
  });

  const host = readHost();
  const server = Bun.serve({
    hostname: host,
    port: readPort(),
    fetch: service.fetch,
  });
  process.stdout.write(
    `BERSA private inference listener ready on http://${host}:${server.port}; expose it only through a private authenticated HTTPS proxy or tunnel.\n`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown private-host startup failure.";
  process.stderr.write(`BERSA private host not started: ${message}\n`);
  process.exitCode = 1;
});
