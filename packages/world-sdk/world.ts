import type { Bounds, Area } from "./area.ts";
import { frame } from "./area.ts";
import type { Street, Point } from "./places.ts";

export const directions = ["north", "east", "south", "west"] as const;
export function adjacent(
  b: Bounds,
  direction: (typeof directions)[number],
): Bounds {
  const dy = b.north - b.south,
    dx = b.east - b.west;
  switch (direction) {
    case "north":
      return { ...b, south: b.north, north: b.north + dy };
    case "south":
      return { ...b, north: b.south, south: b.south - dy };
    case "east":
      return { ...b, west: b.east, east: b.east + dx };
    case "west":
      return { ...b, east: b.west, west: b.west - dx };
  }
}
export function overlaps(a: Bounds, b: Bounds) {
  return (
    Math.min(a.north, b.north) - Math.max(a.south, b.south) > 1e-10 &&
    Math.min(a.east, b.east) - Math.max(a.west, b.west) > 1e-10
  );
}
export function origin({ layout }: Street) {
  if (layout.type === "area") return frame(layout.bounds);
  return {
    lat: (layout.start.lat + layout.end.lat) / 2,
    lng: (layout.start.lng + layout.end.lng) / 2,
  };
}
const scale = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);
// Use the same longitude scale for every tile in a neighbourhood.
export function placement(base: Point, item: Street) {
  const p = origin(item);
  return {
    x: (((p.lng - base.lng + 540) % 360) - 180) * scale(base.lat),
    z: (base.lat - p.lat) * 110600,
    stretch: scale(base.lat) / scale(p.lat),
  };
}
export function neighbours(
  active: Street,
  all: Iterable<Street>,
  focus = { x: 0, z: 0 },
) {
  const byId = new Map<string, Street>();
  for (const s of all) {
    if (
      s.place.id.endsWith("/market-street-demo") ||
      (s.place.verification.level === "draft" &&
        active.place.verification.level !== "draft")
    )
      continue;
    byId.set(s.place.id, s);
  }
  byId.set(active.place.id, active);
  if (active.place.id.endsWith("/market-street-demo")) return [active];
  const base = origin(active);
  return [...byId.values()].filter((s) => {
    const { x, z } = placement(base, s);
    return s === active || Math.hypot(x - focus.x, z - focus.z) <= 4500;
  });
}
export function replaceBaseline(previous: Area, next: Area): Area {
  if (
    Object.keys(previous.bounds).some(
      (key) =>
        previous.bounds[key as keyof Bounds] !==
        next.bounds[key as keyof Bounds],
    )
  )
    throw Error("Refresh must preserve the original bounds.");
  return {
    ...next,
    terrain: next.terrain ?? previous.terrain,
    proposal: previous.proposal,
  };
}

export function addition(
  area: Area,
  kind: string,
  x: number,
  z: number,
): NonNullable<Area["proposal"]>[number] {
  const { width, depth } = frame(area.bounds);
  const half = kind === "green" ? 7 : kind === "building" ? 5 : 0;
  if (Math.abs(x) + half > width / 2 || Math.abs(z) + half > depth / 2)
    throw Error("Place the entire addition inside the selected area.");
  if (kind === "light" || kind === "tree")
    return { type: "spot", kind, at: [x, z] };
  if (kind === "building" || kind === "green")
    return {
      type: "surface",
      kind,
      height: kind === "building" ? 6.4 : 0,
      rings: [
        [
          [x - half, z - half],
          [x + half, z - half],
          [x + half, z + half],
          [x - half, z + half],
          [x - half, z - half],
        ],
      ],
    };
  throw Error("Select a supported addition.");
}
