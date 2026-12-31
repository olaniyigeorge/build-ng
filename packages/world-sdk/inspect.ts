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

// Project only nearby roof triangles into the horizontal plane. A single
// pass allows several candidate positions without raycasting the city again.
function roofsNear(mesh: T.Mesh, point: T.Vector3, r: number) {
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
  return (p: T.Vector3) => {
    const q = p.clone().applyMatrix4(inv);
    q.y = 0;
    return triangles.some((t) => t.containsPoint(q));
  };
}

export function streetPose(
  point: T.Vector3,
  azimuth: number,
  height: Height,
  buildings: T.Mesh[],
  contains: (x: number, z: number) => boolean,
  clearance = eyeHeight,
  radius = 33,
) {
  const back = new T.Vector3(Math.sin(azimuth), 0, Math.cos(azimuth));
  const obstacles = buildings.map((m) => roofsNear(m, point, radius + 2));
  const free = (p: T.Vector3) =>
    contains(p.x, p.z) && !obstacles.some((blocked) => blocked(p));
  const position = point.clone();
  // When the requested spot is indoors, face it from nearby open ground.
  if (!free(position)) {
    let found = false;
    for (let d = 3; d <= radius && !found; d += 3) {
      for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
        const angle = azimuth + (turn * Math.PI) / 4;
        back.set(Math.sin(angle), 0, Math.cos(angle));
        position.copy(point).addScaledVector(back, d);
        if (
          free(position) &&
          free(position.clone().addScaledVector(back, -1))
        ) {
          found = true;
          break;
        }
      }
    }
    if (!found) return;
  }
  position.y = height(position.x, position.z) + clearance;
  const target = position.clone().addScaledVector(back, -10);
  target.y -= clearance - 2;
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
