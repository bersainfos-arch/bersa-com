import { describe, expect, it } from "vitest";
import { resolveWriterPageSurfaceBorder } from "@/lib/writer-paper-surface";

describe("bordure des surfaces papier", () => {
  it("privilégie les paramètres de bordure propres à la section", () => {
    expect(resolveWriterPageSurfaceBorder(
      { pageBorder: true, pageBorderColor: "#2563eb" },
      { pageBorder: false, pageBorderColor: "#cbd5e1" },
    )).toMatchObject({ enabled: true, color: "#2563eb", cssValue: "1px solid #2563eb" });
  });

  it("conserve le réglage global lorsque la section ne définit pas de bordure", () => {
    expect(resolveWriterPageSurfaceBorder({}, { pageBorder: true, pageBorderColor: "#0f766e" }))
      .toMatchObject({ enabled: true, color: "#0f766e" });
  });

  it("neutralise les couleurs invalides sans injecter de CSS arbitraire", () => {
    expect(resolveWriterPageSurfaceBorder(
      { pageBorder: true, pageBorderColor: "url(javascript:alert(1))" },
      { pageBorder: true, pageBorderColor: "#cbd5e1" },
    )).toMatchObject({ enabled: true, color: "#cbd5e1" });
  });

  it("retire réellement le contour lorsqu'une section le désactive", () => {
    expect(resolveWriterPageSurfaceBorder(
      { pageBorder: false, pageBorderColor: "#2563eb" },
      { pageBorder: true, pageBorderColor: "#cbd5e1" },
    )).toMatchObject({ enabled: false, cssValue: "0px solid transparent" });
  });

  it("conserve des styles, épaisseurs et couleurs différents pour les quatre côtés", () => {
    const result = resolveWriterPageSurfaceBorder({
      pageBorder: true,
      pageBorderEdges: {
        top: { val: "double", sz: 12, color: "#ff0000" },
        right: { val: "dashed", sz: 6, color: "#00aa00" },
        bottom: { val: "dotted", sz: 3, color: "#0000ff" },
        left: { val: "single", sz: 8, color: "#222222" },
      },
    }, {});
    expect(result.edges).toEqual({
      top: "2px double #ff0000",
      right: "1px dashed #00aa00",
      bottom: "0.5px dotted #0000ff",
      left: "1.3333333333333333px solid #222222",
    });
  });

  it("convertit les espacements OOXML en décalages physiques indépendants", () => {
    const result = resolveWriterPageSurfaceBorder({
      pageBorder: true,
      pageBorderEdges: {
        top: { val: "single", space: 24 },
        right: { val: "single", space: 6 },
        bottom: { val: "single", space: 12 },
        left: { val: "single", space: 0 },
      },
    }, {});
    expect(result.offsets).toEqual({
      top: 32,
      right: 8,
      bottom: 16,
      left: 0,
    });
  });

  it("ne dessine pas un côté absent d'une bordure Word partielle", () => {
    const result = resolveWriterPageSurfaceBorder({
      pageBorder: true,
      pageBorderEdges: { top: { val: "single", sz: 8, color: "#123456" }, right: { val: "none" } },
    }, {});
    expect(result.edges.top).toBe("1.3333333333333333px solid #123456");
    expect(result.edges.right).toBe("0px solid transparent");
    expect(result.edges.bottom).toBe("0px solid transparent");
    expect(result.edges.left).toBe("0px solid transparent");
  });

  it("refuse les styles inconnus et les valeurs de couleur CSS arbitraires", () => {
    const result = resolveWriterPageSurfaceBorder({
      pageBorder: true,
      pageBorderColor: "#123456",
      pageBorderEdges: { top: { val: "expression", sz: 999, color: "url(x)" } },
    }, {});
    expect(result.edges.top).toBe("12px solid #123456");
  });
});
