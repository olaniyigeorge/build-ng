import { adjacent, directions } from "../../packages/world-sdk/world.ts";
import type { Bounds } from "../../packages/world-sdk/area.ts";
import { frame } from "../../packages/world-sdk/area.ts";
import L from "leaflet";
import {
  dimensions,
  type Point,
  type Street,
} from "../../packages/world-sdk/places.ts";
import { readLocation, worldPoint } from "../../packages/world-sdk/location.ts";

const el = (id: string) => document.getElementById(id)!;
const field = (name: string) =>
  document.querySelector<HTMLInputElement>('[name="' + name + '"]')!;
const format = (p: Point) => p.lat.toFixed(7) + ", " + p.lng.toFixed(7);
const help = (text: string) => (el("mapHelp").textContent = text);

export function picker() {
  const map = L.map("map", {
    maxZoom: 21,
    minZoom: 2,
    doubleClickZoom: false,
    maxBounds: [
      [-85, -180],
      [85, 180],
    ],
  });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxNativeZoom: 19,
    maxZoom: 21,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  })
    .on("tileerror", () => (el("tiles").hidden = false))
    .addTo(map);
  const saved = L.layerGroup().addTo(map);
  const pins = L.layerGroup().addTo(map);
  const reference = L.layerGroup().addTo(map);
  const inputs = [field("start"), field("end")];
  const find = el("find") as HTMLInputElement;
  const areaMode = () => el("areaMode").getAttribute("aria-pressed") === "true";
  let snapped: Bounds | undefined;
  const edge = L.layerGroup().addTo(map);
  function unsnap() {
    if (!snapped) return;
    snapped = undefined;
    edge.clearLayers();
    help("Import uses the visible map again.");
    measure();
  }
  map.on("movestart zoomstart", unsnap);
  function bounds() {
    if (snapped) return snapped;
    const view = map.getBounds();
    return {
      north: view.getNorth(),
      south: view.getSouth(),
      west: view.getWest(),
      east: view.getEast(),
    };
  }
  function measure() {
    if (!areaMode()) return;
    try {
      const { width, depth } = frame(bounds());
      el("size").textContent =
        Math.round(width) + " × " + Math.round(depth) + " m";
    } catch (e) {
      el("size").textContent = (e as Error).message;
    }
  }
  map.on("moveend resize", measure);
  function mode(area: boolean) {
    unsnap();
    document.querySelector("form")!.classList.toggle("single", !area);
    el("areaMode").setAttribute("aria-pressed", String(area));
    el("roadMode").setAttribute("aria-pressed", String(!area));
    for (const input of [...inputs, field("width")]) input.disabled = area;
    field("street").required = !area;
    field("street").placeholder = area ? "Optional for areas" : "Market Road";
    el("submitScene").textContent = area
      ? "Import visible area"
      : "Create draft";
    el("error").textContent = "";
    if (area) pins.clearLayers();
    else draw();
    help(
      area
        ? "The full map rectangle will become one 3D scene."
        : "Click the road to place A, or find a location first.",
    );
    map.invalidateSize();
    measure();
  }
  el("areaMode").onclick = () => mode(true);
  el("roadMode").onclick = () => mode(false);
  new ResizeObserver(() => map.invalidateSize()).observe(el("map"));
  function draw() {
    pins.clearLayers();
    const points = inputs.map((input, i) => {
      input.setCustomValidity("");
      if (!input.value.trim()) return;
      try {
        const p = readLocation(input.value);
        if (p.kind === "centre")
          throw Error("This is a map centre. Use Find, then click the road.");
        const marker = L.marker(p.point, {
          draggable: true,
          title: i ? "End" : "Start",
          icon: L.divIcon({
            html: i ? "B" : "A",
            className: i ? "pin b" : "pin",
            iconSize: [28, 28],
          }),
        }).addTo(pins);
        marker.on("dragend", () => setPin(i, marker.getLatLng()));
        return p.point;
      } catch (e) {
        input.setCustomValidity(String(e));
        return;
      }
    });
    const [start, end] = points;
    const distance = el("distance");
    if (start && end) {
      const { length } = dimensions({ start, end, width: 8, features: [] });
      const valid = length >= 30 && length <= 1500;
      L.polyline([start, end], {
        color: valid ? "#006a4d" : "#af3711",
        weight: 5,
        interactive: false,
      }).addTo(pins);
      distance.textContent =
        length.toFixed(1) +
        " m" +
        (valid ? " · Ready to draft" : " · Choose 30–1,500 m");
      if (!valid) inputs[1].setCustomValidity("Choose a length of 30–1,500 m.");
    } else
      distance.textContent =
        inputs.find((input) => input.validationMessage && input.value)
          ?.validationMessage || "Select both ends of the street.";
  }
  function setPin(i: number, p: Point) {
    try {
      inputs[i].value = format(worldPoint(p.lat, p.lng));
    } catch (e) {
      help(String(e));
      draw();
      return;
    }
    const notes = field("notes");
    const source = "Map reference © OpenStreetMap contributors (ODbL).";
    if (
      !notes.value.includes(source) &&
      notes.value.length + source.length < 500
    )
      notes.value = (notes.value + " " + source).trim();
    draw();
    help(
      inputs.every((input) => input.value)
        ? "Drag A or B to refine the street."
        : "Now click the other end.",
    );
  }
  map.on("click", (e) => {
    if (areaMode()) return;
    const i = inputs.findIndex((input) => !input.value);
    if (i < 0) {
      help("Drag a pin to move it, or clear both pins to start again.");
      return;
    }
    setPin(i, e.latlng);
  });
  for (const input of inputs) {
    input.oninput = draw;
    input.onchange = () => {
      if (!input.value || input.validity.customError) return;
      const { point } = readLocation(input.value);
      input.value = format(point);
      map.setView(point, 18);
      draw();
    };
  }
  function locate() {
    try {
      const { point, kind } = readLocation(find.value);
      reference.clearLayers();
      L.circleMarker(point, {
        radius: 7,
        color: "#843e00",
        fillColor: "#ffaf38",
        fillOpacity: 1,
        interactive: false,
      }).addTo(reference);
      map.setView(point, 19);
      help(
        (kind === "pin" ? "Reference pin" : "Map centre only") +
          " · " +
          format(point) +
          (areaMode()
            ? " · Adjust the view to include the whole area."
            : " · Click the road to set its endpoints."),
      );
    } catch (e) {
      help(String(e));
    }
  }
  find.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      locate();
    }
  };
  el("go").onclick = locate;
  el("clear").onclick = () => {
    inputs.forEach((input) => (input.value = ""));
    draw();
    help("Click the start of the street.");
  };
  function open(
    active: Street | undefined,
    streets: Iterable<Street>,
    point?: Point,
    zoom = 18,
  ) {
    unsnap();
    saved.clearLayers();
    reference.clearLayers();
    el("tiles").hidden = true;
    const p = active?.place;
    map.invalidateSize();
    map.setView(
      point ?? p?.anchor ?? [9.1, 8.7],
      point ? Math.max(17, zoom) : p ? 18 : 6,
      { animate: false },
    );
    el("join").hidden = active?.layout.type !== "area";
    for (const direction of directions) {
      document.querySelector<HTMLButtonElement>(
        '[data-edge="' + direction + '"]',
      )!.onclick = () => {
        if (active?.layout.type !== "area") return;
        unsnap();
        const next = adjacent(active.layout.bounds, direction);
        const rect = L.rectangle(
          [
            [next.south, next.west],
            [next.north, next.east],
          ],
          { color: "#007456", interactive: false },
        );
        map.fitBounds(rect.getBounds(), { padding: [12, 12], animate: false });
        snapped = next;
        rect.addTo(edge);
        measure();
        help(
          "Only the green rectangle will be imported. Pan or zoom to unlock.",
        );
      };
    }
    for (const { layout, place } of streets) {
      const label = document.createElement("span");
      label.textContent = place.name;
      if (layout.type === "area") {
        const b = layout.bounds;
        L.rectangle(
          [
            [b.south, b.west],
            [b.north, b.east],
          ],
          { color: "#56636a", weight: 2, fill: false, dashArray: "6 6" },
        )
          .addTo(saved)
          .bindTooltip(label);
        continue;
      }
      L.polyline([layout.start, layout.end], {
        color: "#56636a",
        weight: 4,
        dashArray: "6 6",
      })
        .addTo(saved)
        .bindTooltip(label);
    }
    if (
      p &&
      (!point ||
        Math.hypot(point.lat - p.anchor.lat, point.lng - p.anchor.lng) < 0.1)
    ) {
      field("city").value = p.city;
      field("state").value = p.state;
      field("zone").value = p.zone;
    }
    if (
      point &&
      (point.lat < 4.1 ||
        point.lat > 13.9 ||
        point.lng < 2.6 ||
        point.lng > 14.7)
    )
      field("zone").value = "global";
    el("extend").hidden = !active || active.layout.type === "area";
    el("extend").onclick = () => {
      if (!active || active.layout.type === "area") return;
      inputs[1].value = "";
      field("width").value = String(active.layout.width);
      inputs[0].value = active.layout.end.lat + ", " + active.layout.end.lng;
      map.setView(active.layout.end, 18);
      draw();
      help(
        "A matches the current street’s end. Click B and give this segment a unique name.",
      );
    };
    mode(true);
  }
  return { open, bounds, mode };
}
