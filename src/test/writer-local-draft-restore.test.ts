import { describe, expect, it } from "vitest";
import { shouldRestoreWriterDraftOnInitialLoad } from "@/lib/writer-local-store";

describe("restauration du brouillon Writer au démarrage", () => {
  it("ne restaure pas le brouillon précédent lorsqu'un document est transmis à l'ouverture", () => {
    expect(shouldRestoreWriterDraftOnInitialLoad(true, true)).toBe(false);
    expect(shouldRestoreWriterDraftOnInitialLoad(true, false)).toBe(false);
  });

  it("restaure un brouillon local lorsque aucun document entrant n'est demandé et que l'éditeur est vide", () => {
    expect(shouldRestoreWriterDraftOnInitialLoad(false, true)).toBe(true);
  });

  it("ne remplace jamais un contenu déjà chargé par un brouillon local", () => {
    expect(shouldRestoreWriterDraftOnInitialLoad(false, false)).toBe(false);
  });
});
