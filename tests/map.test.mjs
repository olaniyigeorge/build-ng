import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { draft } from "../packages/world-sdk/places.ts";

test("New scene opens a usable Leaflet map and populates coverage", async () => {
  const { window } = new JSDOM(readFileSync("index.html", "utf8"), {
    pretendToBeVisual: true,
  });
  Object.assign(globalThis, {
    window,
    document: window.document,
    ResizeObserver: class {
      observe() {}
    },
  });
  window.SVGSVGElement.prototype.createSVGRect = () => ({});
  const el = (id) => document.getElementById(id);
  Object.defineProperties(el("map"), {
    clientWidth: { value: 500 },
    clientHeight: { value: 340 },
  });
  const { picker } = await import("../apps/world/picker.ts");
  const item = draft(
    "Test",
    "south-west",
    "Ondo",
    "Akure",
    {
      start: { lat: 7.21, lng: 5.21 },
      end: { lat: 7.211, lng: 5.21 },
      features: [],
      width: 6,
    },
    "",
  );
  const map = picker();
  map.open(item, [item]);
  assert.ok(document.querySelector("#map .leaflet-control-zoom"));
  assert.ok(document.querySelector("#map img.leaflet-tile"));
  assert.match(el("size").textContent, /×/);
  assert.equal(document.querySelector('[name="city"]').value, "Akure");
  map.open(item, [item]);
  assert.ok(map.bounds().north > 7.2105);
  const area = {
    place: item.place,
    layout: { type: "area", bounds: item.place.bounds, objects: [] },
  };
  map.open(area, [area]);
  document.querySelector('[data-edge="east"]').click();
  assert.equal(map.bounds().west, item.place.bounds.east);
  const { atlas } = await import("../apps/world/atlas.ts");
  const overview = el("overview");
  Object.defineProperties(overview, {
    clientWidth: { value: 700 },
    clientHeight: { value: 450 },
  });
  const dialog = el("atlas");
  dialog.showModal = () => {};
  dialog.close = () => {};
  let selected = "";
  atlas(
    new Map([
      ["a", area],
      ["b", item],
    ]),
    (key) => (selected = key),
    () => {},
  )();
  assert.equal(el("directory").children.length, 3);
  assert.equal(
    el("directory").lastElementChild.textContent,
    "Akure South · 3D city",
  );
  el("directory").children[1].click();
  assert.equal(selected, "b");
  window.close();
});
