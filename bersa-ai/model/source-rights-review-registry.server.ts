/** Server-only composition for the controlled BERSA rights-review ledger. */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  createBersaSourceRightsReviewRegistry,
  type BersaRightsReviewRpcClient,
} from "./source-rights-review-registry";

export function getServerBersaSourceRightsReviewRegistry() {
  return createBersaSourceRightsReviewRegistry(
    supabaseAdmin as unknown as BersaRightsReviewRpcClient,
  );
}
