import type { Layout, Street } from "./places.ts";
import { dimensions } from "./places.ts";
import { frame } from "./area.ts";

// Heights in metres above the source datum. Rows run north to south in an
// area, or from the end pin back to the start pin on a single road.
export type Terrain = {
  source: "Mapzen Terrarium";
  zoom: number;
  columns: number;
  rows: number;
  heights: number[];
};
export type Height = (x: number, z: number) => number;
export function validateTerrain(t: Terrain) {
  if (
    !Number.isInteger(t.rows) ||
    !Number.isInteger(t.columns) ||
    t.columns < 2 ||
    t.rows < 2 ||
    t.columns > 256 ||
    t.rows > 256 ||
    t.source !== "Mapzen Terrarium" ||
    !Number.isInteger(t.zoom) ||
    t.zoom < 1 ||
    t.zoom > 13 ||
    !Array.isArray(t.heights) ||
    t.heights.length !== t.columns * t.rows ||
    t.heights.some((h) => !Number.isFinite(h) || h < -12000 || h > 10000)
  )
    throw Error("Invalid terrain grid.");
}

export function footprint(layout: Layout) {
  if (layout.type === "area") return { ...frame(layout.bounds), bearing: 0 };
  const { length, bearing } = dimensions(layout);
  return {
    width: 90,
    depth: length,
    bearing,
    lat: (layout.start.lat + layout.end.lat) / 2,
    lng: (layout.start.lng + layout.end.lng) / 2,
  };
}
export function sample(layout: Layout): Height {
  const t = layout.terrain;
  if (!t) return () => 0;
  const { width, depth } = footprint(layout);
  const { columns, rows, heights } = t;
  // Same diagonal as Three's PlaneGeometry. This also determines the grade
  // under objects and vehicles between grid vertices.
  return (x, z) => {
    const u = Math.min(
      columns - 1,
      Math.max(0, (x / width + 0.5) * (columns - 1)),
    );
    const v = Math.min(rows - 1, Math.max(0, (z / depth + 0.5) * (rows - 1)));
    const i = Math.min(columns - 2, Math.floor(u)),
      j = Math.min(rows - 2, Math.floor(v));
    const a = j * columns + i,
      b = a + columns,
      dx = u - i,
      dz = v - j;
    return dx + dz <= 1
      ? heights[a] * (1 - dx - dz) + heights[a + 1] * dx + heights[b] * dz
      : heights[b + 1] * (dx + dz - 1) +
          heights[a + 1] * (1 - dz) +
          heights[b] * (1 - dx);
  };
}
export function relief(
  layout: Layout,
  datum = sample(layout)(0, 0),
  scale = 1,
): Height {
  const elevation = sample(layout);
  return layout.terrain ? (x, z) => (elevation(x, z) - datum) * scale : () => 0;
}
export function terrainStats(layout: Layout) {
  const grid = layout.terrain;
  if (!grid) return;
  const { width, depth } = footprint(layout);
  const at = sample(layout);
  const run = depth;
  const grade = (100 * (at(0, -depth / 2) - at(0, depth / 2))) / run;
  return {
    min: Math.min(...grid.heights),
    max: Math.max(...grid.heights),
    grade,
    width,
    depth,
  };
}
export function attachTerrain(street: Street, terrain: Terrain) {
  validateTerrain(terrain);
  street.layout.terrain = terrain;
  street.place.anchor.altMeters = Number(
    sample(street.layout)(0, 0).toFixed(2),
  );
}
