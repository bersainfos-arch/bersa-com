import { discoverAllBersaDossierSources } from "../model/dossier-source-discovery";
import { syncBersaDiscoveredSourcesWithServer } from "../model/source-candidate-discovery.server";

async function main(): Promise<void> {
  if (!process.env["SUPABASE_URL"] || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
    throw new Error("Supabase server credentials are required to persist discovery metadata.");
  }
  const maximum = Number(process.env["BERSA_WEB_DISCOVERY_MAX_PER_DOSSIER"] ?? "48");
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 100) {
    throw new Error("BERSA_WEB_DISCOVERY_MAX_PER_DOSSIER must be between 1 and 100.");
  }
  const discoveries = await discoverAllBersaDossierSources({ maximumCandidatesPerDossier: maximum });
  const reports = [];
  for (const discovery of discoveries) {
    const report = await syncBersaDiscoveredSourcesWithServer(discovery.dossierId, discovery.candidates);
    reports.push({ ...report, warnings: discovery.warnings });
  }
  process.stdout.write(JSON.stringify({
    provider: "BERSA public-web discovery",
    dossiers: reports,
    processed: reports.reduce((sum, report) => sum + report.processed, 0),
    rightsReview: "optional metadata only; not an admission or training prerequisite",
    fullTextDownloaded: false,
    admittedToTraining: 0,
    durableStore: "Supabase PostgreSQL",
  }) + "\n");
}
main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA discovery failure.";
  process.stderr.write(`BERSA multi-dossier discovery failed: ${message}\n`);
  process.exitCode = 1;
});
