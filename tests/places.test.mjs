import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { check, dimensions, draft } from "../packages/world-sdk/places.ts";
import { district } from "../packages/world-sdk/render.ts";

const layout = {
  start: { lat: 7, lng: 5 },
  end: { lat: 7.001, lng: 5 },
  width: 8,
  features: [],
};
const make = (changes = {}) =>
  draft(
    "Market Road",
    "south-west",
    "Ondo",
    "Akure",
    { ...layout, ...changes },
    "Estimate",
  );

test("new streets use the midpoint and a draft label", () => {
  const { place } = make();
  assert.equal(place.id, "south-west/ondo/akure/market-road");
  assert.ok(Math.abs(place.anchor.lat - 7.0005) < 1e-10);
  assert.equal(place.verification.level, "draft");
  assert.ok(Math.abs(dimensions(layout).length - 110.6) < 0.01);
  assert.equal(
    dimensions({ ...layout, end: { lat: 7, lng: 5.001 } }).bearing,
    Math.PI / 2,
  );
});

test("invalid geometry is rejected before saving", () => {
  for (const changes of [
    { width: 0 },
    { end: layout.start },
    { end: { lat: 7.02, lng: 5 } },
    { start: { lat: -1, lng: 5 } },
    { features: [{ kind: "tree", along: 120, offset: 0 }] },
    { features: [{ kind: "unknown", along: 0, offset: 1 }] },
  ])
    assert.throws(() => make(changes));
});

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
for (const path of globSync("world/*/*/*/*/place.json")) {
  test(path + " builds finite Three.js geometry", () => {
    const place = read(path);
    assert.equal(path, "world/" + place.id + "/place.json");
    const layout = read(path.replace("place.json", "base/layout.json"));
    check({ place, layout });
    const group = district(layout);
    assert.ok(group.children.length > 0);
    for (const mesh of group.children) {
      if (mesh.userData.area) {
        assert.ok(
          mesh.geometry.attributes.position.array.every(Number.isFinite),
        );
        mesh.geometry.dispose();
        mesh.material.dispose();
        continue;
      }
      assert.ok(mesh.count > 0);
      assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
      mesh.dispose();
    }
  });
}

import { readLocation } from "../packages/world-sdk/location.ts";
test("Oda reference distinguishes a selected pin from a camera centre", () => {
  const url =
    "https://www.google.com/maps/@7.2102412,5.2158441,20.57z/data=!5m1!1e1";
  assert.deepEqual(readLocation(url), {
    point: { lat: 7.2102412, lng: 5.2158441 },
    kind: "centre",
  });
  const pin = readLocation("7.210369, 5.215607");
  assert.equal(pin.kind, "pin");
  assert.deepEqual(readLocation(url + "!3d7.210369!4d5.215607"), pin);
  assert.deepEqual(
    readLocation(
      "https://www.google.com/maps/search/?api=1&query=7.210369%2C5.215607",
    ),
    pin,
  );
  assert.deepEqual(
    readLocation("https://www.openstreetmap.org/?mlat=7.210369&mlon=5.215607"),
    pin,
  );
});
test("invalid and shortened references never invent coordinates", () => {
  for (const input of [
    "",
    "7.2,",
    "https://maps.app.goo.gl/example",
    "90,20",
    "https://example.com/abc",
  ])
    assert.throws(() => readLocation(input));
});
test("junctions stay within the street and preserve an open kerb", () => {
  const sideRoad = { along: 50, offset: -30, width: 6 };
  assert.throws(() => make({ sideRoad: { ...sideRoad, along: 0 } }));
  const mesh = district({ ...layout, sideRoad }).children[0];
  for (let i = 0; i < mesh.count; i++) {
    const m = mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    if (m[12] < 0 && m[13] > 0)
      assert.ok(
        Math.abs(m[14] - (dimensions(layout).length / 2 - 50)) >=
          3 + m[10] / 2 - 0.001,
      );
  }
  mesh.dispose();
});
