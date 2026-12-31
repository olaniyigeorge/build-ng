import { project, worldOrigin } from "../../packages/world-sdk/coordinates.ts";

// Control points from the outer planes in the two BlenderGIS files, using
// the scene CRS offset and each object's world transform before conversion.
const footprints = {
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

export function validateTile(
  key: keyof typeof footprints,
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
        " terrain differs from its BlenderGIS corners by " +
        error.toFixed(2) +
        " m.",
    );
  return error;
}
