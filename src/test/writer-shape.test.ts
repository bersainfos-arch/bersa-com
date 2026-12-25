import { describe, expect, it } from "vitest";
import { WRITER_SHAPE_NAMES, writerShapeSvg } from "@/lib/writer-shape";

describe("galerie vectorielle Writer", () => {
  it("propose au moins cent formes distinctes inspirées des formes Office", () => {
    expect(WRITER_SHAPE_NAMES.length).toBeGreaterThanOrEqual(100);
    expect(new Set(WRITER_SHAPE_NAMES).size).toBe(WRITER_SHAPE_NAMES.length);
    const paths = WRITER_SHAPE_NAMES.map(name => writerShapeSvg({ shape: name }).path);
    expect(new Set(paths).size).toBe(WRITER_SHAPE_NAMES.length);
  });

  it("produit un tracé vectoriel exploitable pour chaque forme", () => {
    for (const name of WRITER_SHAPE_NAMES) {
      const shape = writerShapeSvg({ shape: name, width: 320, height: 180, fill: "#fff2cc" });
      expect(shape.name).toBe(name);
      expect(shape.path).toMatch(/^[mM]/);
      expect(shape.markup).toContain('stroke="#1e3a8a"');
      expect(shape.width).toBe(320);
      expect(shape.height).toBe(180);
    }
  });

  it("protège les noms inconnus et les dimensions hors limites", () => {
    const shape = writerShapeSvg({ shape: "forme inconnue", width: 5000, height: 1 });
    expect(shape.name).toBe("Rectangle");
    expect(shape.width).toBe(1200);
    expect(shape.height).toBe(24);
  });
  it("conserve rotation et alignement dans le tracé vectoriel", () => {
    const shape = writerShapeSvg({ shape: "Flèche", rotation: 45, align: "right" });
    expect(shape.markup).toContain('rotate(45 80 50)');
    expect(shape.rotation).toBe(45);
    expect(shape.align).toBe("right");
  });

});
