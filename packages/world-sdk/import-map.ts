import convert from "osmtogeojson";
import clip from "polygon-clipping";
import {
  frame,
  type Area,
  type Bounds,
  type XY,
  type MapObject,
} from "./area.ts";
import { check, placeId, type Street } from "./places.ts";

type Tags = Record<string, string>;
type Geometry =
  | { type: "Point"; coordinates: number[] }
  | { type: "LineString"; coordinates: number[][] }
  | { type: "Polygon" | "MultiLineString"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] };
const metres = (tag: string, fallback: number, max: number) =>
  /^[0-9]+(\.[0-9]+)?\s*m?$/.test(tag)
    ? Math.min(max, parseFloat(tag) || fallback)
    : fallback;

// Parametric clipping keeps crossing roads even when both endpoints lie outside.
function segment(a: XY, b: XY, limits: XY): XY[] {
  let start = 0,
    end = 1;
  for (const axis of [0, 1]) {
    const delta = b[axis] - a[axis],
      bound = limits[axis];
    if (!delta) {
      if (Math.abs(a[axis]) > bound) return [];
      continue;
    }
    const t1 = (-bound - a[axis]) / delta,
      t2 = (bound - a[axis]) / delta;
    start = Math.max(start, Math.min(t1, t2));
    end = Math.min(end, Math.max(t1, t2));
  }
  if (start >= end) return [];
  return [start, end].map((t) => [
    a[0] + t * (b[0] - a[0]),
    a[1] + t * (b[1] - a[1]),
  ]);
}

export function convertArea(data: unknown, bounds: Bounds): Area {
  const { width, depth, project } = frame(bounds);
  const x = width / 2,
    z = depth / 2;
  const box: XY[][] = [
    [
      [-x, -z],
      [x, -z],
      [x, z],
      [-x, z],
      [-x, -z],
    ],
  ];
  const objects: MapObject[] = [];
  function line(coords: number[][], t: Tags) {
    const foot = [
      "footway",
      "path",
      "cycleway",
      "steps",
      "bridleway",
      "pedestrian",
    ].includes(t.highway);
    const kind = t.highway
      ? foot
        ? "footpath"
        : "road"
      : t.waterway
        ? "stream"
        : t.railway
          ? "rail"
          : t.barrier
            ? "wall"
            : t.power
              ? "power"
              : null;
    if (!kind) return;
    const width = metres(
      t.width,
      {
        road: metres(t.lanes, 2, 12) * 3,
        footpath: 1.6,
        rail: 2,
        stream: 3,
        wall: 0.3,
        power: 0.13,
      }[kind],
      100,
    );
    const points = coords.map(project);
    let chain: XY[] = [];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = segment(points[i - 1], points[i], [x, z]);
      if (!a) continue;
      const last = chain.at(-1);
      if (!last || Math.hypot(last[0] - a[0], last[1] - a[1]) > 0.001) {
        chain = [a];
        objects.push({ type: "path", kind, width, points: chain });
      }
      chain.push(b);
    }
  }
  function surface(coords: number[][][], t: Tags) {
    const kind =
      (t.building && t.building !== "no") || t["building:part"]
        ? "building"
        : t.natural === "water" ||
            t.water ||
            t.waterway ||
            t.landuse === "reservoir"
          ? "water"
          : t.leisure ||
              ["wood", "grassland", "scrub", "wetland"].includes(t.natural) ||
              ["grass", "forest", "meadow", "farmland", "orchard"].includes(
                t.landuse,
              )
            ? "green"
            : t.amenity || t.highway || t.aeroway
              ? "paving"
              : t.landuse || t.natural
                ? "land"
                : null;
    if (!kind) return;
    const height =
      kind === "building"
        ? metres(t.height, metres(t["building:levels"], 1, 100) * 3.2, 500)
        : 0;
    for (const rings of clip.intersection(
      box,
      coords.map((r) => r.map(project)),
    ))
      objects.push({ type: "surface", kind, height, rings });
  }
  for (const f of convert(data, { flatProperties: true }).features) {
    const t = f.properties as Tags;
    const g = f.geometry as Geometry;
    if (!g || !t) continue;
    switch (g.type) {
      case "Polygon":
        surface(g.coordinates, t);
        break;
      case "MultiPolygon":
        g.coordinates.forEach((c) => surface(c, t));
        break;
      case "LineString":
        line(g.coordinates, t);
        break;
      case "MultiLineString":
        g.coordinates.forEach((c) => line(c, t));
        break;
      case "Point": {
        const at = project(g.coordinates);
        if (Math.abs(at[0]) > x || Math.abs(at[1]) > z) break;
        const kind =
          t.natural === "tree"
            ? "tree"
            : t.highway === "street_lamp"
              ? "light"
              : t.amenity ||
                  t.shop ||
                  t.tourism ||
                  t.public_transport ||
                  t.highway === "bus_stop"
                ? "poi"
                : null;
        if (kind) objects.push({ type: "spot", kind, at });
      }
    }
  }
  if (!objects.length)
    throw Error(
      "No supported features mapped here. Pan or zoom out slightly and try again.",
    );
  return { type: "area", bounds, objects };
}

export async function fetchArea(bounds: Bounds, signal: AbortSignal) {
  frame(bounds);
  const { west, south, east, north } = bounds;
  const bbox = [south, west, north, east].join(",");
  const query =
    "[out:json][timeout:20];(way(" +
    bbox +
    ');node[~"^(natural|highway|shop|tourism|public_transport|amenity)$"~"."](' +
    bbox +
    ");rel[type=multipolygon](" +
    bbox +
    "););out geom;";
  let data;
  for (const url of [
    "https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(query),
    "https://api.openstreetmap.org/api/0.6/map.json?bbox=" +
      [west, south, east, north].join(","),
  ]) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
      });
      if (!response.ok) continue;
      const json = await response.json();
      if (Array.isArray(json.elements) && !json.remark) {
        data = json;
        break;
      }
    } catch {
      signal.throwIfAborted();
    }
  }
  if (!data)
    throw Error(
      "Map data unavailable. Check your connection or zoom in and retry.",
    );
  return { ...convertArea(data, bounds), importedAt: new Date().toISOString() };
}

export function areaScene(
  layout: Area,
  name: string,
  zone: string,
  state: string,
  city: string,
  notes: string,
): Street {
  const { lat, lng } = frame(layout.bounds);
  const place = {
    id: placeId(zone, state, city, name),
    name,
    zone,
    state,
    city,
    anchor: { lat, lng, altMeters: 0 },
    bounds: layout.bounds,
    verification: { level: "osm-autogenerated", notes },
    osm: {
      attribution:
        "© OpenStreetMap contributors (ODbL) https://www.openstreetmap.org/copyright",
    },
  };
  check({ place, layout });
  return { place, layout };
}
