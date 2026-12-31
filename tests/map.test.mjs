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
  let closed = 0;
  dialog.close = () => {
    closed++;
  };
  let inspected;
  let selected = "";
  atlas(
    new Map([
      ["a", area],
      ["b", item],
    ]),
    (key) => (selected = key),
    () => {},
    new Map([
      [
        "akure-south:5th Street",
        {
          name: "5th Street",
          point: { lat: 7.24, lng: 5.18 },
          lines: [
            [
              { lat: 7.24, lng: 5.18 },
              { lat: 7.25, lng: 5.19 },
            ],
          ],
        },
      ],
    ]),
    () => "akure-south:5th Street",
    (point) => {
      inspected = point;
      return true;
    },
  )();
  assert.equal(el("directory").children.length, 3);
  assert.equal(el("directory").lastElementChild.textContent, "5th Street");
  const pin = overview.querySelector(".leaflet-interactive");
  const fire = (target, type) =>
    target.dispatchEvent(
      new window.MouseEvent(type, {
        bubbles: true,
        button: 0,
        clientX: 350,
        clientY: 225,
      }),
    );
  fire(pin, "click");
  fire(pin, "click");
  fire(pin, "dblclick");
  assert.ok(
    inspected &&
      Number.isFinite(inspected.lng) &&
      Number.isFinite(inspected.lat),
  );
  await new Promise((resolve) => window.setTimeout(resolve, 350));
  assert.equal(selected, "");
  assert.equal(closed, 1);
  inspected = undefined;
  fire(overview, "dblclick");
  assert.ok(inspected);
  assert.equal(closed, 2);
  el("directory").children[1].click();
  assert.equal(selected, "b");
  const filter = el("filterPlaces");
  filter.value = "5th";
  filter.dispatchEvent(new window.Event("input"));
  assert.equal(
    el("directory").querySelectorAll("button:not([hidden])").length,
    1,
  );
  el("directory").querySelector("[aria-current=true]").click();
  assert.equal(selected, "akure-south:5th Street");
  window.close();
});
