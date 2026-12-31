import { describe, expect, it } from "vitest";
import { resolveWriterPageSurfaceBorder } from "@/lib/writer-paper-surface";

describe("bordure des surfaces papier", () => {
  it("privilégie les paramètres de bordure propres à la section", () => {
    expect(resolveWriterPageSurfaceBorder(
      { pageBorder: true, pageBorderColor: "#2563eb" },
      { pageBorder: false, pageBorderColor: "#cbd5e1" },
    )).toEqual({
      enabled: true,
      color: "#2563eb",
      cssValue: "1px solid #2563eb",
    });
  });

  it("conserve le réglage global lorsque la section ne définit pas de bordure", () => {
    expect(resolveWriterPageSurfaceBorder(
      {},
      { pageBorder: true, pageBorderColor: "#0f766e" },
    )).toMatchObject({ enabled: true, color: "#0f766e", cssValue: "1px solid #0f766e" });
  });

  it("neutralise les couleurs invalides sans injecter de CSS arbitraire", () => {
    expect(resolveWriterPageSurfaceBorder(
      { pageBorder: true, pageBorderColor: "url(javascript:alert(1))" },
      { pageBorder: true, pageBorderColor: "#cbd5e1" },
    )).toMatchObject({ enabled: true, color: "#cbd5e1", cssValue: "1px solid #cbd5e1" });
  });

  it("retire réellement le contour lorsqu'une section le désactive", () => {
    expect(resolveWriterPageSurfaceBorder(
      { pageBorder: false, pageBorderColor: "#2563eb" },
      { pageBorder: true, pageBorderColor: "#cbd5e1" },
    )).toMatchObject({ enabled: false, cssValue: "0px solid transparent" });
  });
});
