// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";

/**
 * Licence, evidence and human-decision review has been retired from BERSA-LM.
 * Training admission is based on technical document validation only.
 * Keep a 410 response for old clients so no stale UI can re-enable the former gate.
 */
function retiredReviewEndpoint(): Response {
  return Response.json(
    { error: "Cette fonction d’analyse des licences, preuves et décisions a été retirée de BERSA-LM." },
    { status: 410, headers: { "cache-control": "no-store" } },
  );
}

export const Route = createFileRoute("/api/bersa-corpus-review")({
  server: {
    handlers: {
      GET: async () => Response.json({ error: "Authentification requise." }, { status: 401, headers: { "cache-control": "no-store" } }),
      POST: async () => retiredReviewEndpoint(),
      PUT: async () => retiredReviewEndpoint(),
      DELETE: async () => retiredReviewEndpoint(),
    },
  },
});
