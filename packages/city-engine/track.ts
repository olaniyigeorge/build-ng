import type { Trip, XY } from "./network.ts";

// Playback is a pure function of trip time, including after a backwards scrub.
export function routeTrack(a: XY, trip: Trip, b: XY) {
  const points = [a, a, ...trip.points, b];
  const times = [0, trip.waitMinutes ?? 0, ...trip.elapsed, trip.minutes];
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    const u = points[i - 1],
      v = points[i];
    distances.push(distances[i - 1] + Math.hypot(u.x - v.x, u.z - v.z));
  }
  function interpolate(axis: number[], value: number, values: number[]) {
    if (value <= 0) return values[0];
    let lo = 0,
      hi = axis.length - 1;
    if (value >= axis[hi]) return values[hi];
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (axis[mid] <= value) lo = mid;
      else hi = mid;
    }
    return (
      values[lo] +
      ((values[hi] - values[lo]) * (value - axis[lo])) / (axis[hi] - axis[lo])
    );
  }
  const xs = points.map((p) => p.x),
    zs = points.map((p) => p.z);
  const at = (distance: number) => ({
    x: interpolate(distances, distance, xs),
    z: interpolate(distances, distance, zs),
  });
  return (minutes: number, height: number) => {
    const d = interpolate(times, minutes, distances);
    const marker = at(d);
    // A chord across the bend damps heading changes even at closely spaced junctions.
    const radius = Math.max(height, 45);
    const start = at(d - radius),
      end = at(d + radius);
    let dx = end.x - start.x,
      dz = end.z - start.z;
    if (Math.hypot(dx, dz) < 0.01) {
      dx = 0;
      dz = -1;
    }
    const factor = height / Math.hypot(dx, dz);
    const waiting =
      Math.max(0, 1 - minutes / (trip.waitMinutes || 1)) *
      (trip.waitMinutes ? 1 : 0);
    const offset = (k: number) => ({
      x: marker.x + dx * factor * k,
      z: marker.z + dz * factor * k,
    });
    return { marker, eye: offset(-0.92 - waiting * 0.55), focus: offset(0.16) };
  };
}

export function cueAt(
  script: { at: number; text: string }[],
  fraction: number,
  values: Record<string, string>,
) {
  let cue = "";
  for (const line of script) if (fraction >= line.at) cue = line.text;
  return cue.replace(/\{(\w+)\}/g, (_, key) =>
    Object.hasOwn(values, key) ? values[key] : "",
  );
}
