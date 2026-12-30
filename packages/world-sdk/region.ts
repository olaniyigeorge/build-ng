import type { Group } from "three";
import type { Point, Street } from "./places.ts";
import type { Height } from "./terrain.ts";
import { placement, overlaps } from "./world.ts";

export type Region = {
  model: Group;
  origin: Point;
  elevation: number;
  width: number;
  depth: number;
  height: Height;
  contains: (x: number, z: number) => boolean;
  cutouts: (places: Street[]) => void;
};

export function inRegion(region: Region, street: Street) {
  const { x, z } = placement(region.origin, street);
  return region.contains(x, z);
}

// A region has its own shared origin, even when only a street has focus.
// Keep the fictional demo out of the real map and prefer the selected revision.
export function regionalPlaces(
  region: Region,
  all: Iterable<Street>,
  active?: Street,
) {
  const byId = new Map<string, Street>();
  for (const item of all) {
    if (
      item.place.id.endsWith("/market-street-demo") ||
      !inRegion(region, item)
    )
      continue;
    if (
      active?.place.id.endsWith("/market-street-demo") &&
      overlaps(active.place.bounds, item.place.bounds)
    )
      continue;
    if (!byId.has(item.place.id)) byId.set(item.place.id, item);
  }
  if (active) byId.set(active.place.id, active);
  return Array.from(byId.values());
}

export function geographicPoint(base: Point, x: number, z: number): Point {
  return {
    lat: base.lat - z / 110600,
    lng: base.lng + x / (111320 * Math.cos((base.lat * Math.PI) / 180)),
  };
}
