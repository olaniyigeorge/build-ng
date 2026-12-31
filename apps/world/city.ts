import { validateTile } from "./akure.ts";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { footprint } from "../../packages/world-sdk/terrain.ts";
import { placement } from "../../packages/world-sdk/world.ts";
import {
  geographicPoint,
  type Region,
} from "../../packages/world-sdk/region.ts";
import roads from "../../world/south-west/ondo/akure/akure-south/streets.json" with { type: "json" };
import northRoads from "../../world/south-west/ondo/akure/akure-north/streets.json" with { type: "json" };
import { wayfinding } from "./wayfinding.ts";
import type { viewer } from "../../packages/world-sdk/render.ts";

const models = import.meta.glob<string>(
  "/world/south-west/ondo/akure/akure-*/*.glb",
  { eager: true, import: "default", query: "?url" },
);
const url = models["/world/south-west/ondo/akure/akure-south/city.glb"];
const northUrl = models["/world/south-west/ondo/akure/akure-north/city.glb"];
export const northKey = "akure-north";
export const cityKey = "akure-south";
export const viewKey = (name: string) =>
  name === "City centre" ? cityKey : cityKey + ":" + name;

// Replace the GLB surfaces inside editable scene footprints. Each pair
// transforms a city-space point to a local, normalised rectangle.
function regionFor(
  model: T.Group,
  key: typeof cityKey | typeof northKey,
): Region {
  const { latitude: lat, longitude: lng, elevation } = model.userData;
  const origin = { lat, lng };
  const terrain = model.getObjectByName("Terrain") as T.Mesh;
  terrain.geometry.computeVertexNormals();
  const position = terrain.geometry.getAttribute("position");
  const box = terrain.geometry.boundingBox!;
  validateTile(key, model.userData, box);
  let columns = 1;
  while (
    columns < position.count &&
    position.getZ(columns) === position.getZ(0)
  )
    columns++;
  const rows = position.count / columns;
  const cuts: T.Vector4[] = [];
  const materials: T.MeshLambertMaterial[] = [];
  for (const mesh of model.children) {
    if (!(mesh instanceof T.Mesh)) continue;
    const material = new T.MeshLambertMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      flatShading: mesh !== terrain,
    });
    material.customProgramCacheKey = () => "region-" + cuts.length;
    material.onBeforeCompile = (shader) => {
      if (!cuts.length) return;
      shader.uniforms.cuts = { value: cuts };
      shader.vertexShader =
        "varying vec2 cityXZ;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ncityXZ=position.xz;",
        );
      shader.fragmentShader =
        `varying vec2 cityXZ;
        uniform vec4 cuts[${cuts.length}];\n` +
        shader.fragmentShader.replace(
          "#include <clipping_planes_fragment>",
          `
        #include <clipping_planes_fragment>
        for(int i=0;i<${cuts.length};i+=2){
          vec2 p=cityXZ-cuts[i].xy;
          if(abs(dot(p,cuts[i+1].xy))<cuts[i].z && abs(dot(p,cuts[i+1].zw))<cuts[i].w) discard;
        }`,
        );
    };
    materials.push(material);
    mesh.material = material;
    mesh.receiveShadow = true;
  }
  return {
    model,
    origin,
    elevation,
    width: box.max.x - box.min.x,
    depth: box.max.z - box.min.z,
    contains: (x, z) =>
      x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z,
    height(x, z) {
      const u =
        T.MathUtils.clamp((x - box.min.x) / (box.max.x - box.min.x), 0, 1) *
        (columns - 1);
      const v =
        T.MathUtils.clamp((box.max.z - z) / (box.max.z - box.min.z), 0, 1) *
        (rows - 1);
      const a = Math.min(columns - 2, Math.floor(u)),
        b = Math.min(rows - 2, Math.floor(v));
      const i = b * columns + a;
      const p = u - a,
        q = v - b;
      const y = (n: number) => position.getY(i + n);
      return p + q <= 1
        ? y(0) * (1 - p - q) + y(1) * p + y(columns) * q
        : y(columns + 1) * (p + q - 1) + y(1) * (1 - q) + y(columns) * (1 - p);
    },
    cutouts(items) {
      const old = cuts.length;
      cuts.length = 0;
      for (const item of items) {
        const { x, z, stretch, stretchZ } = placement(origin, item);
        const { width, depth, bearing } = footprint(item.layout);
        const c = Math.cos(bearing),
          s = Math.sin(bearing);
        cuts.push(
          new T.Vector4(x, z, width / 2, depth / 2),
          new T.Vector4(c / stretch, s / stretchZ, -s / stretch, c / stretchZ),
        );
      }
      if (old !== cuts.length)
        for (const material of materials) material.needsUpdate = true;
    },
  };
}

