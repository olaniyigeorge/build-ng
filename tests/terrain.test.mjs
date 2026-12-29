import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { encode } from "fast-png";
import { elevationGrid, terrarium } from "../packages/world-sdk/elevation.ts";
import {
  attachTerrain,
  terrainStats,
  relief,
  sample,
  validateTerrain,
  footprint,
} from "../packages/world-sdk/terrain.ts";
import { district } from "../packages/world-sdk/render.ts";
const load = (path) =>
  JSON.parse(
    readFileSync("world/south-west/ondo/" + path + "/base/layout.json"),
  );
const east = load("akure/akure-east"),
  west = load("akure/akure-west"),
  oda = load("oda/oda-junction");

test("terrain tiles decode consistently and survive a JSON round trip", async () => {
  assert.equal(terrarium(129, 50, 128), 306.5);
  const data = new Uint8Array(256 * 256 * 3);
  for (let i = 0; i < data.length; i += 3) data.set([129, 50, 128], i);
  const image = encode({ width: 256, height: 256, channels: 3, data });
  const grid = await elevationGrid(
    east,
    new AbortController().signal,
    async () => image,
  );
  const street = { place: { anchor: {} }, layout: structuredClone(east) };
  attachTerrain(street, grid);
  assert.equal(street.place.anchor.altMeters, 306.5);
  assert.equal(sample(JSON.parse(JSON.stringify(street.layout)))(0, 0), 306.5);
  assert.throws(() => validateTerrain({ ...grid, heights: [0] }));
});
test("Akure blocks meet vertically across every shared edge sample", () => {
  const a = footprint(west),
    b = footprint(east);
  const datum = sample(east)(0, 0);
  for (const scale of [0, 1, 2]) {
    const left = relief(west, datum, scale),
      right = relief(east, datum, scale);
    for (let i = 0; i <= 100; i++) {
      const z = (i / 100 - 0.5) * a.depth;
      assert.ok(Math.abs(left(a.width / 2, z) - right(-b.width / 2, z)) < 1e-6);
    }
  }
});
test("Oda has a downhill grade with draped road surfaces at true and exaggerated scale", () => {
  assert.ok(terrainStats(oda).grade < 0);
  for (const scale of [0, 1, 2]) {
    const h = relief(oda, undefined, scale);
    const group = district(oda, h);
    const road = group.children.find(
      (m) => m.material.color.getHex() === 0x50545a,
    );
    const p = road.geometry.attributes.position;
    assert.ok(p.count > 20);
    for (let k = 0; k < p.count; k++)
      assert.ok(Math.abs(p.getY(k) - h(p.getX(k), p.getZ(k)) - 0.04) < 0.001);
  }
});
test("sloping area has level roofs and a non-flat ground mesh", () => {
  const group = district({
    ...east,
    objects: [
      {
        type: "surface",
        kind: "building",
        height: 5,
        rings: [
          [
            [-10, -10],
            [10, -10],
            [10, 10],
            [-10, 10],
            [-10, -10],
          ],
        ],
      },
    ],
  });
  const roof = group.children.find(
    (m) => m.material.color.getHex() === 0xb16a50,
  );
  const ground = group.children.find((m) => m.userData.ground);
  roof.geometry.computeBoundingBox();
  ground.geometry.computeBoundingBox();
  assert.equal(
    roof.geometry.boundingBox.max.y,
    roof.geometry.boundingBox.min.y,
  );
  assert.ok(
    ground.geometry.boundingBox.max.y - ground.geometry.boundingBox.min.y > 8,
  );
});
