import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { QuestMapBossCorona } from "./quest-map-boss-treatment";

function polygon(x: number, y: number) {
  const svg = renderToStaticMarkup(<svg><QuestMapBossCorona x={x} y={y} radius={27} selected={false}/></svg>);
  return svg.match(/<polygon[^>]* points="([^"]+)"/)![1].split(" ");
}

describe("Quest map boss corona", () => {
  it("keeps all 24 Crucible vertices identical across small engine differences", () => {
    const x = 143.88225099390866, y = 347.5290039756343;
    const points = polygon(x, y);
    const { sin, cos } = Math;
    const angle22 = 22 * Math.PI / 12 - Math.PI / 2;
    // Chromium produced 319.8161910545323 at vertex 22, Node produced 319.8161910545322.
    const shiftedSin = vi.spyOn(Math, "sin").mockImplementation(angle =>
      angle === angle22 ? (319.8161910545323 - y) / 32 : sin(angle) + Number.EPSILON);
    const shiftedCos = vi.spyOn(Math, "cos").mockImplementation(angle => cos(angle) - Number.EPSILON);
    try {
      expect(polygon(x, y)).toEqual(points);
    } finally {
      shiftedSin.mockRestore();
      shiftedCos.mockRestore();
    }
    expect(points).toHaveLength(24);
    expect(points[22]).toBe("127.8823,319.8162");
    points.forEach((point, index) => {
      const [px, py] = point.split(",").map(Number);
      const angle = index * Math.PI / 12 - Math.PI / 2;
      const length = index % 3 === 0 ? 39 : 32;
      expect(px).toBeCloseTo(x + cos(angle) * length, 4);
      expect(py).toBeCloseTo(y + sin(angle) * length, 4);
    });
  });

  it("serializes rounded negative zero consistently at both axes", () => {
    const points = polygon(-1e-8, -1e-8);
    expect(points[0]).toBe("0,-39");
    expect(points[6]).toBe("39,0");
  });
});
