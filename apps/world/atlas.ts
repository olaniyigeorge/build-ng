import L from "leaflet";
import type { Street, Point } from "../../packages/world-sdk/places.ts";

export function atlas(
  streets: Map<string, Street>,
  visit: (key: string) => void,
  extend: (point: Point, zoom: number) => void,
  city = new Map<
    string,
    { name: string; point: Point; lines?: Point[][]; osm?: string }
  >(),
  selected = () => "",
  inspect?: (point: Point) => boolean,
) {
  const dialog = document.querySelector<HTMLDialogElement>("#atlas")!;
  const search = document.querySelector<HTMLInputElement>("#filterPlaces")!;
  let map: L.Map;
  const layers = L.layerGroup();
  const notice = document.getElementById("atlasNotice")!;
  let pending: number | undefined;
  function cancelJump() {
    window.clearTimeout(pending);
    pending = undefined;
  }
  dialog.addEventListener("close", cancelJump);
  dialog.querySelector("button")!.onclick = () => dialog.close();
  document.getElementById("here")!.onclick = () => {
    const centre = map.getCenter(),
      zoom = map.getZoom();
    dialog.close();
    extend(centre, zoom);
  };
  return () => {
    cancelJump();
    notice.hidden = true;
    dialog.showModal();
    if (!map) {
      map = L.map("overview", {
        minZoom: 2,
        maxZoom: 20,
        worldCopyJump: true,
        doubleClickZoom: !inspect,
      });
      if (inspect)
        map.on("dblclick", (event) => {
          cancelJump();
          const point = event.latlng.wrap();
          if (Math.abs(point.lat) <= 85 && inspect(point)) {
            dialog.close();
          } else {
            notice.textContent =
              "No open 3D ground here. Zoom in or choose a mapped place.";
            notice.hidden = false;
            map.setZoomAround(event.latlng, map.getZoom() + 1);
          }
        });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxNativeZoom: 19,
        maxZoom: 20,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }).addTo(map);
      layers.addTo(map);
    }
    map.invalidateSize();
    layers.clearLayers();
    const list = document.getElementById("directory")!;
    list.replaceChildren();
    let current: L.CircleMarker | undefined;
    const entries: {
      button: HTMLButtonElement;
      group: L.LayerGroup;
      detail: boolean;
      point: Point;
    }[] = [];
    function add(
      key: string,
      name: string,
      point: Point,
      color: string,
      outline?: L.Path,
      detail = false,
    ) {
      const jump = () => {
        cancelJump();
        dialog.close();
        visit(key);
      };
      // Wait for a possible second click on a road, outline or pin.
      const mapClick = () => {
        cancelJump();
        pending = window.setTimeout(jump, 320);
      };
      const button = document.createElement("button");
      button.textContent = name;
      button.onclick = jump;
      button.setAttribute("aria-current", String(key === selected()));
      list.append(button);
      const group = L.layerGroup();
      outline?.addTo(group).on("click", mapClick);
      const label = document.createElement("span");
      label.textContent = name;
      const marker = L.circleMarker(point, {
        radius: key === selected() ? 9 : 5,
        color: key === selected() ? "#ffb327" : "white",
        weight: key === selected() ? 4 : 2,
        fillOpacity: 1,
        fillColor: color,
      })
        .bindTooltip(label)
        .addTo(group)
        .on("click", mapClick);
      if (key === selected()) current = marker;
      marker.on("mouseover", () => button.classList.add("onMap"));
      marker.on("mouseout", () => button.classList.remove("onMap"));
      button.onmouseenter = () => marker.openTooltip();
      button.onmouseleave = () => marker.closeTooltip();
      entries.push({ button, group, point, detail });
    }
    for (const [key, { place, layout }] of streets) {
      const draft = place.verification.level === "draft";
      const color = draft ? "#a36224" : "#007456";
      const b = place.bounds;
      const outline =
        layout.type === "area"
          ? L.rectangle(
              [
                [b.south, b.west],
                [b.north, b.east],
              ],
              { color, weight: 2 },
            )
          : L.polyline([layout.start, layout.end], { color, weight: 4 });
      const suffix = key.startsWith("buildng:draft:")
        ? " · Local"
        : place.id.endsWith("/market-street-demo")
          ? " · Demo"
          : draft
            ? " · Draft"
            : "";
      add(
        key,
        place.name + " · " + place.city + suffix,
        place.anchor,
        color,
        outline,
      );
    }
    for (const [key, { name, point, lines, osm }] of city) {
      const outline = lines
        ? L.polyline(lines, {
            color: key === selected() ? "#bc6817" : "#266da4",
            weight: key === selected() ? 4 : 2,
            opacity: 0.7,
          })
        : undefined;
      add(key, name, point, "#2265ab", outline, !!osm && key !== selected());
    }
    const empty = document.createElement("p");
    empty.textContent = "No matching places";

    function updatePins() {
      const showDetails = !!search.value.trim() || map.getZoom() >= 15;
      for (const { button, group, detail } of entries) {
        if (!button.hidden && (!detail || showDetails)) group.addTo(layers);
        else layers.removeLayer(group);
      }
      if (current && map.hasLayer(current)) current.bringToFront();
    }
    map.on("zoomend", updatePins);
    dialog.addEventListener("close", () => map.off("zoomend", updatePins), {
      once: true,
    });
    function filter() {
      cancelJump();
      const bounds = L.latLngBounds([]);
      const term = search.value.trim().toLowerCase();
      for (const { button, point } of entries) {
        button.hidden = !button.textContent?.toLowerCase().includes(term);
        if (button.hidden) continue;
        bounds.extend(point);
      }
      if (bounds.isValid()) empty.remove();
      else list.append(empty);
      if (bounds.isValid())
        map.fitBounds(bounds, {
          padding: [30, 30],
          maxZoom: 17,
          animate: false,
        });
      updatePins();
      list.scrollTop = 0;
    }
    search.value = "";
    search.oninput = filter;
    filter();
    const active = list.querySelector<HTMLElement>('[aria-current="true"]');
    if (active)
      list.scrollTop = Math.max(
        0,
        active.offsetTop - list.offsetTop - list.clientHeight / 3,
      );
  };
}
