import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import * as T from "three";
import {
  nearestPoint,
  streetCentre,
  junctions,
} from "../apps/world/streets.ts";
import { takeMeTo, matchScore } from "../apps/world/search.ts";
import { wayfinding } from "../apps/world/wayfinding.ts";
import streets from "../world/south-west/ondo/akure/akure-south/streets.json" with { type: "json" };

test("distance uses the segment interior and clamps at endpoints", () => {
  const road = [[0, 0, 10, 0]];
  assert.deepEqual(nearestPoint(road, { x: 3, z: 4 }), {
    x: 3,
    z: 0,
    distance: 4,
  });
  assert.equal(nearestPoint(road, { x: 13, z: 4 }).distance, 5);
});

test("only shared endpoints create signs, not overpasses or bends", () => {
  const roads = {
    a: [
      [0, 0, 2, 0],
      [2, 0, 2, 2],
    ],
    b: [[1, -1, 1, 1]],
    c: [[2, 0, 2, -1]],
  };
  assert.deepEqual(junctions(roads), [{ x: 2, z: 0, names: ["a", "c"] }]);
  for (const edges of Object.values(streets)) {
    assert.ok(nearestPoint(edges, streetCentre(edges)).distance < 0.01);
  }
});

test("street search, signs and the centre readout share the same mapped geometry", () => {
  const { window } = new JSDOM(
    "<section><select><option>Centre</option><option>All</option><option>Akure Central Mosque</option></select></section><footer><nav></nav></footer>",
  );
  const { document, Option, DOMRect } = window;
  Object.assign(globalThis, {
    document,
    Option,
    DOMRect,
    innerWidth: 1200,
    innerHeight: 800,
  });
  window.HTMLCanvasElement.prototype.getContext = () => ({
    measureText: (s) => ({ width: s.length * 7 }),
  });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(48, 1.5, 1, 60000);
  const visits = [];
  const guide = wayfinding(
    document.querySelector("section"),
    camera,
    scene,
    () => 0,
    (n) => visits.push(n),
  );
  takeMeTo(document.querySelector("select"), (n) => visits.push(n));
  const input = document.querySelector("input");
  input.value = "oyeMEK";
  input.dispatchEvent(new window.Event("input"));
  input.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  assert.deepEqual(visits, ["Oyemekun Road"]);
  const [x, y, z] = guide.views.get(visits[0]);
  const target = new T.Vector3(x, y, z);
  camera.position.set(x, 200, z + 250);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  guide.highlight(visits[0]);
  guide.update(target, 0);
  assert.match(
    document.querySelector(".streetInfo").textContent,
    /Oyemekun Road · 0 m/,
  );
  assert.ok(scene.children[0].geometry.attributes.position.count > 0);
  document.querySelector(".streetSign.chosen button").click();
  assert.equal(visits.length, 2);
  document.querySelector("nav button").click();
  assert.ok(document.querySelector(".streetPins").hidden);
  window.close();
});

test("Take Me To ranks campus aliases, abbreviations and minor typos", () => {
  assert.ok(
    matchScore("Federal University of Technology, Akure", "FUTA") <
      matchScore("FUTA Bread", "futa"),
  );
  assert.equal(matchScore("Oyemekun Road", "oyemekun rd"), 0);
  assert.equal(matchScore("5th Street", "5th St."), 0);
  assert.ok(Number.isFinite(matchScore("Ijapo Estate", "IjpaO")));
  assert.equal(matchScore("Full extent", "full"), Infinity);
  assert.equal(matchScore("5th Street", "6th Street"), Infinity);
});
test("Go takes the best result, arrows allow alternatives and misses stay put", () => {
  const { window } = new JSDOM(
    "<select><option>Oda Road South</option><option>Oda Road</option><option>Ijapo Estate</option></select>",
  );
  const { document } = window;
  globalThis.document = document;
  const visits = [];
  takeMeTo(document.querySelector("select"), (key) => visits.push(key));
  const search = document.querySelector("input");
  const go = document.querySelector("button");
  search.value = "oda rd";
  go.click();
  assert.deepEqual(visits, ["Oda Road"]);
  search.value = "zzunknown";
  go.click();
  assert.match(
    document.querySelector(".streetResults").textContent,
    /No mapped/,
  );
  assert.equal(visits.length, 1);
  search.value = "oda";
  search.dispatchEvent(new window.Event("input"));
  for (let i = 0; i < 2; i++)
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
  document.activeElement.click();
  assert.equal(visits[1], "Oda Road South");
  window.close();
});
