/** Server-only Supabase composition for Crossref metadata discovery. */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  syncBersaCrossrefCandidatesToSupabase,
  type BersaSourceCandidateSyncReport,
} from "./source-candidate-registry-sync";
import type { BersaDiscoveredSource } from "../scripts/crossref-metadata-discovery";

export function syncBersaCrossrefCandidatesWithServer(
  dossierId: string,
  candidates: readonly BersaDiscoveredSource[],
): Promise<BersaSourceCandidateSyncReport> {
  return syncBersaCrossrefCandidatesToSupabase(
    supabaseAdmin as never,
    dossierId,
    candidates,
  );
}
