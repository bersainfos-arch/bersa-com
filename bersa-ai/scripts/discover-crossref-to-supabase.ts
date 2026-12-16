import { discoverCrossrefMetadata } from "./crossref-metadata-discovery";
import { syncBersaCrossrefCandidatesWithServer } from "../model/source-candidate-registry.server";

async function main(): Promise<void> {
  const query = process.env["BERSA_CROSSREF_QUERY"] ?? "";
  const dossierId = process.env["BERSA_CROSSREF_DOSSIER"] ?? "science";
  const rows = Number(process.env["BERSA_CROSSREF_ROWS"] ?? "20");
  const mailto = process.env["BERSA_CROSSREF_MAILTO"]?.trim();
  if (!process.env["SUPABASE_URL"] || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
    throw new Error("Supabase server credentials are required to persist discovery metadata.");
  }
  const candidates = await discoverCrossrefMetadata({
    query, dossierId, rows, ...(mailto ? { mailto } : {}),
  });
  const report = await syncBersaCrossrefCandidatesWithServer(dossierId, candidates);
  process.stdout.write(JSON.stringify({
    provider: "Crossref",
    ...report,
    rightsPending: report.processed,
    fullTextDownloaded: false,
    admittedToTraining: 0,
    durableStore: "Supabase PostgreSQL",
  }) + "\n");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA Crossref sync failure.";
  process.stderr.write(`BERSA Crossref-to-Supabase discovery failed: ${message}\n`);
  process.exitCode = 1;
});
