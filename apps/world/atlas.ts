import L from "leaflet";
import type { Street, Point } from "../../packages/world-sdk/places.ts";

export function atlas(
  streets: Map<string, Street>,
  visit: (key: string) => void,
  extend: (point: Point, zoom: number) => void,
) {
  const dialog = document.querySelector<HTMLDialogElement>("#atlas")!;
  let map: L.Map;
  const layers = L.layerGroup();
  dialog.querySelector("button")!.onclick = () => dialog.close();
  document.getElementById("here")!.onclick = () => {
    const centre = map.getCenter(),
      zoom = map.getZoom();
    dialog.close();
    extend(centre, zoom);
  };
  return () => {
    dialog.showModal();
    if (!map) {
      map = L.map("overview", { minZoom: 2, maxZoom: 20, worldCopyJump: true });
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
    const positions = L.latLngBounds([]);
    const list = document.getElementById("directory")!;
    list.replaceChildren();
    for (const [key, { place, layout }] of streets) {
      const draft = place.verification.level === "draft";
      const color = draft ? "#a36224" : "#007456";
      const jump = () => {
        dialog.close();
        visit(key);
      };
      const label = document.createElement("span");
      label.textContent =
        place.name + " · " + place.city + (draft ? " · Draft" : "");
      const button = document.createElement("button");
      button.textContent = label.textContent;
      button.onclick = jump;
      list.append(button);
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
      outline.addTo(layers).on("click", jump);
      positions.extend(outline.getBounds());
      L.circleMarker(place.anchor, {
        radius: 6,
        color: "white",
        weight: 2,
        fillOpacity: 1,
        fillColor: color,
      })
        .bindTooltip(label)
        .addTo(layers)
        .on("click", jump);
    }
    const city = document.createElement("button");
    city.textContent = "Akure South · 3D city";
    city.onclick = () => location.assign("?place=akure-south");
    list.append(city);
    L.circleMarker([7.236462, 5.183422], { color: "#006a4d", radius: 7 })
      .bindTooltip(city.textContent)
      .addTo(layers)
      .on("click", () => city.click());
    positions.extend([7.236462, 5.183422]);
    if (positions.isValid())
      map.fitBounds(positions, {
        padding: [40, 40],
        maxZoom: 17,
        animate: false,
      });
    else map.setView([9, 8], 6);
  };
}
