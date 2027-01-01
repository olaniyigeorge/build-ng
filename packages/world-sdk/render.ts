import { type Pose, cameraFlight, pickGround, streetPose } from "./inspect.ts";
import { inRegion, regionalPlaces, type Region } from "./region.ts";
import { trackpadControls } from "./trackpad.ts";
import { relief, sample, footprint, type Height } from "./terrain.ts";
import { draper } from "./drape.ts";
import { neighbours, origin, placement } from "./world.ts";
import type { Street } from "./places.ts";
import { areaGroup } from "./area-render.ts";
import { frame } from "./area.ts";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { dimensions, type Layout } from "./places.ts";

const cube = new T.BoxGeometry(),
  crown = new T.DodecahedronGeometry(1);
const paint = new T.MeshLambertMaterial({ flatShading: true });
const dark = 0x263d49,
  white = 0xfff5de;
const walls = [0xf2cb86, 0xe99166, 0x8fc5bd, 0xffe2ae, 0xdeb2a0];
const roofs = [0x9b4d37, 0x466e7d, 0x487962, 0xc35b41];
const awnings = [0xe44731, 0xfbb928, 0x00896f, 0x337cc1];

// Batch static details by geometry so adding windows or road markings costs no extra draw calls.
export function district(layout: Layout, height = relief(layout)) {
  if (layout.type === "area") return areaGroup(layout, height);
  const { length } = dimensions(layout),
    half = layout.width / 2;
  const root = new T.Group();
  const drape = layout.terrain ? draper(layout, height) : undefined;
  let paving = true,
    baseY = 0;
  const batches = new Map<
    T.BufferGeometry,
    { matrix: T.Matrix4; color: T.Color }[]
  >();
  function part(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    angle = 0,
    geo: T.BufferGeometry = cube,
  ) {
    if (drape && paving) {
      drape.polygon(
        [
          [x - w / 2, z - d / 2],
          [x + w / 2, z - d / 2],
          [x + w / 2, z + d / 2],
          [x - w / 2, z + d / 2],
        ],
        y + h / 2,
        color,
      );
      return;
    }
    const matrix = new T.Matrix4()
      .makeRotationZ(angle)
      .scale(new T.Vector3(w, h, d))
      .setPosition(x, baseY + y, z);
    if (!batches.has(geo)) batches.set(geo, []);
    batches.get(geo)!.push({ matrix, color: new T.Color(color) });
  }

  if (!drape) part(0, -0.065, 0, 90, 0.06, length, 0xd6ad80);
  part(0, 0, 0, layout.width, 0.08, length, 0x50545a);
  for (const s of [-1, 1]) {
    // Leave a gap in the kerb, pavement and edge line at a junction.
    const side = layout.sideRoad;
    const sections = [[0, length]];
    if (side && Math.sign(side.offset) === s) {
      sections.splice(
        0,
        1,
        [0, side.along - side.width / 2],
        [side.along + side.width / 2, length],
      );
      const run = Math.abs(side.offset) - half;
      part(
        s * (half + run / 2),
        0,
        length / 2 - side.along,
        run,
        0.08,
        side.width,
        0x50545a,
      );
    }
    for (const [from, to] of sections) {
      const centre = (length - from - to) / 2;
      if (to <= from) continue;
      part(s * (half - 0.28), 0.05, centre, 0.12, 0.012, to - from, white);
      part(s * (half + 1.2), 0.06, centre, 2.4, 0.2, to - from, 0xd8c7af);
      for (let z = from; z < to; z += 2) {
        const size = Math.min(2, to - z);
        part(
          s * (half + 0.08),
          0.11,
          length / 2 - z - size / 2,
          0.18,
          0.16,
          size * 0.99,
          Math.floor((z - from) / 2) % 2 ? dark : white,
        );
      }
    }
  }
  for (let z = 2; z < length; z += 6)
    part(0, 0.05, z - length / 2, 0.14, 0.01, 3, 0xffcd50);
  paving = false;
  drape?.finish(root, 0xd6ad80);
  layout.features.forEach(({ kind, along, offset: x }, i) => {
    const z = length / 2 - along,
      s = Math.sign(x) || 1;
    baseY = height(x, z);
    if (kind === "tree") {
      const h = 3 + (i % 3) * 0.6;
      part(x, h / 2, z, 0.42, h, 0.42, 0x70422e);
      for (let j = 0; j < 3; j++)
        part(
          x + j - 1,
          h + (j % 2),
          z + j * 0.6,
          1.65,
          1.9,
          1.6,
          [0x488451, 0x7fa843, 0x39755a][(i + j) % 3],
          j,
          crown,
        );
    } else if (kind === "light") {
      part(x, 3, z, 0.12, 6, 0.12, dark);
      part(x - s * 0.9, 6, z, 1.9, 0.1, 0.12, dark);
      part(x - s * 1.8, 5.95, z, 0.8, 0.18, 0.35, white);
    } else if (kind === "kiosk") {
      part(x, 0.65, z, 1.7, 1, 2.8, awnings[i % 4]);
      for (const t of [-1, 1]) part(x, 1.7, z + t * 1.2, 0.09, 2, 0.09, dark);
      for (let j = 0; j < 8; j++)
        part(
          x,
          2.55,
          z - 1.4 + j * 0.4,
          2.75,
          0.15,
          0.4,
          j % 2 ? white : awnings[i % 4],
        );
      for (let j = 0; j < 5; j++)
        part(
          x,
          1.25,
          z - 1 + j * 0.5,
          1,
          0.25,
          0.43,
          j % 2 ? 0xed7726 : 0x7daa37,
        );
    } else {
      const shop = kind === "shop",
        floors = shop ? 1 + (i % 2) : 2 + (i % 3),
        h = floors * 3.2;
      const floorY = Math.min(
        ...[-4.5, 4.5].flatMap((dx) =>
          [-5.5, 5.5].map((dz) => height(x + dx, z + dz)),
        ),
      );
      const foundation = baseY - floorY;
      part(x, (h - foundation) / 2, z, 9, h + foundation, 11, walls[i % 5]);
      for (const t of [-1, 1]) {
        part(
          x + t * 2.35,
          h + 0.55,
          z,
          5.1,
          0.23,
          11.8,
          roofs[i % 4],
          -t * 0.23,
        );
        for (let j = 0; j < floors; j++)
          for (const k of [-3, 0, 3]) {
            const floor = j * 3.2;
            part(x - s * 4.52, floor + 1.6, z + k, 0.1, 1.55, 1.85, dark);
            part(x - s * 4.6, floor + 0.8, z + k, 0.22, 0.12, 2.1, white);
            part(x + k, floor + 1.6, z + t * 5.52, 1.8, 1.5, 0.1, dark);
          }
      }
      part(x - s * 4.55, 1.2, z, 0.13, 2.4, 1.6, 0x533c31);
      if (shop)
        for (let j = 0; j < 12; j++)
          part(
            x - s * 5.35,
            2.85,
            z - 4.95 + 0.9 * j,
            2,
            0.18,
            0.9,
            j % 2 ? white : awnings[i % 4],
            s * 0.23,
          );
    }
  });
  for (const [geo, parts] of batches) {
    const mesh = new T.InstancedMesh(geo, paint, parts.length);
    parts.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    });
    mesh.receiveShadow = mesh.castShadow = true;
    root.add(mesh);
  }
  return root;
}

