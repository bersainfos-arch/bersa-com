import { describe, expect, it } from "vitest";
import { toPlainAssistantText, cleanAssistantText } from "./assistant-text";

describe("toPlainAssistantText", () => {
  it("preserves headings, ordered and unordered list structure", () => {
    const result = toPlainAssistantText("# Résultat\n\n- Premier point\n- Deuxième point\n\n1. Étape une\n2. Étape deux");
    expect(result).toBe("Résultat\n\n- Premier point\n- Deuxième point\n\n1. Étape une\n2. Étape deux");
  });

  it("removes emphasis markers without deleting the words", () => {
    expect(toPlainAssistantText("**Conclusion importante** et *explication*.")).toBe("Conclusion importante et explication.");
  });

  it("keeps destinations of Markdown links when copying", () => {
    expect(toPlainAssistantText("[Source officielle](https://example.org/loi)")).toBe("Source officielle (https://example.org/loi)");
  });

  it("keeps fenced code content readable", () => {
    expect(toPlainAssistantText("```ts\nconst answer = 42;\n```")).toBe("const answer = 42;");
  });
});

describe("cleanAssistantText", () => {
  it("preserves numbered documentary citations in chat responses", () => {
    expect(cleanAssistantText("La règle est confirmée [1] et précisée [2, 3]."))
      .toBe("La règle est confirmée [1] et précisée [2, 3].");
  });

  it("removes Markdown decoration without removing citation markers", () => {
    expect(cleanAssistantText("**Conclusion** : voir [1]."))
      .toBe("Conclusion : voir [1].");
  });

  it("keeps ordinary numbered paragraphs readable", () => {
    expect(cleanAssistantText("1. Première étape\n2. Deuxième étape"))
      .toBe("Première étape\nDeuxième étape");
  });
});
