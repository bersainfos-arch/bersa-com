/** Server-only BERSA corpus preparation backed by the trusted rights ledger. */
import { getServerBersaSourceRightsReviewRegistry } from "./source-rights-review-registry.server";
import { prepareBersaReviewedCorpus, type BersaReviewedCorpusInput } from "./reviewed-corpus-preparation";

export function prepareBersaReviewedCorpusOnServer(
  inputs: readonly BersaReviewedCorpusInput[],
  maximumCharactersPerRecord = 100_000,
) {
  return prepareBersaReviewedCorpus(
    inputs,
    getServerBersaSourceRightsReviewRegistry(),
    maximumCharactersPerRecord,
  );
}