export async function connectCity(
  world: ReturnType<typeof viewer>,
  visit: (key: string) => void,
) {
  if (!url) return;
  const loader = new GLTFLoader();
  const [{ scene: south }, extension] = await Promise.all([
    loader.loadAsync(url),
    northUrl
      ? loader.loadAsync(northUrl).catch((e) => {
          console.warn("Akure North unavailable", e);
          return undefined;
        })
      : undefined,
  ]);
  let north = extension?.scene;
  const tiles = [regionFor(south, cityKey)];
  const model = new T.Group();
  model.add(south);
  const lines: Record<string, number[][]> = { ...roads };
  const landmarks = { ...south.userData.landmarks };
  let buildings = south.userData.buildings;
  if (north) {
    try {
      tiles.push(regionFor(north, northKey));
    } catch (error) {
      console.warn(error);
      north = undefined;
    }
  }
  if (north) {
    model.add(north);
    Object.assign(landmarks, north.userData.landmarks);
    buildings += north.userData.buildings;
    for (const [name, edges] of Object.entries(northRoads)) {
      lines[name] = [...(lines[name] ?? []), ...edges];
    }
  }
  const bounds = new T.Box3().setFromObject(model);
  const centre = bounds.getCenter(new T.Vector3());
  // Both tiles use South's local frame. South owns the overlapping rectangle.
  const region: Region = {
    ...tiles[0],
    model,
    width: bounds.max.x - bounds.min.x,
    depth: bounds.max.z - bounds.min.z,
    contains: (x, z) => tiles.some((t) => t.contains(x, z)),
    height: (x, z) =>
      (tiles.find((t) => t.contains(x, z)) ?? tiles[0]).height(x, z),
    cutouts: (items) => tiles.forEach((t) => t.cutouts(items)),
  };
  model.visible = false;
  world.scene.add(model);
  const views = new Map<string, number[]>([
    ["City centre", [...landmarks["Akure Central Mosque"], 640]],
    ["Full extent", [centre.x, region.height(centre.x, centre.z), centre.z, 0]],
    ...Object.entries(landmarks as Record<string, number[]>).map(
      ([name, p]): [string, number[]] => [name, [...p, 170]],
    ),
  ]);
  if (north) {
    // Focus the populated northern strip, not the rural centre of the image.
    const x = 5880,
      z = -7160;
    views.set("Akure North", [x, region.height(x, z), z, 780]);
  }
  const panel = document.querySelector("section")!;
  const select = document.querySelector<HTMLSelectElement>("#places")!;
  const group = document.createElement("optgroup");
  group.label = "Akure";
  for (const name of views.keys())
    group.append(
      new Option(
        name === "City centre" ? "Akure South · City centre" : name,
        viewKey(name),
      ),
    );
  select.prepend(group);
  const guide = wayfinding(
    panel,
    world.camera,
    world.scene,
    region.height,
    visit,
    viewKey,
    lines,
  );
  for (const [name, view] of guide.views) views.set(name, view);

  const points = new Map(
    [...views].map(([name, [x, , z]]) => [
      viewKey(name),
      {
        name: name === "City centre" ? "Akure South · City centre" : name,
        point: geographicPoint(region.origin, x, z),
        lines: lines[name]?.map(([ax, az, bx, bz]) => [
          geographicPoint(region.origin, ax, az),
          geographicPoint(region.origin, bx, bz),
        ]),
      },
    ]),
  );
  function update() {
    world.camera.updateMatrixWorld();
    guide.setVisible(world.region === region);
    if (world.region === region)
      guide.update(world.controls.target, world.controls.getAzimuthalAngle());
  }
  world.controls.addEventListener("change", update);
  new ResizeObserver(update).observe(document.getElementById("scenePanel")!);
  window.addEventListener("resize", update);
  return {
    region,
    points,
    isNorth(name: string) {
      const view = views.get(name);
      return (
        !!north &&
        !!view &&
        name !== "Full extent" &&
        !tiles[0].contains(view[0], view[2])
      );
    },
    views,
    buildings,
    focus: () =>
      geographicPoint(
        region.origin,
        world.controls.target.x,
        world.controls.target.z,
      ),
    select(name: string) {
      guide.highlight(name);
      world.invalidate();
      update();
    },
  };
}
