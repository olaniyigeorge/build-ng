import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
const modelPath = "/world/south-west/ondo/akure/akure-south/city.glb";
const models = import.meta.glob<string>(
  "/world/south-west/ondo/akure/akure-south/*.glb",
  { eager: true, import: "default", query: "?url" },
);

export async function openCity() {
  document.title = "Akure South · BuildNG";
  const actions = document.querySelector(".worldActions")!;
  const back = document.createElement("button");
  back.textContent = "Back to studio";
  back.onclick = () => location.assign(location.pathname);
  actions.replaceChildren(back);
  const panel = document.querySelector("section")!;
  panel.className = "cityPanel";
  panel.innerHTML = `
    <small>Ondo · Nigeria</small><h1>Akure South</h1>
    <div role="status">Loading city…</div>
    <select aria-label="Fly to" hidden></select>
    <details><summary>About the model</summary>
    <p>BlenderGIS · SRTM terrain. Heights, roof forms, colours and road widths are approximate.</p>
    </details>
    <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors · ODbL</a>`;
  const nav = document.querySelector("nav")!;
  nav.replaceChildren();
  const canvas = document.querySelector("canvas")!;
  canvas.setAttribute("aria-label", "Interactive 3D model of Akure South");
  const status = panel.querySelector("div")!;
  const url = models[modelPath];
  if (!url) {
    status.textContent =
      "City model missing. Add " + modelPath.slice(1) + " and rebuild. See blender/README.md.";
    return;
  }
  const { scene: model } = await new GLTFLoader().loadAsync(url, (event) => {
    if (event.total)
      status.textContent = `Loading city · ${Math.round((100 * event.loaded) / event.total)}%`;
  });
  const { buildings, landmarks, width, depth } = model.userData;
  status.textContent = `${buildings.toLocaleString("en")} buildings · ${(width / 1000).toFixed(1)} × ${(depth / 1000).toFixed(1)} km`;
  const scene = new T.Scene();
  scene.background = new T.Color(0xd8ebe9);
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const sun = new T.DirectionalLight(0xfff1d8, 2.15);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -550,
    right: 550,
    top: 550,
    bottom: -550,
    far: 3000,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.35;
  const terrain = model.getObjectByName("Terrain") as T.Mesh;
  terrain.geometry.computeVertexNormals();
  for (const mesh of model.children) {
    if (!(mesh instanceof T.Mesh)) continue;
    mesh.material = new T.MeshLambertMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      flatShading: mesh !== terrain,
    });
    mesh.receiveShadow = true;
    mesh.castShadow = mesh.name === "Buildings";
  }
  scene.add(
    model,
    sun,
    sun.target,
    new T.HemisphereLight(0xf4faff, 0xf0dfc9, 1.55),
  );
  const camera = new T.PerspectiveCamera(48, 1, 1, 60000);
  const controls = new OrbitControls(camera, canvas);
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 25;
  controls.maxDistance = 40000;
  controls.zoomToCursor = true;
  const select = panel.querySelector("select")!;
  const views = new Map<string, number[]>([
    ["City centre", [...landmarks["Akure Central Mosque"], 640]],
    ["Full extent", [-372, 0, -76, 0]],
    ...Object.entries(landmarks as Record<string, number[]>).map(
      ([name, point]): [string, number[]] => [name, [...point, 170]],
    ),
  ]);
  for (const key of views.keys()) select.add(new Option(key, key));
  select.hidden = false;
  const initialView = new URLSearchParams(location.search).get("view");
  if (initialView && views.has(initialView)) select.value = initialView;
  function jump() {
    const [x, y, z, distance] = views.get(select.value)!;
    controls.target.set(x, y, z);
    const fit = Math.max(depth, width / camera.aspect) * 1.22;
    camera.position.set(
      x,
      y + (distance || fit),
      z + (distance ? distance * 1.25 : 0.1),
    );
    controls.update();
  }
  select.onchange = () => {
    const link = new URL(location.href);
    link.searchParams.set("view", select.value);
    history.replaceState(null, "", link);
    jump();
  };
  // Render only on interaction. Sample the regular height grid under the target
  // so that orbiting after a long pan stays near the local ground.
  const position = terrain.geometry.getAttribute("position");
  const box = terrain.geometry.boundingBox!;
  let columns = 1;
  while (
    columns < position.count &&
    position.getZ(columns) === position.getZ(0)
  )
    columns++;
  const rows = position.count / columns;
  function draw() {
    const target = controls.target;
    target.clamp(box.min, box.max);
    const u =
      ((target.x - box.min.x) / (box.max.x - box.min.x)) * (columns - 1);
    const v = ((box.max.z - target.z) / (box.max.z - box.min.z)) * (rows - 1);
    const a = Math.min(columns - 2, Math.floor(u)),
      b = Math.min(rows - 2, Math.floor(v));
    const index = b * columns + a;
    const line = (i: number) =>
      T.MathUtils.lerp(position.getY(i), position.getY(i + 1), u - a);
    const h = T.MathUtils.lerp(line(index), line(index + columns), v - b);
    camera.position.y += h - target.y;
    target.y = h;
    sun.position.copy(target).add(new T.Vector3(-600, 950, 380));
    sun.target.position.copy(target);
    renderer.shadowMap.enabled = controls.getDistance() < 1800;
    renderer.render(scene, camera);
  }
  controls.addEventListener("change", draw);
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    draw();
  }
  window.addEventListener("resize", resize);
  camera.position.set(0, 600, 800);
  resize();
  jump();
  for (const name of ["Orbit", "Top view", "Reset"]) {
    const button = document.createElement("button");
    button.textContent = name;
    button.onclick = () => {
      if (name === "Reset") return jump();
      const d = controls.getDistance();
      camera.position
        .copy(controls.target)
        .add(
          new T.Vector3(0, 1, name === "Orbit" ? 1.25 : 0.0001).setLength(d),
        );
      controls.update();
    };
    nav.append(button);
  }
}
