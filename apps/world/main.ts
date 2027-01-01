import { takeMeTo } from "./search.ts";
import { references } from "./references.ts";
import { journeyController } from "./journey-ui.ts";
import { propertyInspector } from "./property-ui.ts";
import {
  geographicPoint,
  project,
} from "../../packages/world-sdk/coordinates.ts";
import { coordinatePanel } from "./coordinates.ts";
import { tileNames, type TileKey } from "./akure.ts";
import { connectCity, cityKey, viewKey } from "./city.ts";
import { autoTerrain } from "./auto-terrain.ts";
import {
  attachTerrain,
  sample,
  terrainStats,
} from "../../packages/world-sdk/terrain.ts";
import { atlas } from "./atlas.ts";
import {
  origin,
  overlaps,
  addition,
  replaceBaseline,
} from "../../packages/world-sdk/world.ts";
import type { Point } from "../../packages/world-sdk/places.ts";
import "leaflet/dist/leaflet.css";
import { picker } from "./picker.ts";
import { strToU8, zipSync } from "fflate";
import {
  check,
  dimensions,
  draft,
  kinds,
  zones,
  type Layout,
  type Place,
  type Street,
  type Feature,
} from "../../packages/world-sdk/places.ts";
import { readLocation } from "../../packages/world-sdk/location.ts";
import { viewer } from "../../packages/world-sdk/render.ts";

const el = (id: string) => document.getElementById(id)!;
const select = (id: string) => el(id) as HTMLSelectElement;
const places = select("places"),
  kind = select("kind"),
  panel = el("tools");
const dialog = document.querySelector("dialog")!,
  form = document.querySelector("form")!;
const output = document.querySelector("output")!;
const streets = new Map<string, Street>();
const prefix = "buildng:draft:";
let active: Street;
let timer = 0;
function message(text: string) {
  clearTimeout(timer);
  output.textContent = text;
  timer = window.setTimeout(() => (output.textContent = ""), 5000);
}
function register(key: string, street: Street) {
  check(street);
  const p = street.place;
  streets.set(key, street);
  places.add(
    new Option(
      p.name +
        (key.startsWith(prefix)
          ? " · Local"
          : p.id.endsWith("/market-street-demo")
            ? " · Demo"
            : p.verification.level === "draft"
              ? " · Draft"
              : ""),
      key,
    ),
  );
}

async function checkAccess() {
  const response = await fetch("/access/session", { cache: "no-store" });
  if (!response.ok) throw Error("Session check unavailable");
  const { role } = await response.json();
  if (role !== "paid" && role !== "admin") {
    location.reload();
    return false;
  }
  el("accountRole").textContent = role === "admin" ? "Admin" : "Member";
  return true;
}

