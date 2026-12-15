/**
 * Server-only composition for the transactional BERSA bibliographic registry.
 * This is an explicit service entry point, not a public HTTP endpoint or cron.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  createBersaPostgresSourceCandidateRegistry,
  type BersaSourceCandidateRpcClient,
} from "./postgres-source-candidate-registry";

export function getServerBersaPostgresSourceCandidateRegistry(options: {
  readonly maximumCandidatesPerDossier?: number;
  readonly now?: () => Date;
} = {}) {
  return createBersaPostgresSourceCandidateRegistry(
    supabaseAdmin as unknown as BersaSourceCandidateRpcClient,
    options,
  );
}
