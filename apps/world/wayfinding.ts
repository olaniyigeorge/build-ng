import * as T from "three";
import data from "../../world/south-west/ondo/akure/akure-south/streets.json" with { type: "json" };
import {
  junctions,
  nearestPoint,
  streetCentre,
  type Streets,
} from "./streets.ts";

export function wayfinding(
  panel: HTMLElement,
  camera: T.PerspectiveCamera,
  scene: T.Scene,
  height: (x: number, z: number) => number,
  visit: (name: string) => void,
  keyFor: (name: string) => string = (name) => name,
  streets: Streets = data,
) {
  const crossings = junctions(streets);
  const names = Object.keys(streets).sort();
  const select = panel.querySelector("select")!;
  const search = document.createElement("div");
  search.className = "streetSearch";
  search.innerHTML = `<input type="search" placeholder="Find a place or street" aria-label="Find a street or landmark" autocomplete="off">
    <div class="streetResults" hidden></div>`;
  select.before(search);
  const input = search.querySelector("input")!;
  const results = search.querySelector("div")!;
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  function filter() {
    const q = normalize(input.value);
    results.hidden = !q;
    results.replaceChildren();
    if (!q) return;
    const matches = Array.from(select.options)
      .filter((n) => normalize(n.text).includes(q))
      .sort(
        (a, b) => normalize(a.text).indexOf(q) - normalize(b.text).indexOf(q),
      );
    if (!matches.length) results.textContent = "No mapped matches";
    for (const option of matches) {
      const button = document.createElement("button");
      button.textContent = option.text;
      button.onmousedown = (e) => e.preventDefault();
      button.onclick = () => {
        results.hidden = true;
        input.value = "";
        input.blur();
        visit(option.value);
      };
      results.append(button);
    }
  }
  input.oninput = filter;
  input.onfocus = filter;
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !results.hidden)
      results.querySelector("button")?.click();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      results.querySelector("button")?.focus();
    }
    if (e.key === "Escape") results.hidden = true;
  };
  search.addEventListener("focusout", (e) => {
    if (!search.contains(e.relatedTarget as Node)) results.hidden = true;
  });
  const info = document.createElement("div");
  info.className = "streetInfo";
  info.innerHTML = `<small>Nearest named road</small><div></div>`;
  select.after(info);
  const readout = info.querySelector("div")!;
  const compass = document.createElement("div");
  compass.className = "cityCompass";
  compass.title = "North";
  compass.innerHTML = "<span>N</span>";
  const pins = document.createElement("div");
  pins.className = "streetPins";
  const centre = document.createElement("div");
  centre.className = "cityCrosshair";
  document.body.append(pins, centre, compass);
  const toggle = document.createElement("button");
  toggle.textContent = "Signs";
  toggle.setAttribute("aria-pressed", "true");
  toggle.onclick = () => {
    pins.hidden = !pins.hidden;
    toggle.setAttribute("aria-pressed", String(!pins.hidden));
  };
  document.querySelector("nav")!.append(toggle);
  const signs = new Map<string, HTMLDivElement>();
  function sign(labels: string[]) {
    const key = labels.join("\n");
    let el = signs.get(key);
    if (!el) {
      el = document.createElement("div");
      el.className = "streetSign";
      for (const label of labels) {
        const button = document.createElement("button");
        button.textContent = label;
        button.onclick = () => visit(keyFor(label));
        el.append(button);
      }
      pins.append(el);
      signs.set(key, el);
    }
    return el;
  }
  let selected = "";
  const marker = new T.Mesh(
    new T.BufferGeometry(),
    new T.MeshBasicMaterial({
      color: 0xffc340,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  scene.add(marker);
  function highlight(name: string) {
    if (selected === name) return;
    selected = name;
    marker.visible = Object.hasOwn(streets, name);
    marker.geometry.dispose();
    marker.geometry = new T.BufferGeometry();
    if (!marker.visible) return;
    const coords: number[] = [];
    for (const [ax, az, bx, bz] of streets[name]) {
      const d = Math.hypot(bx - ax, bz - az),
        steps = Math.ceil(d / 5);
      const dx = (bx - ax) / d,
        dz = (bz - az) / d;
      for (let i = 0; i < steps; i++) {
        for (const [end, side] of [
          [0, -1],
          [0, 1],
          [1, 1],
          [1, 1],
          [1, -1],
          [0, -1],
        ]) {
          const t = ((i + end) * d) / steps;
          const x = ax + dx * t + dz * side,
            z = az + dz * t - dx * side;
          coords.push(x, height(x, z) + 0.65, z);
        }
      }
    }
    marker.geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute(coords, 3),
    );
  }
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = "650 13px system-ui";
  const widths = new Map(
    names.map((n) => [n, Math.ceil(measure.measureText(n).width) + 28]),
  );
  const footer = document.querySelector("footer")!;
  const visible = new Set<HTMLDivElement>();
  function update(target: T.Vector3, azimuth: number) {
    compass.style.transform = "rotate(" + azimuth + "rad)";
    const nearby = names
      .map((name) => ({ ...nearestPoint(streets[name], target), name }))
      .sort((a, b) => a.distance - b.distance);
    const nearest = nearby[0];
    const d = nearest.distance;
    const distance =
      d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(1) + " km";
    const text = nearest.name + " · " + distance;
    if (readout.textContent !== text) readout.textContent = text;
    const reserved = [
      (panel.closest("#scenePanel") ?? panel).getBoundingClientRect(),
      compass.getBoundingClientRect(),
      footer.getBoundingClientRect(),
    ];
    const used = new Set<string>();
    const next = new Set<HTMLDivElement>();
    const limit = innerWidth < 640 ? 5 : 12;
    const range = camera.position.distanceTo(target);
    function place(x: number, z: number, labels: string[]) {
      if (next.size >= limit || labels.some((n) => used.has(n))) return;
      const p = new T.Vector3(x, height(x, z) + 1, z).project(camera);
      if (!Number.isFinite(p.z) || Math.abs(p.z) > 1) return;
      const sx = Math.round(((p.x + 1) * innerWidth) / 2),
        sy = Math.round(((1 - p.y) * innerHeight) / 2);
      const w = Math.max(...labels.map((n) => widths.get(n)!));
      const rect = new DOMRect(
        sx - w / 2,
        sy - 22 - 27 * labels.length,
        w,
        22 + 27 * labels.length,
      );
      if (
        rect.top < 75 ||
        rect.left < 6 ||
        rect.right > innerWidth - 6 ||
        sy > innerHeight - 12 ||
        reserved.some(
          (r) =>
            r.left < rect.right + 10 &&
            r.right > rect.left - 10 &&
            r.top < rect.bottom + 6 &&
            r.bottom > rect.top - 6,
        )
      )
        return;
      reserved.push(rect);
      const el = sign(labels);
      el.style.left = sx + "px";
      el.style.top = sy + "px";
      el.classList.toggle("chosen", labels.includes(selected));
      el.hidden = false;
      next.add(el);
      labels.forEach((n) => used.add(n));
    }
    const priority = nearby.find((n) => n.name === selected);
    if (priority) place(priority.x, priority.z, [selected]);
    if (range < 2400) {
      for (const node of crossings) {
        if (Math.hypot(node.x - target.x, node.z - target.z) < range * 0.65)
          place(node.x, node.z, node.names);
      }
    }
    for (const road of nearby) {
      place(road.x, road.z, [road.name]);
      if (next.size >= limit) break;
    }
    for (const el of visible) if (!next.has(el)) el.hidden = true;
    visible.clear();
    next.forEach((el) => visible.add(el));
  }
  const group = document.createElement("optgroup");
  group.label = "Streets";
  select.append(group);
  const views = new Map<string, number[]>();
  for (const name of names) {
    const { x, z } = streetCentre(streets[name]);
    views.set(name, [x, height(x, z), z, 200]);
    group.append(new Option(name, keyFor(name)));
  }
  return {
    update,
    highlight,
    views,
    setVisible(enabled: boolean) {
      for (const node of [info, toggle, centre, compass])
        node.hidden = !enabled;
      pins.hidden = !enabled || toggle.getAttribute("aria-pressed") !== "true";
      marker.visible = enabled && Object.hasOwn(streets, selected);
    },
  };
}
