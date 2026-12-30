import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { footprint } from "../../packages/world-sdk/terrain.ts";
import { placement } from "../../packages/world-sdk/world.ts";
import {
  geographicPoint,
  type Region,
} from "../../packages/world-sdk/region.ts";
import roads from "../../world/south-west/ondo/akure/akure-south/streets.json" with { type: "json" };
import { wayfinding } from "./wayfinding.ts";
import type { viewer } from "../../packages/world-sdk/render.ts";

const models = import.meta.glob<string>(
  "/world/south-west/ondo/akure/akure-south/*.glb",
  { eager: true, import: "default", query: "?url" },
);
const url = models["/world/south-west/ondo/akure/akure-south/city.glb"];
export const cityKey = "akure-south";
export const viewKey = (name: string) =>
  name === "City centre" ? cityKey : cityKey + ":" + name;

// Replace the GLB surfaces inside editable scene footprints. Each pair
// transforms a city-space point to a local, normalised rectangle.
function regionFor(model: T.Group): Region {
  const { latitude: lat, longitude: lng, elevation } = model.userData;
  const origin = { lat, lng };
  const terrain = model.getObjectByName("Terrain") as T.Mesh;
  terrain.geometry.computeVertexNormals();
  const position = terrain.geometry.getAttribute("position");
  const box = terrain.geometry.boundingBox!;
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
        const { x, z, stretch } = placement(origin, item);
        const { width, depth, bearing } = footprint(item.layout);
        const c = Math.cos(bearing),
          s = Math.sin(bearing);
        cuts.push(
          new T.Vector4(x, z, width / 2, depth / 2),
          new T.Vector4(c / stretch, s, -s / stretch, c),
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
  const { scene: model } = await new GLTFLoader().loadAsync(url);
  const region = regionFor(model);
  model.visible = false;
  world.scene.add(model);
  const { landmarks, buildings } = model.userData;
  const views = new Map<string, number[]>([
    ["City centre", [...landmarks["Akure Central Mosque"], 640]],
    ["Full extent", [-372, 0, -76, 0]],
    ...Object.entries(landmarks as Record<string, number[]>).map(
      ([name, p]): [string, number[]] => [name, [...p, 170]],
    ),
  ]);
  const panel = document.querySelector("section")!;
  const select = document.querySelector<HTMLSelectElement>("#places")!;
  const group = document.createElement("optgroup");
  group.label = "Akure South";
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
  );
  for (const [name, view] of guide.views) views.set(name, view);
  const lines: Record<string, number[][]> = roads;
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
