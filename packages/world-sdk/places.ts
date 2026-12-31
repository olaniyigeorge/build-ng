import { layoutEast, layoutNorth, distanceMetres } from "./coordinates.ts";
import { validateTerrain, type Terrain } from "./terrain.ts";
import { checkArea, type Area } from "./area.ts";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import schema from "../../schemas/place.schema.json" with { type: "json" };

const ajv = new Ajv();
addFormats(ajv);
const validate = ajv.compile(schema);
export type Point = { lat: number; lng: number };
export const zones = schema.properties.zone.enum;
export const kinds = ["shop", "house", "tree", "light", "kiosk"] as const;
export type Feature = {
  kind: (typeof kinds)[number];
  along: number;
  offset: number;
};
export type Layout = Area | Road;
export type Road = {
  type?: "street";
  terrain?: Terrain;
  start: Point;
  end: Point;
  width: number;
  features: Feature[];
  sideRoad?: { along: number; offset: number; width: number };
};
export type Place = {
  id: string;
  name: string;
  zone: string;
  state: string;
  city: string;
  anchor: Point & { altMeters: number };
  bounds: { north: number; south: number; east: number; west: number };
  verification: { level: string; notes?: string };
  osm?: { attribution: string };
};
export type Street = { place: Place; layout: Layout };

export function dimensions({ start, end }: Road) {
  const north = (end.lat - start.lat) * layoutNorth;
  const east = (end.lng - start.lng) * layoutEast((end.lat + start.lat) / 2);
  return { length: Math.hypot(north, east), bearing: Math.atan2(east, north) };
}

const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function placeId(
  zone: string,
  state: string,
  city: string,
  name: string,
) {
  return [zone, state, city, name].map(slug).join("/");
}
export function draft(
  name: string,
  zone: string,
  state: string,
  city: string,
  layout: Road,
  notes: string,
): Street {
  const { start: a, end: b } = layout;
  const pad = 0.0006;
  const place = {
    id: placeId(zone, state, city, name),
    name,
    zone,
    state,
    city,
    anchor: {
      lat: (a.lat + b.lat) / 2,
      lng: (a.lng + b.lng) / 2,
      altMeters: 0,
    },
    bounds: {
      north: Math.max(a.lat, b.lat) + pad,
      south: Math.min(a.lat, b.lat) - pad,
      west: Math.min(a.lng, b.lng) - pad,
      east: Math.max(a.lng, b.lng) + pad,
    },
    verification: { level: "draft", notes },
  };
  check({ place, layout });
  return { place, layout };
}

export function check({ place, layout }: Street) {
  if (layout.terrain) validateTerrain(layout.terrain);
  if (!validate(place)) throw Error(ajv.errorsText(validate.errors));
  const { south, north, east, west } = place.bounds;
  if (
    place.zone !== "global" &&
    (south < 4.1 || north > 13.9 || west < 2.6 || east > 14.7)
  )
    throw Error("Choose the global zone outside Nigeria.");
  if (place.id.split("/")[0] !== place.zone)
    throw Error("Zone must match the place ID.");
  if (layout.type === "area") return checkArea(layout, place);
  for (const p of [place.anchor, layout.start, layout.end]) {
    if (
      !Number.isFinite(p.lat) ||
      !Number.isFinite(p.lng) ||
      p.lat < south ||
      p.lat > north ||
      p.lng < west ||
      p.lng > east
    )
      throw Error("Check the coordinates and place bounds.");
  }
  const midpoint = {
    lat: (layout.start.lat + layout.end.lat) / 2,
    lng: (layout.start.lng + layout.end.lng) / 2,
  };
  const error = distanceMetres(place.anchor, midpoint);
  if (error > 0.1)
    throw Error(
      "Street anchor is " + error.toFixed(2) + " m from the endpoint midpoint.",
    );
  const { length } = dimensions(layout);
  if (length < 30 || length > 1500)
    throw Error("Choose endpoints 30 to 1,500 metres apart.");
  if (!Number.isFinite(layout.width) || layout.width < 4 || layout.width > 30)
    throw Error("Road width must be 4–30 m.");
  const side = layout.sideRoad;
  if (
    side &&
    (!Number.isFinite(side.along) ||
      !Number.isFinite(side.offset) ||
      !Number.isFinite(side.width) ||
      side.width < 4 ||
      side.width > 30 ||
      side.along < side.width / 2 ||
      side.along > length - side.width / 2 ||
      Math.abs(side.offset) < layout.width / 2 + 2.4 ||
      Math.abs(side.offset) > 60)
  )
    throw Error("Check side road dimensions.");
  if (
    !Array.isArray(layout.features) ||
    layout.features.some(
      (f) =>
        !kinds.includes(f.kind) ||
        !Number.isFinite(f.along) ||
        !Number.isFinite(f.offset) ||
        f.along < 0 ||
        f.along > length ||
        Math.abs(f.offset) > 60,
    )
  )
    throw Error("Check feature types and positions.");
}
