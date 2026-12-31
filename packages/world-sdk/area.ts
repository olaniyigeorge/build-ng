import { layoutEast, layoutNorth } from "./coordinates.ts";
import type { Terrain } from "./terrain.ts";
import type { Place } from "./places.ts";
import { worldPoint } from "./location.ts";
export type Bounds = Place["bounds"];
export type XY = [number, number];
export const surfaces = [
  "building",
  "water",
  "green",
  "land",
  "paving",
] as const;
export const paths = [
  "road",
  "footpath",
  "rail",
  "stream",
  "wall",
  "power",
] as const;
export const spots = ["tree", "light", "poi"] as const;
export type MapObject =
  | {
      type: "surface";
      kind: (typeof surfaces)[number];
      rings: XY[][];
      height: number;
    }
  | { type: "path"; kind: (typeof paths)[number]; points: XY[]; width: number }
  | { type: "spot"; kind: (typeof spots)[number]; at: XY };
export type Area = {
  type: "area";
  bounds: Bounds;
  objects: MapObject[];
  proposal?: MapObject[];
  importedAt?: string;
  terrain?: Terrain;
};

export function frame(b: Bounds) {
  const { north, south, east, west } = b;
  worldPoint(north, east);
  worldPoint(south, west);
  const lat = (north + south) / 2,
    lng = (east + west) / 2;
  const scale = layoutEast(lat);
  const width = (east - west) * scale,
    depth = (north - south) * layoutNorth;
  if (width < 1 || depth < 1) throw Error("Invalid map bounds.");
  if (Math.max(width, depth) > 1500)
    throw Error("Zoom in so both sides are under 1.5 km.");
  return {
    lat,
    lng,
    width,
    depth,
    project: ([x, y]: number[]): XY => [
      (x - lng) * scale,
      (lat - y) * layoutNorth,
    ],
  };
}

export function checkArea(area: Area, place: Place) {
  const { width, depth, lat, lng } = frame(area.bounds);
  if (
    lat !== place.anchor.lat ||
    lng !== place.anchor.lng ||
    Object.keys(area.bounds).some(
      (k) => area.bounds[k as keyof Bounds] !== place.bounds[k as keyof Bounds],
    )
  )
    throw Error("Area and manifest must use the same map frame.");
  const inside = ([x, z]: XY) =>
    Number.isFinite(x) &&
    Number.isFinite(z) &&
    Math.abs(x) <= width / 2 + 0.001 &&
    Math.abs(z) <= depth / 2 + 0.001;
  if (
    !Array.isArray(area.objects) ||
    !area.objects.length ||
    (area.proposal !== undefined && !Array.isArray(area.proposal)) ||
    [...area.objects, ...(area.proposal ?? [])].some((o) => {
      switch (o.type) {
        case "spot":
          return !spots.includes(o.kind) || !inside(o.at);
        case "surface":
          return (
            !surfaces.includes(o.kind) ||
            !Number.isFinite(o.height) ||
            o.height < 0 ||
            o.height > 500 ||
            !o.rings.length ||
            o.rings.some((r) => r.length < 4 || !r.every(inside))
          );
        case "path":
          return (
            !paths.includes(o.kind) ||
            !Number.isFinite(o.width) ||
            o.width <= 0 ||
            o.width > 100 ||
            o.points.length < 2 ||
            !o.points.every(inside)
          );
        default:
          return true;
      }
    })
  )
    throw Error("Invalid or empty map geometry.");
}
