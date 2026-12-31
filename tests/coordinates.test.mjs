import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import {
  worldOrigin,
  project,
  geographicPoint,
  distanceMetres,
} from "../packages/world-sdk/coordinates.ts";
import { check } from "../packages/world-sdk/places.ts";
import { origin, placement } from "../packages/world-sdk/world.ts";
import { coordinatePanel } from "../apps/world/coordinates.ts";
import { nearestPoint } from "../apps/world/streets.ts";
import north from "../world/south-west/ondo/akure/akure-north/streets.json" with { type: "json" };

test("world metres stay fixed across camera origins and respect axis directions", () => {
  assert.deepEqual(project(worldOrigin), { x: 0, z: 0 });
  const p = { lat: 7.292292, lng: 5.2302405 }; // Igoba Road, OSM way 391342892
  const position = project(p);
  assert.ok(position.x > 0 && position.z < 0);
  assert.ok(nearestPoint(north["Igoba Road"], position).distance < 0.08);
  for (const base of [
    worldOrigin,
    { lat: 51.51, lng: -0.12 },
    { lat: -21, lng: 179.9 },
  ]) {
    for (const point of [p, { lat: 84, lng: -179.9 }, { lat: -62, lng: 7 }]) {
      const { x, z } = project(point, base);
      assert.ok(distanceMetres(point, geographicPoint(base, x, z)) < 1e-6);
    }
  }
  assert.throws(() => project({ lat: 91, lng: 2 }));
  assert.throws(() => geographicPoint(worldOrigin, NaN, 2));
});

test("every placed scene resolves to its saved anchor and rejects a shifted anchor", (t) => {
  const read = (path) => JSON.parse(readFileSync(path));
  for (const path of globSync("world/*/*/*/*/place.json")) {
    const place = read(path),
      layout = read(path.replace("place.json", "base/layout.json"));
    const item = { place, layout };
    check(item);
    const pos = placement(worldOrigin, item);
    t.diagnostic(
      place.name +
        " · X " +
        pos.x.toFixed(2) +
        " m · Z " +
        pos.z.toFixed(2) +
        " m",
    );
    for (const base of [worldOrigin, origin(item)]) {
      const { x, z } = placement(base, item);
      const restored = geographicPoint(base, x, z);
      assert.ok(distanceMetres(place.anchor, restored) < 0.1, place.id);
      const a = project(place.anchor),
        b = project(restored);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.1, place.id);
    }
    place.anchor.lat += 0.00001;
    assert.throws(() => check(item), /midpoint|frame/);
  }
});

test("coordinate inspector separates focus, anchor and pasted map pins", () => {
  const { window } = new JSDOM(readFileSync("index.html", "utf8"));
  const panel = window.document.querySelector("#coordinates");
  panel.open = true;
  const target = { x: 5880, z: -7160 };
  const controls = coordinatePanel(panel, target);
  const point = geographicPoint(worldOrigin, target.x, target.z);
  controls.select(point, worldOrigin);
  const anchor = panel.querySelector(".anchorPoint").textContent;
  assert.match(anchor, /7.3007769, 5.2366674/);
  assert.equal(panel.querySelector(".focusPoint").textContent, anchor);
  target.x += 100;
  controls.update();
  assert.match(panel.querySelector(".focusPoint").textContent, /X 5980.00/);
  assert.equal(panel.querySelector(".anchorPoint").textContent, anchor);
  const input = panel.querySelector("input");
  input.value = panel.querySelector("a").href;
  input.dispatchEvent(new window.Event("input"));
  assert.match(panel.querySelector(".comparison").textContent, /^0.00 m /);
  input.value = "https://www.google.com/maps/@7.21,5.215,19z";
  input.dispatchEvent(new window.Event("input"));
  assert.match(panel.querySelector(".comparison").textContent, /map centre/);
});

test("Northwest street coordinates agree with mapped FUTA and Orita Obele roads", () => {
  const roads = JSON.parse(
    readFileSync("world/south-west/ondo/akure/akure-northwest/streets.json"),
  );
  for (const [name, lat, lng] of [
    ["FUTA South Gate Road", 7.2899481, 5.1558521], // OSM way 367515228
    ["Orita Obele Road", 7.2915053, 5.160525], // OSM way 589739867
    ["Stateline Road", 7.2906465, 5.152722], // OSM way 557068192
  ]) {
    const distance = nearestPoint(roads[name], project({ lat, lng })).distance;
    assert.ok(
      distance < 0.08,
      name + " is " + distance + " m from the source node",
    );
  }
});
