import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  adjacent,
  placement,
  origin,
  neighbours,
  overlaps,
  addition,
  replaceBaseline,
  directions,
} from "../packages/world-sdk/world.ts";
import { areaScene } from "../packages/world-sdk/import-map.ts";
import { frame } from "../packages/world-sdk/area.ts";
import { check } from "../packages/world-sdk/places.ts";
const load = (part) => {
  const dir = "world/south-west/ondo/akure/akure-" + part;
  return {
    layout: JSON.parse(readFileSync(dir + "/base/layout.json")),
    place: JSON.parse(readFileSync(dir + "/place.json")),
  };
};
const west = load("west"),
  east = load("east");
test("both Akure blocks share an edge in metres from either camera origin", () => {
  for (const base of [origin(east), origin(west)]) {
    const a = placement(base, west),
      b = placement(base, east);
    assert.ok(
      Math.abs(
        a.x +
          (frame(west.layout.bounds).width * a.stretch) / 2 -
          (b.x - (frame(east.layout.bounds).width * b.stretch) / 2),
      ) < 1e-6,
    );
  }
  assert.equal(neighbours(west, [east, west]).length, 2);
  assert.equal(overlaps(west.layout.bounds, east.layout.bounds), false);
  assert.equal(overlaps(west.layout.bounds, west.layout.bounds), true);
});
test("all four adjacent regions share borders without overlaps", () => {
  const b = west.layout.bounds;
  for (const side of directions) {
    const c = adjacent(b, side);
    assert.equal(overlaps(c, b), false);
    assert.equal(c[directions[(directions.indexOf(side) + 2) % 4]], b[side]);
  }
});
test("far places enter the 3D neighbourhood when its focus moves", () => {
  const distant = areaScene(
    {
      type: "area",
      bounds: { south: 51.5, north: 51.501, east: -0.1, west: -0.101 },
      objects: [{ type: "spot", kind: "light", at: [0, 0] }],
    },
    "Park",
    "global",
    "UK",
    "London",
    "",
  );
  const all = [west, distant];
  assert.deepEqual(neighbours(west, all), [west]);
  assert.ok(
    neighbours(west, all, placement(origin(west), distant)).includes(distant),
  );
});
test("proposals round trip separately and survive same-footprint refresh", () => {
  const before = structuredClone(west.layout);
  before.proposal = [addition(before, "green", 0, 0)];
  assert.throws(() => addition(before, "building", 1000, 0));
  const after = replaceBaseline(before, {
    ...west.layout,
    objects: [{ type: "spot", kind: "tree", at: [0, 0] }],
  });
  assert.equal(after.objects.length, 1);
  assert.deepEqual(after.proposal, before.proposal);
  assert.deepEqual(before.objects, west.layout.objects);
  check(JSON.parse(JSON.stringify({ ...west, layout: after })));
  assert.throws(() => replaceBaseline(before, east.layout));
});

test("Akure city and street jumps use the same projected scene positions", async () => {
  const { regionalPlaces, geographicPoint } =
    await import("../packages/world-sdk/region.ts");
  const region = {
    origin: { lat: 7.23646209054, lng: 5.18342237 },
    contains: (x, z) => Math.abs(x) < 6400 && Math.abs(z) < 4100,
  };
  const street = (dir) => ({
    place: JSON.parse(readFileSync(dir + "/place.json")),
    layout: JSON.parse(readFileSync(dir + "/base/layout.json")),
  });
  const oda = street("world/south-west/ondo/oda/oda-junction");
  const demo = street("world/south-west/ondo/akure/market-street-demo");
  const all = [east, west, oda, demo];
  for (const active of [undefined, east, oda]) {
    assert.deepEqual(regionalPlaces(region, all, active), [east, west, oda]);
  }
  assert.deepEqual(regionalPlaces(region, all, demo), [oda, demo]);
  for (const item of all) {
    const { x, z } = placement(region.origin, item);
    const { lat, lng } = geographicPoint(region.origin, x, z);
    assert.ok(
      Math.abs(lat - origin(item).lat) < 1e-9 &&
        Math.abs(lng - origin(item).lng) < 1e-9,
    );
  }
});