async function start() {
  if (!(await checkAccess())) return;
  el("signOut").onclick = async () => {
    try {
      const response = await fetch("/access/logout", { method: "POST" });
      if (response.status === 204) return location.reload();
    } catch {}
    message("Could not sign out. Please retry.");
  };
  const refreshAccess = () =>
    checkAccess().catch(() => message("Unable to check your session."));
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) refreshAccess();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshAccess();
  });
  window.setInterval(refreshAccess, 30000);
  const manifests = import.meta.glob<Place>("/world/*/*/*/*/place.json", {
    eager: true,
    import: "default",
  });
  const layouts = import.meta.glob<Layout>("/world/*/*/*/*/base/layout.json", {
    eager: true,
    import: "default",
  });
  for (const [path, place] of Object.entries(manifests)) {
    const layout = layouts[path.replace("place.json", "base/layout.json")];
    if (!layout) continue;
    try {
      if (path !== "/world/" + place.id + "/place.json")
        throw Error("Place ID must match folder.");
      register(place.id, { place, layout });
    } catch (e) {
      message(path + " " + e);
    }
  }
  for (const [key, item] of streets) {
    const saved = localStorage.getItem("buildng:revision:" + key);
    if (!saved || item.layout.type !== "area") continue;
    try {
      const revision: Street = JSON.parse(saved);
      check(revision);
      if (revision.layout.type !== "area" || revision.place.id !== key)
        continue;
      replaceBaseline(item.layout, revision.layout);
      if (!revision.layout.terrain && item.layout.terrain)
        attachTerrain(revision, item.layout.terrain);
      streets.set(key, revision);
    } catch {
      message("Ignored incompatible local revision for " + item.place.name);
    }
  }
  for (const key of Object.keys(localStorage).filter((k) =>
    k.startsWith(prefix),
  )) {
    try {
      register(key, JSON.parse(localStorage.getItem(key)!));
    } catch {
      message("Could not read saved draft " + key);
    }
  }
  let cityView = "";
  let proposed = false;
  const back = el("inspectBack"),
    eyeLevel = el("eyeLevel");
  let previousMode = "orbit";
  const world = viewer(
    document.querySelector("canvas")!,
    (along, offset) => {
      if (cityView) return;
      const { layout } = active;
      if (layout.type === "area") {
        if (!proposed || !select("addition").value) return;
        try {
          const obj = addition(
            layout,
            select("addition").value,
            offset,
            -along,
          );
          (layout.proposal ??= []).push(obj);
          save();
        } catch (e) {
          message(String(e));
        }
        return;
      }
      if (panel.hidden || !kind.value) return;
      if (
        along < 0 ||
        along > dimensions(layout).length ||
        Math.abs(offset) > 60
      ) {
        message("Tap between the endpoints, within 60 m of the centre line.");
        return;
      }
      layout.features.push({
        kind: kind.value as Feature["kind"],
        along: Math.floor(along * 10) / 10,
        offset: Math.round(offset * 10) / 10,
      });
      save();
    },
    {
      placing: () =>
        !!active &&
        !cityView &&
        (active.layout.type === "area"
          ? proposed && !!select("addition").value
          : !panel.hidden && !!kind.value),
      changed: (inspecting) => {
        if (inspecting && back.hidden) {
          previousMode =
            document.querySelector<HTMLElement>(
              '[data-mode][aria-pressed="true"]',
            )?.dataset.mode ?? "orbit";
        }
        back.hidden = !inspecting;
        eyeLevel.hidden = !inspecting;
        el("inputHint").hidden = inspecting;
        highlight(inspecting ? "inspect" : previousMode);
      },
      message,
    },
  );
  back.onclick = world.back;
  window.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      !back.hidden &&
      !document.querySelector("dialog[open]") &&
      !(event.target instanceof HTMLInputElement)
    )
      world.back();
  });
  output.textContent = "Loading world…";
  document.querySelector(".worldActions")!.setAttribute("inert", "");
  const city = await connectCity(world, (key) => show(key)).catch((error) => {
    console.warn(error);
    return undefined;
  });
  world.controls.addEventListener("change", () => {
    if (back.hidden) return;
    const height = world.inspectionHeight();
    const { x, z } = world.camera.position;
    const area =
      world.region && city && world.region.contains(x, z)
        ? tileNames[city.tileAt(x, z)] + " · "
        : "";
    eyeLevel.textContent =
      height === undefined
        ? "Outside terrain"
        : area + height.toFixed(1) + " m above ground";
  });
  const coordinates = coordinatePanel(
    el("coordinates") as HTMLDetailsElement,
    world.controls.target,
  );
  world.controls.addEventListener("change", coordinates.update);
  document.querySelector(".worldActions")!.removeAttribute("inert");
  async function loadGrid(street: Street, signal: AbortSignal) {
    const { elevationGrid } =
      await import("../../packages/world-sdk/elevation.ts");
    signal.throwIfAborted();
    return elevationGrid(street.layout, signal);
  }
  let queued = false;
  const terrain = autoTerrain(
    localStorage,
    (street) => loadGrid(street, new AbortController().signal),
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        render();
      });
    },
  );
  window.addEventListener("online", () => terrain.retry());
  async function optionalElevation(street: Street, signal: AbortSignal) {
    try {
      attachTerrain(street, await loadGrid(street, signal));
    } catch (e) {
      signal.throwIfAborted();
      console.warn("Terrain unavailable", e);
    }
  }
  function terrainPanel() {
    const layout = active.layout,
      stats = terrainStats(layout);
    el("layers").hidden = layout.type !== "area";
    el("terrainInfo").hidden = !stats;
    el("loadHeight").hidden =
      !!stats || active.place.id.endsWith("/market-street-demo");
    if (!stats) {
      const btn = el("loadHeight") as HTMLButtonElement;
      btn.disabled = !terrain.failed(active);
      btn.textContent = btn.disabled
        ? "Loading terrain…"
        : "Terrain unavailable · Retry";
      return;
    }
    const { min, max, grade, depth } = stats;
    el("range").textContent = min.toFixed(1) + "–" + max.toFixed(1) + " m";
    const elevation = sample(layout);
    const h = Array.from({ length: 61 }, (_, i) =>
      elevation(0, (0.5 - i / 60) * depth),
    );
    const path = h
      .map(
        (y, i) =>
          (i ? "L" : "M") +
          i * 4 +
          " " +
          (44 - (40 * (y - min)) / Math.max(0.1, max - min)),
      )
      .join(" ");
    el("trace").setAttribute("d", path);
    el("fillProfile").setAttribute("d", path + " L240 48 L0 48 Z");
    el("grade").textContent =
      (layout.type === "area" ? "Centre S → N" : "Road A → B") +
      " · " +
      Math.round(depth) +
      " m · " +
      (grade > 0 ? "+" : "") +
      grade.toFixed(1) +
      "% avg.";
  }
  select("relief").onchange = () => render(true);
  el("loadHeight").onclick = () => {
    terrain.retry([active]);
    terrainPanel();
  };
  function render(reset = false) {
    if (!cityView) terrainPanel();
    world.load(
      cityView ? undefined : active,
      streets.values(),
      proposed,
      reset,
      cityView ? 1 : Number(select("relief").value),
      (visible) => {
        terrain.show(visible);
        if (cityView) return;
        const count = visible.length,
          osm = visible.some((s) => s.layout.type === "area");
        el("credit").hidden = !osm && !world.region;
        el("nearby").textContent =
          count + " " + (count === 1 ? "place" : "places") + " loaded";
        if (active.layout.type === "area")
          el("nearby").textContent +=
            " · " +
            (active.layout.importedAt?.slice(0, 10) ?? "Undated import");
      },
      city?.region,
      city?.views.get(cityView),
    );
    city?.select(cityView);
    if (cityView) return;
    el("baseline").setAttribute("aria-pressed", String(!proposed));
    el("proposal").setAttribute("aria-pressed", String(proposed));
    el("planEdit").hidden = !proposed;
    if (active.layout.type === "area") {
      el("undoPlan").toggleAttribute(
        "disabled",
        !active.layout.proposal?.length,
      );
    }
  }
  function save(redraw = true) {
    if (redraw) render();
    tools();
    try {
      const storageKey = places.value.startsWith(prefix)
        ? places.value
        : "buildng:revision:" + places.value;
      localStorage.setItem(storageKey, JSON.stringify(active));
      return true;
    } catch {
      message("Browser storage full. Export a ZIP before leaving.");
      return false;
    }
  }
  function tools() {
    document.body.classList.remove("placing");
    if (active.layout.type === "area") return;
    el("undo").toggleAttribute("disabled", !active.layout.features.length);
    el("tip").textContent =
      active.layout.features.length +
      " objects · " +
      (kind.value ? "Tap the ground to add." : "Select an object to add.");
    document.body.classList.toggle("placing", !panel.hidden && !!kind.value);
  }
  function show(key: string, editing = false) {
    if (!streets.has(key) && !city?.points.has(key)) return;
    const alreadyInCity = !!cityView;
    places.value = key;
    cityView =
      key === cityKey
        ? "City centre"
        : city?.points.has(key)
          ? key.slice(cityKey.length + 1)
          : "";
    const link = new URL(location.href);
    const tile = city?.tileFor(cityView) ?? cityKey;
    link.searchParams.set("place", cityView ? tile : key);
    if (cityView) link.searchParams.set("view", cityView);
    else link.searchParams.delete("view");
    history.replaceState(null, "", link);
    document.title = places.selectedOptions[0].text + " · BuildNG";
    el("editorControls").hidden = !!cityView;
    el("resetView").hidden = !cityView;
    proposed = false;
    if (cityView && city) {
      panel.hidden = true;
      document.body.classList.remove("placing");
      el("status").textContent =
        (cityView === "Full extent" ? "Akure" : tileNames[tile]) + " · Ondo";
      el("location").textContent =
        city.buildings.toLocaleString("en") +
        " buildings across Akure · SRTM terrain";
      el("nearby").textContent =
        tile === "akure-southwest" || tile === "akure-oda"
          ? "Provisional · OpenStreetMap and SRTM. Awaiting local photos."
          : city.points.get(key)?.osm
            ? "OpenStreetMap pin · Position and surroundings are approximate."
            : "BlenderGIS · Dimensions and road names are approximate.";
      el("credit").hidden = false;
      el("traffic").hidden = true;
      document.querySelector<HTMLButtonElement>(
        '[data-mode="street"]',
      )!.hidden = true;
      if (alreadyInCity) {
        world.jump(city.views.get(cityView)!);
        city.select(cityView);
      } else render(true);
      coordinates.select(
        city.points.get(key)!.point,
        city.region.origin,
        city.region,
      );
      highlight("orbit");
      return;
    }
    active = streets.get(key)!;
    const { place: p, layout } = active;
    const local = key.startsWith(prefix);
    el("status").textContent =
      (local
        ? "Local · "
        : p.id.endsWith("market-street-demo")
          ? "Fictional demo · "
          : "") + p.verification.level;
    const area = layout.type === "area";
    el("traffic").hidden = area;
    document.querySelector<HTMLButtonElement>('[data-mode="street"]')!.hidden =
      area;
    el("credit").hidden = !area;
    el("location").textContent = area
      ? p.city +
        ", " +
        p.state +
        " · " +
        layout.objects.length +
        " map features"
      : p.city +
        ", " +
        p.state +
        "  ·  " +
        Math.round(dimensions(layout).length) +
        " m  ·  " +
        layout.width +
        " m wide";
    el("notes").textContent = [
      p.verification.notes,
      p.osm?.attribution,
      area
        ? "Teal markers show mapped points of interest. Dimensions may be estimated."
        : "Traffic is illustrative.",
    ]
      .filter(Boolean)
      .join(" ");
    el("edit").textContent = local ? "Edit scene" : "Edit a copy";
    el("edit").hidden = editing || area;
    panel.hidden = !editing || area;
    kind.value = "";
    tools();
    proposed = false;
    select("addition").value = "";
    render(true);
    coordinates.select(
      p.anchor,
      world.region?.origin ?? origin(active),
      world.region,
    );
    highlight("orbit");
  }
  function create(street: Street) {
    const key = prefix + crypto.randomUUID();
    register(key, street);
    show(key, true);
    return save(false);
  }
  for (const k of kinds)
    kind.add(new Option(k[0].toUpperCase() + k.slice(1), k));
  for (const z of zones)
    (form.elements.namedItem("zone") as HTMLSelectElement).add(
      new Option(z, z),
    );
  takeMeTo(places, (key) => {
    const point =
      city?.points.get(key)?.point ?? streets.get(key)?.place.anchor;
    if (!point) return;
    const before = world.region;
    const from = {
      position: world.camera.position.clone(),
      target: world.controls.target.clone(),
    };
    show(key);
    const { x, z } = project(point, world.region?.origin ?? origin(active));
    const flyFrom = before && before === world.region ? from : undefined;
    if (world.inspect(x, z, 6, flyFrom)) return;
    // If the exact spot has no open ground nearby, fly to the closest valid scene.
    const candidates: { key: string; name: string; point: Point; dist: number }[] =
      [];
    const metric = (p: Point) => {
      const q = project(p, world.region?.origin ?? origin(active));
      return Math.hypot(q.x - x, q.z - z);
    };
    for (const [k, s] of streets) {
      if (k === key || s.place.id.endsWith("/market-street-demo")) continue;
      candidates.push({
        key: k,
        name: s.place.name,
        point: s.place.anchor,
        dist: metric(s.place.anchor),
      });
    }
    for (const [k, entry] of city?.points ?? []) {
      if (k === key || entry.name === "Full extent") continue;
      candidates.push({
        key: k,
        name: entry.name,
        point: entry.point,
        dist: metric(entry.point),
      });
    }
    candidates.sort((a, b) => a.dist - b.dist);
    for (const nearest of candidates.slice(0, 8)) {
      const q = project(nearest.point, world.region?.origin ?? origin(active));
      if (world.inspect(q.x, q.z, 6, flyFrom)) {
        message(
          "No open ground at that pin. Flew to the closest open scene (" +
            nearest.name +
            ").",
        );
        return;
      }
    }
    message("No open ground nearby. Showing the destination from above.");
  }, ({ point, earthView }) => {
    if (city) {
      const projected = project(point, city.region.origin);
      if (city.region.contains(projected.x, projected.z)) {
        if (!cityView) show(cityKey);
        if (earthView) {
          world.flyToEarthView(projected.x, projected.z, earthView);
        } else {
          world.inspect(projected.x, projected.z, 6);
        }
        properties.openByPoint(point);
        return;
      }
    }
    // Location is outside the currently loaded 3D city (e.g. Eko Atlantic, Lagos):
    // open New scene centered on the exact Google Earth view for 1-click 3D OSM import.
    const dist = earthView?.distanceMetres ?? 450;
    const zoom = Math.max(
      15,
      Math.min(19, Math.round(25.5 - Math.log2(Math.max(60, dist)))),
    );
    newStreet(point, zoom);
    message(
      `Centered on ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)} · click Import visible area to generate this 3D scene.`,
    );
  });
  references(
    el("references"),
    () => {
      const base = world.region?.origin ?? origin(active);
      const { x, z } = world.controls.target;
      const { position } = world.camera;
      const selected = city?.points.get(places.value);
      return {
        scene: places.value,
        name: places.selectedOptions[0].text,
        osm: selected?.osm,
        anchor: selected?.point ?? active.place.anchor,
        centre: geographicPoint(base, x, z),
        camera: geographicPoint(base, position.x, position.z),
        bearing:
          (360 - (world.controls.getAzimuthalAngle() * 180) / Math.PI) % 360,
      };
    },
    (street, daylightMinutes) => {
      create(street);
      world.daylight(daylightMinutes);
      message(
        `Built "${street.place.name}" from real-life video · ready to explore & edit.`,
      );
    },
  );
  places.onchange = () => show(places.value);
  kind.onchange = tools;
  el("undo").onclick = () => {
    if (active.layout.type === "area") return;
    active.layout.features.pop();
    save();
  };
  el("done").onclick = () => show(places.value);
  el("edit").onclick = () => {
    if (places.value.startsWith(prefix)) return show(places.value, true);
    const copy = structuredClone(active);
    copy.place.verification = {
      level: "draft",
      notes: copy.place.verification.notes,
    };
    create(copy);
  };
  el("baseline").onclick = () => {
    proposed = false;
    render();
  };
  el("proposal").onclick = () => {
    proposed = true;
    render();
  };
  el("undoPlan").onclick = () => {
    if (active.layout.type === "area" && proposed) {
      active.layout.proposal?.pop();
      save();
    }
  };
  const refresh = el("refresh") as HTMLButtonElement;
  refresh.onclick = async () => {
    const target = active,
      previous = target.layout;
    if (previous.type !== "area") return;
    refresh.disabled = true;
    refresh.textContent = "Checking OpenStreetMap…";
    try {
      const { fetchArea } =
        await import("../../packages/world-sdk/import-map.ts");
      const next = await fetchArea(
        previous.bounds,
        new AbortController().signal,
      );
      if (cityView || active !== target) return;
      const replacement = replaceBaseline(previous, next);
      check({ place: target.place, layout: replacement });
      target.layout = replacement;
      if (save())
        message("Baseline refreshed locally. Proposed additions preserved.");
    } catch (e) {
      message(String(e));
    } finally {
      refresh.disabled = false;
      refresh.textContent = "Refresh from OpenStreetMap";
    }
  };
  let openMap: ReturnType<typeof import("./picker.ts").picker> | undefined;
  function newStreet(point?: Point, zoom?: number) {
    form.reset();
    dialog.scrollTop = 0;
    el("error").textContent = "";
    dialog.showModal();
    try {
      openMap ??= picker();
      openMap.open(
        cityView ? undefined : active,
        streets.values(),
        point ?? (cityView ? city?.focus() : undefined),
        zoom,
      );
    } catch (error) {
      console.error(error);
      el("mapHelp").textContent = "Map could not start. " + String(error);
    }
  }
  el("new").onclick = () => newStreet();
  el("worldMap").onclick = atlas(
    streets,
    (key) => show(key),
    newStreet,
    city?.points,
    () => places.value,
    (point) => {
      if (city) {
        const { x, z } = project(point, city.region.origin);
        if (city.region.contains(x, z)) {
          if (!world.region) show(cityKey);
          return world.inspect(x, z);
        }
      }
      for (const [key, item] of streets) {
        const { north, south, east, west } = item.place.bounds;
        if (
          point.lat >= south &&
          point.lat <= north &&
          point.lng >= west &&
          point.lng <= east
        ) {
          show(key);
          const { x, z } = project(point, world.region?.origin ?? origin(item));
          return world.inspect(x, z);
        }
      }
      return false;
    },
  );
  el("cancel").onclick = () => dialog.close();
  let pending: AbortController | undefined;
  function busy(value: boolean) {
    form.inert = value;
    el("busy").hidden = !value;
  }
  function stopImport() {
    pending?.abort();
    pending = undefined;
    busy(false);
  }
  el("stop").onclick = stopImport;
  dialog.onclose = stopImport;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const get = (name: string) => String(data.get(name)).trim();
    function pin(name: string) {
      const point = readLocation(get(name));
      if (point.kind !== "pin")
        throw Error("Choose a road endpoint instead of the map centre.");
      return point.point;
    }
    try {
      if (el("areaMode").getAttribute("aria-pressed") === "true") {
        if (!openMap) throw Error("Wait for the map to load.");
        const bounds = openMap.bounds();
        const existing = [...streets.values()].find(
          (s) => s.layout.type === "area" && overlaps(bounds, s.layout.bounds),
        );
        if (existing)
          throw Error(
            "Overlaps " +
              existing.place.name +
              ". Open that area to refresh it or extend one of its edges.",
          );
        const controller = new AbortController();
        pending = controller;
        busy(true);
        el("error").textContent = "";
        try {
          const { fetchArea, areaScene } =
            await import("../../packages/world-sdk/import-map.ts");
          controller.signal.throwIfAborted();
          const area = await fetchArea(bounds, controller.signal);
          controller.signal.throwIfAborted();
          const name =
            get("street") || get("city") + " area " + (streets.size + 1);
          const scene = areaScene(
            area,
            name,
            get("zone"),
            get("state"),
            get("city"),
            get("notes"),
          );
          if (
            [...streets.values()].some(
              (item) => item.place.id === scene.place.id,
            )
          )
            throw Error("Choose a different name for this area.");
          await optionalElevation(scene, controller.signal);
          const stored = create(scene);
          dialog.close();
          if (stored)
            message(
              "Imported " +
                area.objects.length +
                " features." +
                (scene.layout.terrain
                  ? ""
                  : " Retrying elevation in the background."),
            );
        } catch (e) {
          if (!controller.signal.aborted) throw e;
        } finally {
          if (pending === controller) stopImport();
        }
        return;
      }
      const layout = {
        start: pin("start"),
        end: pin("end"),
        width: Number(get("width")),
        features: [],
      };
      const street = draft(
        get("street"),
        get("zone"),
        get("state"),
        get("city"),
        layout,
        get("notes"),
      );
      if (
        [...streets.values()].some((item) => item.place.id === street.place.id)
      )
        throw Error(
          "This street name is in use here. Add a segment name to avoid overwriting it.",
        );
      const controller = new AbortController();
      pending = controller;
      busy(true);
      try {
        await optionalElevation(street, controller.signal);
      } catch (e) {
        if (controller.signal.aborted) return;
        throw e;
      } finally {
        if (pending === controller) stopImport();
      }
      const stored = create(street);
      form.reset();
      el("error").textContent = "";
      dialog.close();
      if (stored)
        message(
          street.layout.terrain
            ? "Draft saved with elevation."
            : "Draft saved. Retrying elevation in the background.",
        );
    } catch (e) {
      el("error").textContent = String(e);
    }
  };
  el("export").onclick = () => {
    const base = "world/" + active.place.id + "/";
    const json = (value: unknown) =>
      strToU8(JSON.stringify(value, null, 2) + "\n");
    const bytes = zipSync({
      [base + "place.json"]: json(active.place),
      [base + "base/layout.json"]: json(active.layout),
      ...(active.layout.terrain
        ? {
            [base + "TERRAIN.txt"]: strToU8(
              "Mapzen Terrarium terrain. Global SRTM terrain courtesy of the U.S. Geological Survey. Regional data and attribution: https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
            ),
          }
        : {}),
    });
    const link = document.createElement("a");
    link.download = active.place.id.split("/").pop() + ".zip";
    link.href = URL.createObjectURL(
      new Blob([new Uint8Array(bytes)], { type: "application/zip" }),
    );
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  };
  const modes = document.querySelectorAll<HTMLButtonElement>("[data-mode]");
  function highlight(mode: string) {
    modes.forEach((btn) =>
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode)),
    );
  }
  modes.forEach(
    (btn) =>
      (btn.onclick = () => {
        if (cityView) world.orient(btn.dataset.mode === "plan");
        else world.view(btn.dataset.mode!);
        highlight(btn.dataset.mode!);
      }),
  );
  el("resetView").onclick = () => {
    world.view("orbit");
    highlight("orbit");
  };
  el("traffic").onclick = () =>
    (el("traffic").textContent = world.toggle()
      ? "Ⅱ Pause traffic"
      : "▷ Play traffic");
  const journey = journeyController(
    world,
    () => world.region?.origin ?? origin(active),
    () => places.selectedOptions[0]?.text || "BuildNG",
    message,
  );
  const properties = propertyInspector(
    world,
    () => world.region?.origin ?? origin(active),
    message,
  );
  if (!timer) output.textContent = "";
  const params = new URLSearchParams(location.search);
  const requested = params.get("place");
  const requestedTile =
    requested && Object.hasOwn(tileNames, requested)
      ? (requested as TileKey)
      : undefined;
  if (requested && streets.has(requested)) show(requested);
  else if (city) {
    const defaultView =
      requestedTile && requestedTile !== cityKey
        ? tileNames[requestedTile]
        : "City centre";
    const key = viewKey(params.get("view") ?? defaultView);
    if (!city.views.has(defaultView))
      message(defaultView + " model unavailable. See blender/README.md.");
    show(city.points.has(key) ? key : cityKey);
  } else if (places.value) {
    show(places.value);
    if (requestedTile)
      message("Akure model unavailable. See blender/README.md.");
  } else newStreet();

  const openLab = el("openLab") as HTMLButtonElement;
  let lab: ReturnType<typeof import("./lab.ts").cityLab> | undefined;
  openLab.onclick = async () => {
    journey.close();
    properties.close();
    openLab.disabled = true;
    try {
      if (!lab) {
        const { cityLab } = await import("./lab.ts");
        lab = cityLab(world, city, streets, () => show(cityKey));
      }
      await lab.toggle();
    } catch (error) {
      console.error(error);
      message("City lab could not load the road network. Try again.");
    } finally {
      openLab.disabled = false;
    }
  };
  if (params.get("lab") === "1") openLab.click();
}
start().catch((e) => {
  output.textContent = "Unable to start the viewer. " + e;
  console.error(e);
});
