import type { Point } from "./places.ts";
import { worldPoint } from "./location.ts";

// Permanent reference for stored world positions, even with no GLBs installed.
// BlenderGIS uses EPSG:3857 scaled by cos(origin latitude). Three.js +Z is south.
export const worldOrigin = Object.freeze({
  lat: 7.2364620905400745,
  lng: 5.183422372342716,
  elevation: 350,
});
const rad = Math.PI / 180;
const radius = 6378137;
const northing = (lat: number) => Math.asinh(Math.tan(lat * rad));
const wrap = (d: number) =>
  Math.abs(d) <= 180 ? d : ((((d + 180) % 360) + 360) % 360) - 180;
const unit = (base: Point) => radius * Math.cos(base.lat * rad);

export function project(point: Point, base: Point = worldOrigin) {
  worldPoint(point.lat, point.lng);
  worldPoint(base.lat, base.lng);
  const scale = unit(base);
  return {
    x: wrap(point.lng - base.lng) * rad * scale,
    z: (northing(base.lat) - northing(point.lat)) * scale,
  };
}

export function geographicPoint(base: Point, x: number, z: number): Point {
  worldPoint(base.lat, base.lng);
  if (!Number.isFinite(x) || !Number.isFinite(z))
    throw Error("Invalid world coordinates.");
  const scale = unit(base);
  return {
    lat: Math.atan(Math.sinh(northing(base.lat) - z / scale)) / rad,
    lng: wrap(base.lng + x / (rad * scale)),
  };
}

// Preserve the existing layout.json coordinate convention. Scale both axes
// when mounting that small local grid on the projected world surface.
export const layoutNorth = 110600;
export const layoutEast = (lat: number) => 111320 * Math.cos(lat * rad);
export function layoutScale(base: Point, centre: Point) {
  const east = unit(base) * rad;
  return {
    stretch: east / layoutEast(centre.lat),
    stretchZ: east / (layoutNorth * Math.cos(centre.lat * rad)),
  };
}

// Use a local great-circle distance for comparisons, including overseas scenes.
export function distanceMetres(a: Point, b: Point) {
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h)));
}