function vehicle(bus: boolean, color: number) {
  const group = new T.Group();
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: number,
  ) {
    const m = new T.Mesh(cube, new T.MeshLambertMaterial({ color: c }));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = true;
    group.add(m);
  }
  const d = bus ? 4.6 : 3.8;
  box(0, 0.72, 0, 1.7, 0.85, d, color);
  box(0, 1.36, 0, 1.6, bus ? 0.85 : 0.5, bus ? 4.4 : 2.5, dark);
  box(0, bus ? 1.85 : 1.64, 0, 1.7, 0.14, bus ? 4.5 : 2.5, color);
  for (const s of [-1, 1]) {
    box(s * 0.56, 0.76, -d / 2, 0.38, 0.22, 0.08, white);
    box(s * 0.56, 0.76, d / 2, 0.38, 0.22, 0.08, 0xe83f2a);
    for (const t of [-1, 1]) {
      box(s * 0.8, 0.35, t * 1.25, 0.25, 0.55, 0.6, 0x202329);
      if (bus) box(s * 0.81, 1.4, t * 0.77, 0.08, 0.8, 0.09, color);
    }
  }
  return group;
}

export function viewer(
  canvas: HTMLCanvasElement,
  placeAt: (along: number, offset: number) => void,
  inspection: {
    placing: () => boolean;
    changed: (active: boolean) => void;
    message: (text: string) => void;
  },
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(48, 1, 0.12, 16000);
  scene.background = new T.Color(0xc7e5ed);
  scene.fog = new T.FogExp2(0xd3e9e6, 0.007);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI * 0.492;
  controls.screenSpacePanning = false;
  trackpadControls(canvas, camera, controls);
  controls.minDistance = 2;
  const sun = new T.DirectionalLight(0xffebce, 2.25);
  sun.position.set(45, 70, 25);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -90,
    right: 90,
    top: 90,
    bottom: -90,
    far: 220,
  });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.04;
  const world = new T.Group();
  const activeRoot = new T.Group();
  const ground = new T.Mesh(
    new T.PlaneGeometry(30000, 30000),
    new T.MeshLambertMaterial({ color: 0xb7c7a5 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.08;
  ground.receiveShadow = true;
  scene.add(ground);
  const skyLight = new T.HemisphereLight(0xfffaff, 0xf4cead, 1.85);
  scene.add(skyLight, sun, world);
  const cars = [
    0xffb300,
    white,
    0xac3229,
    0xffb300,
    0x377ea4,
    0xffb300,
    white,
    0x314862,
  ].map((c, i) => vehicle(i % 3 === 0 || i === 5, c));
  let length = 0,
    width = 0,
    clock = 0,
    last = 0,
    running = true;
  let surface: Height = () => 0;
  let terrainMesh: T.Object3D | undefined;
  let areaSize: ReturnType<typeof frame> | undefined;
  let region: Region | undefined;
  let destination: number[] | undefined;
  const focus = new T.Vector3();
  let dirty = true;
  let afterRender: ((canvas: HTMLCanvasElement) => void) | undefined;
  let streetView = false;
  scene.add(sun.target);
  let returning:
    | { position: T.Vector3; target: T.Vector3; street: boolean; near: number }
    | undefined;
  let flight: ReturnType<typeof cameraFlight> | undefined;
  let previousGround: number | undefined;
  const cancelFlight = () => {
    flight = undefined;
  };
  canvas.addEventListener("wheel", cancelFlight, {
    capture: true,
    passive: true,
  });
  canvas.addEventListener("gesturestart", cancelFlight);
  controls.addEventListener("start", cancelFlight);
  function finishInspection(restore = false) {
    cancelFlight();
    if (!returning) return;
    const previous = returning;
    returning = undefined;
    previousGround = undefined;
    streetView = previous.street;
    camera.near = previous.near;
    camera.updateProjectionMatrix();
    if (restore) {
      camera.position.copy(previous.position);
      controls.target.copy(previous.target);
      controls.update();
    }
    inspection.changed(false);
    dirty = true;
  }
  function view(mode: string) {
    finishInspection();
    streetView = mode === "street";
    scene.fog = null;
    camera.near = region && !streetView ? 0.6 : 0.12;
    camera.far = region ? 60000 : 16000;
    camera.updateProjectionMatrix();
    controls.maxDistance = region ? 40000 : 6000;
    if (destination) {
      const [x, y, z, d] = destination;
      const fit = region
        ? Math.max(region.depth, region.width / camera.aspect) * 1.22
        : 1;
      controls.target.set(x, y, z);
      camera.position.set(
        x,
        y + (d || fit),
        z + (mode === "plan" || !d ? 0.01 : d * 1.25),
      );
      controls.update();
      return;
    }
    if (areaSize) {
      const fit =
        Math.max(areaSize.depth, areaSize.width / camera.aspect) * 1.38;
      controls.maxDistance = Math.max(fit * 4, controls.maxDistance);
      camera.far = Math.max(camera.far, fit * 6 + 12000);
      camera.updateProjectionMatrix();
      camera.position
        .set(0, fit, mode === "plan" ? 0.01 : fit * 0.62)
        .add(focus);
      controls.target.copy(focus);
      scene.fog = null;
      controls.update();
      return;
    }
    const street = mode === "street",
      plan = mode === "plan";
    const z = street ? Math.min(30, length * 0.44) : 0;
    controls.target.set(0, street ? 1.6 + surface(0, z) : focus.y, z);
    camera.position
      .copy(controls.target)
      .add(
        new T.Vector3(
          ...(street
            ? [0, 0, 5]
            : plan
              ? [0, length * 1.24, 0.01]
              : [18, 22, 36]),
        ),
      );
    if (street) camera.position.y = 1.6 + surface(0, z + 5);
    camera.position.applyQuaternion(activeRoot.quaternion);
    controls.target.applyQuaternion(activeRoot.quaternion);
    camera.position.x += focus.x;
    camera.position.z += focus.z;
    controls.target.x += focus.x;
    controls.target.z += focus.z;
    scene.fog = null;
    controls.update();
  }
  function resize() {
    dirty = true;
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();
  let down = new T.Vector2();
  let pickBuildingListener:
    | ((hit: {
        x: number;
        y: number;
        z: number;
        heightMetres: number;
      }) => void)
    | undefined;
  let tour: ((time: number) => boolean) | undefined;
  const selectionRing = new T.Mesh(
    new T.RingGeometry(10, 12.2, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      color: 0x4be3ad,
      transparent: true,
      opacity: 0.9,
      side: T.DoubleSide,
      depthTest: false,
    }),
  );
  selectionRing.renderOrder = 220;
  selectionRing.visible = false;
  scene.add(selectionRing);

  function highlightBuilding(x?: number, z?: number, radius = 16) {
    if (x === undefined || z === undefined) {
      selectionRing.visible = false;
      dirty = true;
      return;
    }
    const s = Math.max(8, radius) / 11;
    selectionRing.scale.set(s, 1, s);
    selectionRing.position.set(x, groundHeight(x, z) + 0.6, z);
    selectionRing.visible = true;
    dirty = true;
  }

  function orbitAround(x: number, z: number, radius = 65, durationSec = 18) {
    flight = undefined;
    const baseY = groundHeight(x, z);
    const lookTarget = new T.Vector3(x, baseY + 8, z);
    const r = Math.max(24, Math.min(180, radius));
    const eyeY = baseY + Math.max(20, r * 0.44);
    const startAngle = Math.atan2(
      camera.position.x - x,
      camera.position.z - z,
    );
    const startTime = performance.now();
    tour = (time: number) => {
      const elapsed = (time - startTime) / 1000;
      const t = Math.min(1, elapsed / durationSec);
      const angle = startAngle + t * Math.PI * 2;
      camera.position.set(
        x + Math.sin(angle) * r,
        eyeY,
        z + Math.cos(angle) * r,
      );
      controls.target.copy(lookTarget);
      controls.update();
      dirty = true;
      return t < 1;
    };
    dirty = true;
  }

  // Match Google Earth Web's spherical camera view (headingDeg: 0=N, 90=E; tiltDeg: 0=nadir, 90=horizon).
  function flyToEarthView(
    x: number,
    z: number,
    viewOpts: {
      distanceMetres?: number;
      headingDeg?: number;
      tiltDeg?: number;
    } = {},
  ) {
    tour = undefined;
    const baseY = groundHeight(x, z);
    const dist = Math.max(25, Math.min(2500, viewOpts.distanceMetres ?? 260));
    const tiltRad = T.MathUtils.degToRad(
      T.MathUtils.clamp(viewOpts.tiltDeg ?? 45, 5, 82),
    );
    // Heading is the direction the camera looks; eye sits opposite along -heading.
    const headingRad = T.MathUtils.degToRad(viewOpts.headingDeg ?? 0);
    const horiz = dist * Math.sin(tiltRad);
    const vert = dist * Math.cos(tiltRad);
    const endTarget = new T.Vector3(x, baseY + 4, z);
    const endPos = new T.Vector3(
      x - Math.sin(headingRad) * horiz,
      Math.max(baseY + 4, baseY + vert),
      z + Math.cos(headingRad) * horiz,
    );
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 0
      : 850;
    flight = cameraFlight(
      camera,
      controls,
      { position: endPos, target: endTarget },
      performance.now(),
      duration,
    );
    dirty = true;
  }

  controls.addEventListener("start", () => {
    tour = undefined;
  });

  canvas.addEventListener("pointerdown", (e) => down.set(e.clientX, e.clientY));
  canvas.addEventListener("pointerup", (e) => {
    if (
      e.button !== 0 ||
      down.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 4
    )
      return;
    const rect = canvas.getBoundingClientRect();
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((e.clientY - rect.top) / rect.height) * 2,
      ),
      camera,
    );
    if (inspection.placing()) {
      const hit = terrainMesh
        ? ray.intersectObject(terrainMesh, false)[0]?.point
        : ray.ray.intersectPlane(
            new T.Plane(new T.Vector3(0, 1, 0), 0),
            new T.Vector3(),
          );
      if (hit) {
        activeRoot.worldToLocal(hit);
        placeAt(length / 2 - hit.z, hit.x);
      }
      return;
    }
    if (!pickBuildingListener || e.detail > 1) return;
    const targets: T.Object3D[] = [];
    region?.model.traverse((o) => {
      if (o instanceof T.Mesh && o.name === "Buildings") targets.push(o);
    });
    world.traverse((o) => {
      if (o instanceof T.Mesh && (o.userData.building || o.userData.roof))
        targets.push(o);
    });
    if (!targets.length) return;
    const hit = ray.intersectObjects(targets, false)[0];
    if (!hit) return;
    const floor = groundHeight(hit.point.x, hit.point.z);
    pickBuildingListener({
      x: hit.point.x,
      y: hit.point.y,
      z: hit.point.z,
      heightMetres: Math.max(3, hit.point.y - floor),
    });
  });
  // Scene surfaces replace the city within their footprints, including
  // flat demos and local terrain with a user-selected exaggeration.
  const localSurfaces = new Map<
    T.Group,
    (x: number, z: number, meshOnly: boolean) => number | undefined
  >();
  function localHeight(x: number, z: number, meshOnly = false) {
    for (const sample of localSurfaces.values()) {
      const h = sample(x, z, meshOnly);
      if (h !== undefined) return h;
    }
  }
  function groundHeight(x: number, z: number) {
    return localHeight(x, z) ?? region?.height(x, z) ?? ground.position.y;
  }
  function inspect(x: number, z: number, clearance?: number, from?: Pose) {
    const local = localHeight(x, z) !== undefined;
    if (!local && region && !region.contains(x, z)) return false;
    // Large destinations such as the shopping mall need room to reach the nearest open street.
    const radius = clearance === undefined ? 33 : 180;
    const buildings: T.Mesh[] = [];
    const roads: T.Mesh[] = [];
    if (!local)
      region?.model.traverse((o) => {
        if (
          o instanceof T.Mesh &&
          (o.name === "Buildings" || o.name === "Roads")
        ) {
          const box = o.geometry.boundingBox;
          if (
            !box ||
            (x >= box.min.x - radius &&
              x <= box.max.x + radius &&
              z >= box.min.z - radius &&
              z <= box.max.z + radius)
          ) {
            if (o.name === "Buildings") buildings.push(o);
            else roads.push(o);
          }
        }
      });
    world.traverse((o) => {
      if (o instanceof T.Mesh && o.userData.roof) buildings.push(o);
    });
    const pose = streetPose(
      new T.Vector3(x, 0, z),
      controls.getAzimuthalAngle(),
      groundHeight,
      buildings,
      (u, v) =>
        !region || region.contains(u, v) || localHeight(u, v) !== undefined,
      clearance,
      radius,
      roads,
    );
    if (!pose) return false;
    returning ??= {
      position: camera.position.clone(),
      target: controls.target.clone(),
      street: streetView,
      near: camera.near,
    };
    streetView = true;
    camera.near = 0.12;
    camera.updateProjectionMatrix();
    if (from) {
      camera.position.copy(from.position);
      controls.target.copy(from.target);
    }
    inspection.changed(true);
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 0
      : 750;
    previousGround = undefined;
    flight = cameraFlight(camera, controls, pose, performance.now(), duration);
    dirty = true;
    return true;
  }
  canvas.addEventListener("dblclick", (event) => {
    if (event.button !== 0 || inspection.placing()) return;
    event.preventDefault();
    const surfaces: T.Object3D[] = [];
    region?.model.traverse((o) => {
      if (o.name === "Terrain") surfaces.push(o);
    });
    world.traverse((o) => {
      if (o.userData.ground) surfaces.push(o);
    });
    if (!region) surfaces.push(ground);
    const hit = pickGround(
      camera,
      canvas,
      event,
      surfaces,
      (x, z) => localHeight(x, z, true) !== undefined,
    );
    if (!hit || !inspect(hit.x, hit.z))
      inspection.message("Double-click open ground in a modelled area.");
  });
  renderer.setAnimationLoop((time) => {
    if (flight && !flight(time)) {
      flight = undefined;
      previousGround = groundHeight(camera.position.x, camera.position.z);
    }
    if (tour && !tour(time)) {
      tour = undefined;
    }
    const animate = running && cars[0].parent === activeRoot;
    if (!dirty && !animate) {
      last = time;
      return;
    }
    dirty = false;
    if (animate) clock += Math.min((time - last) / 1000, 0.1);
    last = time;
    if (animate)
      cars.forEach((car, i) => {
        const s = i % 2 ? 1 : -1;
        car.rotation.set(0, s === 1 ? 0 : Math.PI, 0, "YXZ");
        car.position.set(
          (s * width) / 4,
          0.05,
          s *
            (length / 2 -
              ((clock * 6 + (length * (i + 0.4)) / cars.length) % length)),
        );
        const { x, z } = car.position;
        car.position.y += surface(x, z);
        car.rotation.x =
          s * Math.atan((surface(x, z - 1) - surface(x, z + 1)) / 2);
      });
    renderer.render(scene, camera);
    afterRender?.(canvas);
  });
  function dispose(group: T.Group) {
    group.traverse((m) => {
      if (m instanceof T.InstancedMesh) m.dispose();
      if (m.userData.area && (m instanceof T.Mesh || m instanceof T.LineLoop)) {
        m.geometry.dispose();
        m.material.dispose();
      }
    });

    group.removeFromParent();
  }
  const mounted = new Map<Street, T.Group>();
  let stream: () => void = () => {};
  controls.addEventListener("change", () => {
    dirty = true;
    // Translate the camera and its focus together when panning up a slope.
    if (returning && !flight && previousGround !== undefined) {
      const { x, z } = camera.position;
      if (!region || region.contains(x, z)) {
        const floor = groundHeight(x, z);
        const shift = Math.max(
          floor - previousGround,
          floor + 0.5 - camera.position.y,
        );
        camera.position.y += shift;
        controls.target.y += shift;
        previousGround = floor;
      }
    }
    if (region && !streetView) {
      camera.near = Math.max(0.15, controls.getDistance() / 100);
      camera.updateProjectionMatrix();
    }
    if (
      region &&
      !streetView &&
      region.contains(controls.target.x, controls.target.z)
    ) {
      const h = region.height(controls.target.x, controls.target.z);
      camera.position.y += h - controls.target.y;
      controls.target.y = h;
    }
    stream();
    sun.target.position.copy(controls.target);
    sun.position.copy(controls.target).add(new T.Vector3(45, 70, 25));
    renderer.shadowMap.enabled = controls.getDistance() < 1500;
  });
  return {
    scene,
    camera,
    controls,
    view,
    groundHeight,
    highlightBuilding,
    orbitAround,
    flyToEarthView,
    stopTour() {
      tour = undefined;
    },
    onPickBuilding(
      listener?: (hit: {
        x: number;
        y: number;
        z: number;
        heightMetres: number;
      }) => void,
    ) {
      pickBuildingListener = listener;
    },
    get region() {
      return region;
    },
    // Illustrative lighting for the scenario clock.
    daylight(minutes?: number) {
      const daylight =
        minutes === undefined
          ? 1
          : T.MathUtils.smoothstep(
              Math.sin((minutes / 720 - 0.5) * Math.PI),
              -0.12,
              0.24,
            );
      scene.background = new T.Color(0x172440).lerp(
        new T.Color(0xc7e5ed),
        daylight,
      );
      skyLight.color.set(0x849ae2).lerp(new T.Color(0xfffaff), daylight);
      skyLight.intensity = 0.85 + daylight;
      sun.intensity = 0.22 + 2.03 * daylight;
      dirty = true;
    },
    // Capture before the browser discards the WebGL drawing buffer.
    onFrame(listener?: (canvas:HTMLCanvasElement)=>void){
      afterRender=listener;
      dirty=true;
    },
    invalidate() {
      dirty = true;
    },
    inspect,
    inspectionHeight() {
      if (!returning) return;
      const { x, y, z } = camera.position;
      if (region && !region.contains(x, z)) return;
      return y - groundHeight(x, z);
    },
    back: () => finishInspection(true),
    orient(top: boolean) {
      const inspecting = !!returning;
      finishInspection();
      if (inspecting && region) {
        controls.target.y = groundHeight(controls.target.x, controls.target.z);
      }
      const offset = new T.Vector3(0, 1, top ? 0.0001 : 1.25).setLength(
        inspecting
          ? Math.max(110, controls.getDistance())
          : controls.getDistance(),
      );
      camera.position.copy(controls.target).add(offset);
      controls.update();
    },
    jump(preset: number[]) {
      destination = preset;
      view("orbit");
    },
    toggle() {
      return (running = !running);
    },
    load(
      active: Street | undefined,
      all: Iterable<Street>,
      proposed = false,
      reset = true,
      exaggeration = 1,
      onCoverage?: (visible: Street[]) => void,
      backdrop?: Region,
      preset?: number[],
    ) {
      const layout = active?.layout;
      dirty = true;
      destination = preset;
      region =
        backdrop && (!active || inRegion(backdrop, active))
          ? backdrop
          : undefined;
      if (backdrop) backdrop.model.visible = !!region;
      ground.visible = !region;
      if (!region && !active) throw Error("Missing scene");

      stream = () => {};
      mounted.forEach(dispose);
      mounted.clear();
      localSurfaces.clear();
      world.clear();
      activeRoot.clear();
      activeRoot.rotation.y = 0;
      areaSize = layout?.type === "area" ? frame(layout.bounds) : undefined;
      const base = region?.origin ?? origin(active!);
      const datum = region?.elevation ?? sample(layout!)(0, 0);
      const scale = region ? 1 : layout?.terrain ? exaggeration : 0;
      surface = layout ? relief(layout, datum, scale) : () => 0;
      const centre = active ? placement(base, active) : { x: 0, z: 0 };
      focus.set(centre.x, region?.height(centre.x, centre.z) ?? 0, centre.z);
      terrainMesh = undefined;

      const registry = [...all];
      const localPlaces = region
        ? regionalPlaces(region, registry, active)
        : undefined;
      if (region && localPlaces) region.cutouts(localPlaces);
      const last = new T.Vector3(Infinity, 0, Infinity);
      function update() {
        if (
          (localPlaces && Number.isFinite(last.x)) ||
          last.distanceTo(controls.target) < 150
        )
          return;
        last.copy(controls.target);
        ground.position.set(last.x, -0.08, last.z);
        const visible = localPlaces ?? neighbours(active!, registry, last);
        ground.position.y = Math.min(
          -0.08,
          ...visible.map((s) =>
            s.layout.terrain
              ? (Math.min(...s.layout.terrain.heights) - datum) * scale - 0.25
              : -0.08,
          ),
        );
        const keep = new Set(visible);
        for (const [item, group] of mounted) {
          if (!keep.has(item)) {
            dispose(group);
            localSurfaces.delete(group);
            mounted.delete(item);
          }
        }
        for (const item of visible) {
          if (mounted.has(item)) continue;
          const local = item.layout;

          const root = item === active ? activeRoot : new T.Group();
          const { x, z, stretch, stretchZ } = placement(base, item);
          const bearing = local.type === "area" ? 0 : dimensions(local).bearing;
          const cos = Math.cos(bearing),
            sin = Math.sin(bearing);
          const layer = region;
          const height: Height = layer
            ? (u, v) => {
                if (!local.terrain) return layer.height(x, z);
                const y = layer.height(
                  x + stretch * (cos * u - sin * v),
                  z + stretchZ * (sin * u + cos * v),
                );
                return item === active
                  ? focus.y + (y - focus.y) * exaggeration
                  : y;
              }
            : relief(local, datum, scale);
          if (item === active) surface = height;
          const anchor = new T.Group();
          anchor.position.set(x, 0, z);
          anchor.scale.set(stretch, 1, stretchZ);
          anchor.add(root);
          world.add(anchor);
          mounted.set(item, anchor);
          const bounds = footprint(local);
          localSurfaces.set(anchor, (px, pz, meshOnly) => {
            // Flat street sketches have no separate ground mesh to raycast.
            if (meshOnly && local.type !== "area" && !local.terrain) return;
            const a = (px - x) / stretch,
              b = (pz - z) / stretchZ;
            const u = cos * a + sin * b,
              v = -sin * a + cos * b;
            if (
              Math.abs(u) <= bounds.width / 2 &&
              Math.abs(v) <= bounds.depth / 2
            )
              return height(u, v);
          });
          if (local.type === "area") {
            root.add(
              district(
                proposed && local.proposal
                  ? { ...local, objects: [...local.objects, ...local.proposal] }
                  : local,
                height,
              ),
            );
            if (item === active) {
              length = 0;
              if (proposed) {
                const { width, depth } = frame(local.bounds);
                const border = new T.LineLoop(
                  new T.BufferGeometry().setFromPoints(
                    [
                      [-1, -1],
                      [1, -1],
                      [1, 1],
                      [-1, 1],
                    ].map(
                      ([x, z]) =>
                        new T.Vector3(
                          (x * width) / 2,
                          height((x * width) / 2, (z * depth) / 2) + 0.4,
                          (z * depth) / 2,
                        ),
                    ),
                  ),
                  new T.LineBasicMaterial({
                    color: 0x007453,
                    depthTest: false,
                  }),
                );
                border.userData.area = true;
                border.renderOrder = 5;
                root.add(border);
              }
            }
          } else {
            const dims = dimensions(local);
            root.rotation.y = -dims.bearing;
            root.add(district(local, height));
            if (item === active) {
              length = dims.length;
              width = local.width;
              root.add(...cars);
            }
          }
          if (layer)
            root.traverse((m) => {
              if (m.userData.ground && m instanceof T.Mesh)
                m.material.color.set(0xa6b479);
            });
          if (item === active && local.terrain)
            root.traverse((m) => {
              if (m.userData.ground) terrainMesh = m;
            });
        }

        onCoverage?.(visible);
      }
      if (reset) controls.target.copy(focus);
      update();
      stream = update;
      if (reset) view("orbit");
    },
  };
}
