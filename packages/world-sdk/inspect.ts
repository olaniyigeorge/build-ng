import * as T from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Height } from "./terrain.ts";

export const eyeHeight = 3.5;

// Pick ground, even when a roof or street sign is in front of it.
export function pickGround(
  camera: T.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  event: MouseEvent,
  surfaces: T.Object3D[],
  masked: (x: number, z: number) => boolean = () => false,
) {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  camera.updateMatrixWorld();
  const ray = new T.Raycaster();
  ray.setFromCamera(
    new T.Vector2(
      (2 * (event.clientX - left)) / width - 1,
      1 - (2 * (event.clientY - top)) / height,
    ),
    camera,
  );
  // The shader clips the base terrain under editable scenes. Mirror that
  // cutout for raycasting so raised or lowered overlays receive the click.
  return ray
    .intersectObjects(surfaces, false)
    .find(
      ({ object, point }) =>
        object.name !== "Terrain" || !masked(point.x, point.z),
    )?.point;
}

// Project only nearby roof/building triangles into the horizontal plane. A single
// pass allows several candidate positions without raycasting the city again.
function roofsNear(mesh: T.Mesh, point: T.Vector3, r: number) {
  mesh.updateWorldMatrix(true, false);
  const { index, attributes } = mesh.geometry;
  const pos = attributes.position;
  const triangles: T.Triangle[] = [];
  const local = mesh.worldToLocal(point.clone());
  const vertex = (i: number) => new T.Vector3(pos.getX(i), 0, pos.getZ(i));
  for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
    const a = index ? index.getX(i) : i,
      b = index ? index.getX(i + 1) : i + 1,
      c = index ? index.getX(i + 2) : i + 2;
    if (
      Math.max(pos.getX(a), pos.getX(b), pos.getX(c)) < local.x - r ||
      Math.min(pos.getX(a), pos.getX(b), pos.getX(c)) > local.x + r ||
      Math.max(pos.getZ(a), pos.getZ(b), pos.getZ(c)) < local.z - r ||
      Math.min(pos.getZ(a), pos.getZ(b), pos.getZ(c)) > local.z + r
    )
      continue;
    const triangle = new T.Triangle(vertex(a), vertex(b), vertex(c));
    if (triangle.getArea() > 0.0001) triangles.push(triangle);
  }
  const inv = mesh.matrixWorld.clone().invert();
  const q = new T.Vector3();
  return (p: T.Vector3) => {
    q.copy(p).applyMatrix4(inv);
    q.y = 0;
    return triangles.some((t) => t.containsPoint(q));
  };
}

