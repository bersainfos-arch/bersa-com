/** Server-only Supabase composition for public-web metadata discovery. */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  syncBersaDiscoveredSourcesToSupabase,
  type BersaDiscoverySyncReport,
} from "./source-candidate-registry-discovery-sync";
import type { BersaSourceCandidate } from "./dossier-source-discovery";

export function syncBersaDiscoveredSourcesWithServer(
  dossierId: string,
  candidates: readonly BersaSourceCandidate[],
): Promise<BersaDiscoverySyncReport> {
  return syncBersaDiscoveredSourcesToSupabase(supabaseAdmin as never, dossierId, candidates);
}
