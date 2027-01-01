import type { Point } from "./places.ts";

export type GoogleEarthView = {
  point: Point;
  altMeters?: number;
  distanceMetres?: number;
  fovDeg?: number;
  headingDeg?: number;
  tiltDeg?: number;
  rollDeg?: number;
  entityId?: string;
};

export function worldPoint(lat: number, lng: number): Point {
  if (!(lat >= -85 && lat <= 85 && lng >= -180 && lng <= 180))
    throw Error("Choose a point within the world map.");
  return { lat, lng };
}

function decodeEarthEntityId(dataParam?: string): string | undefined {
  if (!dataParam) return undefined;
  try {
    const base64 = dataParam.replace(/-/g, "+").replace(/_/g, "/");
    const pad = base64.length % 4 ? "=".repeat(4 - (base64.length % 4)) : "";
    const bytes = atob(base64 + pad);
    const match = bytes.match(/\/[gm]\/[a-z0-9_]+/i);
    return match?.[0];
  } catch {
    return undefined;
  }
}

export function parseGoogleEarthUrl(input: string): GoogleEarthView | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.hostname !== "earth.google.com") return null;
  const path = decodeURIComponent(url.pathname);
  const atMatch = path.match(/@([^/]+)/);
  if (!atMatch) return null;
  const parts = atMatch[1].split(",");
  if (parts.length < 2) return null;
  const lat = Number(parts[0]),
    lng = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const view: GoogleEarthView = { point: worldPoint(lat, lng) };
  for (const part of parts.slice(2)) {
    const m = part.match(/^(-?\d+(?:\.\d+)?)([adyhtr])$/i);
    if (!m) continue;
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (!Number.isFinite(val)) continue;
    if (unit === "a") view.altMeters = val;
    else if (unit === "d") view.distanceMetres = val;
    else if (unit === "y") view.fovDeg = val;
    else if (unit === "h") view.headingDeg = ((val % 360) + 360) % 360;
    else if (unit === "t") view.tiltDeg = Math.max(0, Math.min(89, val));
    else if (unit === "r") view.rollDeg = val;
  }
  const dataMatch = path.match(/\/data=([^/?#]+)/);
  const entityId = decodeEarthEntityId(dataMatch?.[1]);
  if (entityId) view.entityId = entityId;
  return view;
}

export function buildGoogleEarthUrl(
  point: Point,
  opts: {
    altMeters?: number;
    distanceMetres?: number;
    fovDeg?: number;
    headingDeg?: number;
    tiltDeg?: number;
  } = {},
) {
  const lat = point.lat.toFixed(7);
  const lng = point.lng.toFixed(7);
  const alt = (opts.altMeters ?? 10).toFixed(2);
  const dist = (opts.distanceMetres ?? 220).toFixed(2);
  const fov = (opts.fovDeg ?? 35).toFixed(0);
  const heading = ((((opts.headingDeg ?? 0) % 360) + 360) % 360).toFixed(2);
  const tilt = Math.max(0, Math.min(85, opts.tiltDeg ?? 45)).toFixed(2);
  return `https://earth.google.com/web/@${lat},${lng},${alt}a,${dist}d,${fov}y,${heading}h,${tilt}t,0r`;
}

export function readLocation(input: string): {
  point: Point;
  kind: "pin" | "centre";
  earthView?: GoogleEarthView;
} {
  const value = input.trim();
  const number = "(-?\\d+(?:\\.\\d+)?)";
  const pair = number + "\\s*,\\s*" + number;
  function result(match: RegExpMatchArray, kind: "pin" | "centre") {
    return { point: worldPoint(Number(match[1]), Number(match[2])), kind };
  }
  const raw = value.match(new RegExp("^" + pair + "$"));
  if (raw) return result(raw, "pin");

  const earth = parseGoogleEarthUrl(value);
  if (earth) {
    return {
      point: earth.point,
      kind: "pin" as const,
      earthView: earth,
    };
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error("Paste latitude, longitude or a full map URL.");
  }
  if (url.hostname === "maps.app.goo.gl" || url.hostname === "goo.gl")
    throw Error(
      "Open the short link first, then copy the full address from your browser.",
    );
  const path = decodeURIComponent(url.pathname);
  const pin = path.match(
    new RegExp("!3d" + number + "!4d" + number + "(?=!|/|$)"),
  );
  if (pin) return result(pin, "pin");
  const named = path.match(
    new RegExp("/maps/(?:place|search)/" + pair + "(?:/|$)"),
  );
  if (named) return result(named, "pin");
  for (const key of ["query", "q", "destination", "origin"]) {
    const match = url.searchParams
      .get(key)
      ?.trim()
      .match(new RegExp("^" + pair + "$"));
    if (match) return result(match, "pin");
  }
  const osmLat = url.searchParams.get("mlat"),
    osmLng = url.searchParams.get("mlon");
  if (osmLat && osmLng)
    return { point: worldPoint(+osmLat, +osmLng), kind: "pin" as const };
  const centre =
    path.match(new RegExp("@" + pair + "(?:,|/|$)")) ??
    url.hash.match(
      new RegExp("#map=[0-9.]+/" + number + "/" + number + "(?:$|&)"),
    );
  if (centre) return result(centre, "centre");
  throw Error(
    "No coordinates found. Copy the pin’s latitude and longitude or click the map.",
  );
}