// Collect nearby open road points from city/scene road meshes so landings
// snap to the closest valid street vantage facing the destination.
function roadCandidatesNear(meshes: T.Mesh[], point: T.Vector3, r: number) {
  const seen = new Set<string>();
  const candidates: { point: T.Vector3; dist: number }[] = [];
  const worldPt = new T.Vector3();
  const r2 = r * r;
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const { index, attributes } = mesh.geometry;
    const pos = attributes.position;
    const local = mesh.worldToLocal(point.clone());
    for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
      const a = index ? index.getX(i) : i,
        b = index ? index.getX(i + 1) : i + 1,
        c = index ? index.getX(i + 2) : i + 2;
      if (
        Math.max(pos.getX(a), pos.getX(b), pos.getX(c)) < local.x - r ||
        Math.min(pos.getX(a), pos.getX(b), pos.getX(c)) > local.x + r ||
        Math.max(pos.getZ(a), pos.getZ(b), pos.getZ(c)) < local.z - r ||
        Math.min(pos.getZ(a), pos.getZ(b), pos.getZ(c)) > local.z + r
      )
        continue;
      const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      worldPt.set(cx, 0, cz).applyMatrix4(mesh.matrixWorld);
      worldPt.y = 0;
      const dx = worldPt.x - point.x,
        dz = worldPt.z - point.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2 || d2 < 16) continue;
      // Bucket to 3 m grid cells to keep candidate evaluation fast.
      const key = `${Math.round(worldPt.x / 3)},${Math.round(worldPt.z / 3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ point: worldPt.clone(), dist: Math.sqrt(d2) });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates;
}

const RING_DIRS = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4;
  return [Math.sin(a), Math.cos(a)] as const;
});

const RADIAL_TURNS = [
  0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8,
];

export function streetPose(
  point: T.Vector3,
  azimuth: number,
  height: Height,
  buildings: T.Mesh[],
  contains: (x: number, z: number) => boolean,
  clearance = eyeHeight,
  radius = 33,
  roads: T.Mesh[] = [],
) {
  const back = new T.Vector3(Math.sin(azimuth), 0, Math.cos(azimuth));
  const preferredBuffer = clearance >= 5 ? 6 : 3;
  const obstacles = buildings.map((m) =>
    roofsNear(m, point, radius + preferredBuffer + 4),
  );
  const freePoint = (x: number, z: number) => {
    if (!contains(x, z)) return false;
    const probe = new T.Vector3(x, 0, z);
    return !obstacles.some((blocked) => blocked(probe));
  };
  // Verify the camera has real open-space clearance around it so it never
  // lands flush against or clipping into a wall.
  const clearWithBuffer = (p: T.Vector3, buffer: number) => {
    if (!freePoint(p.x, p.z)) return false;
    if (buffer <= 0 || !obstacles.length) return true;
    for (const r of buffer > 3 ? [buffer * 0.5, buffer] : [buffer]) {
      for (const [sx, sz] of RING_DIRS) {
        if (!freePoint(p.x + sx * r, p.z + sz * r)) return false;
      }
    }
    return true;
  };

  const position = new T.Vector3(point.x, 0, point.z);
  let moved = false;

  if (!clearWithBuffer(position, preferredBuffer)) {
    let found = false;
    const buffers =
      preferredBuffer > 3 ? [preferredBuffer, 3.5, 2] : [preferredBuffer, 1.5];

    // 1. Prefer the closest clear spot on an actual mapped road/street facing the destination.
    if (roads.length) {
      const roadPoints = roadCandidatesNear(roads, point, radius);
      for (const buf of buffers) {
        for (const cand of roadPoints) {
          if (!clearWithBuffer(cand.point, buf)) continue;
          back.subVectors(cand.point, point).setY(0);
          if (back.lengthSq() < 0.01) continue;
          back.normalize();
          // Ensure immediate foreground toward destination isn't another wall
          if (
            !freePoint(
              cand.point.x - back.x * Math.min(buf, 3),
              cand.point.z - back.z * Math.min(buf, 3),
            )
          )
            continue;
          position.copy(cand.point);
          found = true;
          moved = true;
          break;
        }
        if (found) break;
      }
    }

    // 2. Otherwise search outward radially for truly open ground with full wall clearance.
    if (!found) {
      for (const buf of buffers) {
        for (let d = 3; d <= radius && !found; d += 3) {
          for (const turn of RADIAL_TURNS) {
            const angle = azimuth + (turn * Math.PI) / 8;
            back.set(Math.sin(angle), 0, Math.cos(angle));
            position.set(point.x + back.x * d, 0, point.z + back.z * d);
            if (!clearWithBuffer(position, buf)) continue;
            // Step back an extra 6 m if that space is also clear so the facade
            // is comfortably framed rather than filling the near plane.
            const extra = Math.min(6, radius - d);
            if (extra >= 3) {
              const backed = position.clone().addScaledVector(back, extra);
              if (clearWithBuffer(backed, buf)) position.copy(backed);
            }
            found = true;
            moved = true;
            break;
          }
        }
        if (found) break;
      }
    }

    if (!found) return;
  }

  const groundY = height(position.x, position.z);
  position.y = groundY + clearance;
  const lookDist = moved
    ? Math.max(10, Math.min(36, Math.hypot(position.x - point.x, position.z - point.z) * 0.65))
    : 10;
  const target = new T.Vector3(
    position.x - back.x * lookDist,
    position.y - (clearance - 2),
    position.z - back.z * lookDist,
  );
  if (moved) {
    target.y = Math.max(target.y, height(target.x, target.z) + 2);
  }
  return { position, target };
}

export type Pose = { position: T.Vector3; target: T.Vector3 };
export function cameraFlight(
  camera: T.PerspectiveCamera,
  controls: OrbitControls,
  end: Pose,
  start: number,
  duration: number,
) {
  const from = camera.position.clone(),
    look = controls.target.clone();
  const lift = Math.min(180, from.distanceTo(end.position) * 0.13);
  return (time: number) => {
    const t = duration ? T.MathUtils.clamp((time - start) / duration, 0, 1) : 1;
    const a = t * t * (3 - 2 * t);
    // Lift long jumps over the skyline, keeping the final eye height exact.
    const arc = 4 * a * (1 - a) * lift;
    camera.position.lerpVectors(from, end.position, a);
    controls.target.lerpVectors(look, end.target, a);
    camera.position.y += arc;
    controls.target.y += arc;
    controls.update();
    return t < 1;
  };
}
