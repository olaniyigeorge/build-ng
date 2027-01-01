import { distanceMetres } from "./coordinates.ts";
import type { Point } from "./places.ts";

export type PropertyCategory =
  | "commercial"
  | "residential"
  | "education"
  | "healthcare"
  | "transport"
  | "civic"
  | "hospitality"
  | "market"
  | "mixed";

export type PropertyAssetKind =
  | "video-within"
  | "video-around"
  | "photo"
  | "floorplan"
  | "document"
  | "link";

export type PropertyAsset = {
  id: string;
  kind: PropertyAssetKind;
  title: string;
  url: string;
  poster?: string;
  durationSeconds?: number;
  description?: string;
};

export type PropertySpecs = {
  floors?: number;
  heightMetres?: number;
  floorAreaSqm?: number;
  capacity?: string;
  hours?: string;
  yearBuilt?: number;
};

export type PropertyRecord = {
  id: string;
  name: string;
  category: PropertyCategory;
  status: "developed" | "under-construction" | "proposed";
  location: Point & {
    address?: string;
    osm?: string;
    radiusMetres?: number;
  };
  summary?: string;
  specs?: PropertySpecs;
  assets: PropertyAsset[];
  tags?: string[];
  synthetic?: boolean;
};

export type MappedPlaceRef = {
  name: string;
  kind: string;
  lat: number;
  lng: number;
  osm?: string;
};

function categoryFromKind(kind?: string): PropertyCategory {
  const k = (kind || "").toLowerCase();
  if (/mall|shop|supermarket|bank|commercial|electronics/.test(k))
    return "commercial";
  if (/school|university|college|academy/.test(k)) return "education";
  if (/hospital|clinic|pharmacy|health/.test(k)) return "healthcare";
  if (/bus|garage|station|motor/.test(k)) return "transport";
  if (/hotel|lodge|hostel|guest/.test(k)) return "hospitality";
  if (/market/.test(k)) return "market";
  if (/mosque|church|worship|police|townhall|civic|government/.test(k))
    return "civic";
  if (/house|residential|apartment|estate/.test(k)) return "residential";
  return "mixed";
}

export function slugifyProperty(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "property"
  );
}

// Resolve a clicked 3D building coordinate to either:
// 1. A curated developed property with rich assets/tours,
// 2. The closest mapped OSM place within 65 m, or
// 3. A synthesized interactive property card for that exact building footprint.
export function resolveClickedProperty(
  point: Point,
  catalog: PropertyRecord[],
  places: MappedPlaceRef[],
  hitHeightMetres?: number,
): PropertyRecord {
  let bestCurated: { prop: PropertyRecord; dist: number } | undefined;
  for (const prop of catalog) {
    const d = distanceMetres(point, prop.location);
    const radius = prop.location.radiusMetres ?? 75;
    if (d <= radius && (!bestCurated || d < bestCurated.dist)) {
      bestCurated = { prop, dist: d };
    }
  }
  if (bestCurated) {
    const prop = structuredClone(bestCurated.prop);
    if (hitHeightMetres && hitHeightMetres > 2 && !prop.specs?.heightMetres) {
      prop.specs = {
        ...prop.specs,
        heightMetres: Math.round(hitHeightMetres * 10) / 10,
      };
    }
    return prop;
  }

  let bestPlace: { place: MappedPlaceRef; dist: number } | undefined;
  for (const place of places) {
    const d = distanceMetres(point, place);
    if (d <= 65 && (!bestPlace || d < bestPlace.dist)) {
      bestPlace = { place, dist: d };
    }
  }

  const height =
    hitHeightMetres && hitHeightMetres >= 2
      ? Math.round(hitHeightMetres * 10) / 10
      : 6;
  const estFloors = Math.max(1, Math.round(height / 3.3));
  const latStr = point.lat.toFixed(5);
  const lngStr = point.lng.toFixed(5);

  if (bestPlace) {
    const p = bestPlace.place;
    const assets: PropertyAsset[] = [];
    if (p.osm) {
      assets.push({
        id: "osm-record",
        kind: "link",
        title: "OpenStreetMap Building Record",
        url: `https://www.openstreetmap.org/${p.osm}`,
        description: `Mapped footprint (${p.osm})`,
      });
    }
    return {
      id: slugifyProperty(p.name),
      name: p.name,
      category: categoryFromKind(p.kind),
      status: "developed",
      location: {
        lat: p.lat,
        lng: p.lng,
        address: `${latStr}, ${lngStr} · Akure`,
        osm: p.osm,
      },
      summary: `Mapped ${p.kind} building in Akure. Launch a 3D surround tour or attach interior/exterior walkthrough videos.`,
      specs: {
        floors: estFloors,
        heightMetres: height,
      },
      assets,
      tags: [p.kind, "mapped"],
      synthetic: true,
    };
  }

  return {
    id: `building-${latStr.replace(".", "")}-${lngStr.replace(".", "")}`,
    name: `Developed Building`,
    category: "mixed",
    status: "developed",
    location: {
      lat: point.lat,
      lng: point.lng,
      address: `${latStr}, ${lngStr} · Akure`,
    },
    summary:
      "Selected 3D structure. Use 3D Tour Around to orbit the exterior, or attach Within/Around walkthrough videos and property assets.",
    specs: {
      floors: estFloors,
      heightMetres: height,
    },
    assets: [
      {
        id: "osm-map",
        kind: "link",
        title: "Inspect location on OpenStreetMap",
        url: `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=19/${point.lat}/${point.lng}`,
      },
    ],
    tags: ["building"],
    synthetic: true,
  };
}

export function validatePropertyAsset(asset: unknown): PropertyAsset {
  if (!asset || typeof asset !== "object")
    throw Error("Asset must be a JSON object");
  const a = asset as Partial<PropertyAsset>;
  const kinds: PropertyAssetKind[] = [
    "video-within",
    "video-around",
    "photo",
    "floorplan",
    "document",
    "link",
  ];
  if (!a.id || !a.title || !a.url || !kinds.includes(a.kind as PropertyAssetKind))
    throw Error("Asset requires id, valid kind, title, and url");
  return a as PropertyAsset;
}
