import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { verifyBersaSupabaseReadiness } from "../model/supabase-readiness";
import { DEFAULT_BERSA_AI_STORAGE_BUCKET } from "../model/supabase-artifact-store.server";

async function main(): Promise<void> {
  const bucketName = process.env["BERSA_AI_STORAGE_BUCKET"]?.trim() || DEFAULT_BERSA_AI_STORAGE_BUCKET;
  const report = await verifyBersaSupabaseReadiness(
    supabaseAdmin as never,
    bucketName,
  );
  process.stdout.write(JSON.stringify(report) + "\n");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown Supabase readiness error.";
  process.stderr.write(`BERSA Supabase preflight failed: ${message}\n`);
  process.exitCode = 1;
});
