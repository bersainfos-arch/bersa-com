/** Server-only BERSA corpus preparation with source-provenance validation. */
import { prepareBersaCorpusImport, type BersaCorpusImportInput } from "./reviewed-corpus-preparation";

export function prepareBersaCorpusImportOnServer(
  inputs: readonly BersaCorpusImportInput[],
  maximumCharactersPerRecord = 100_000,
) {
  return prepareBersaCorpusImport(inputs, maximumCharactersPerRecord);
}
