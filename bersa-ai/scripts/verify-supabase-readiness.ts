import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { verifyBersaSupabaseReadiness } from "../model/supabase-readiness";

async function main(): Promise<void> {
  const bucketName = process.env["BERSA_AI_STORAGE_BUCKET"]?.trim();
  if (!bucketName) throw new Error("BERSA_AI_STORAGE_BUCKET is required.");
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
