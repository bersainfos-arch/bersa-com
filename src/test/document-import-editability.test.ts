import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

describe("édition après importation d'un document", () => {
  it("ne redirige pas le document importé vers le lecteur en lecture seule après sa sauvegarde cloud", () => {
    const source = readFileSync(fileURLToPath(new URL("../components/HomeEditor.tsx", import.meta.url)), "utf8");
    const importFlowStart = source.indexOf("const result = await importDocumentFile(file)");
    const importFlowEnd = source.indexOf("} else if (id) {", importFlowStart);
    expect(importFlowStart).toBeGreaterThanOrEqual(0);
    expect(importFlowEnd).toBeGreaterThan(importFlowStart);
    const importFlow = source.slice(importFlowStart, importFlowEnd);

    expect(importFlow).toContain("Document importé et enregistré : vous pouvez le modifier dans BERSA Writer.");
    expect(importFlow).not.toContain('nav({ to: "/lecteur/$id"');
  });
});
