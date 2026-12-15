/**
 * Trusted server-only entry point for the PostgreSQL BERSA model registry.
 * Import this module only from server routes or other *.server.ts modules.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  createBersaSupabaseModelRegistry,
  type BersaModelRegistryRpcClient,
} from "./supabase-model-registry";

export function getServerBersaModelRegistry() {
  return createBersaSupabaseModelRegistry(
    supabaseAdmin as unknown as BersaModelRegistryRpcClient,
  );
}
