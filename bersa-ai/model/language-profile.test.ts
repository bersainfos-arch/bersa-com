import { describe, expect, it } from "vitest";
import {
  getBersaLanguageProfile,
  listBersaLanguageProfiles,
  normalizeBersaText,
  normalizeBersaTextForIndex,
  observeBersaScript,
} from "./language-profile";

describe("BERSA language profiles", () => {
  it("registers Congolese and international languages", () => {
    expect(getBersaLanguageProfile("ln")?.name).toBe("Lingála");
    expect(getBersaLanguageProfile("sw")?.name).toBe("Kiswahili");
    expect(getBersaLanguageProfile("kg")?.name).toBe("Kikongo");
    expect(getBersaLanguageProfile("lua")?.name).toBe("Tshiluba");
    expect(listBersaLanguageProfiles().length).toBeGreaterThanOrEqual(8);
  });

  it("preserves diacritics and composes Unicode consistently", () => {
    expect(normalizeBersaText("e\u0301cole\r\nLingála")).toBe("école\nLingála");
    expect(normalizeBersaTextForIndex("  Mboté   na yo  \n\n\n  BERSA "))
      .toBe("Mboté na yo\n\nBERSA");
  });

  it("observes script without pretending to identify the language", () => {
    expect(observeBersaScript("Bonjour, science!").suggestedScript).toBe("latin");
    expect(observeBersaScript("مرحبا").suggestedScript).toBe("arabic");
    expect(getBersaLanguageProfile("xx")).toBeUndefined();
  });
});
