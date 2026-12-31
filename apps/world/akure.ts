import { project, worldOrigin } from "../../packages/world-sdk/coordinates.ts";

// BlenderGIS planes and southern OSM extensions, using
// the scene CRS offset and each object's world transform before conversion.
const footprints = {
  "akure-southwest": {
    west: 5.1515,
    south: 7.1785,
    east: 5.207519532,
    north: 7.199000725,
  },
  "akure-oda": { west: 5.222, south: 7.1615, east: 5.245, north: 7.166300385 },
  "akure-northwest": {
    west: 5.08666992,
    north: 7.340674833,
    east: 5.20751953,
    south: 7.264394325,
  },
  "akure-south": {
    west: 5.119628907,
    north: 7.275292338,
    east: 5.240478517,
    south: 7.199000725,
  },
  "akure-north": {
    west: 5.207519532,
    north: 7.340674832,
    east: 5.4272461,
    south: 7.166300385,
  },
};

export type TileKey = keyof typeof footprints;
export const tileNames: Record<TileKey, string> = {
  "akure-south": "Akure South",
  "akure-southwest": "Akure Southwest",
  "akure-oda": "Oda Road South",
  "akure-north": "Akure North",
  "akure-northwest": "Akure Northwest",
};

export function validateTile(
  key: TileKey,
  meta: Record<string, unknown>,
  bounds: { min: { x: number; z: number }; max: { x: number; z: number } },
) {
  const { lat, lng, elevation } = worldOrigin;
  if (
    meta.latitude !== lat ||
    meta.longitude !== lng ||
    meta.elevation !== elevation
  )
    throw Error(key + " has a different coordinate origin or elevation.");
  const b = footprints[key];
  const nw = project({ lat: b.north, lng: b.west });
  const se = project({ lat: b.south, lng: b.east });
  const dx = Math.max(
    Math.abs(bounds.min.x - nw.x),
    Math.abs(bounds.max.x - se.x),
  );
  const dz = Math.max(
    Math.abs(bounds.min.z - nw.z),
    Math.abs(bounds.max.z - se.z),
  );
  const error = Math.hypot(dx, dz);
  if (!Number.isFinite(error) || error > 0.1)
    throw Error(
      key +
        " terrain differs from its registered corners by " +
        error.toFixed(2) +
        " m.",
    );
  return error;
}
