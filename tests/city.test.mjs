import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { validateTile } from "../apps/world/akure.ts";

async function load(t, key) {
  let data;
  try {
    data = await readFile("world/south-west/ondo/akure/" + key + "/city.glb");
  } catch (error) {
    if (error.code === "ENOENT") return t.skip("Local city.glb is absent");
    throw error;
  }
  const { scene } = await new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  assert.deepEqual(
    scene.children.map((m) => m.name),
    ["akure-southwest", "akure-oda"].includes(key)
      ? ["Terrain", "Roads", "Buildings"]
      : ["Terrain", "Waterways", "Roads", "Buildings"],
  );
  for (const mesh of scene.children) {
    const { attributes, index } = mesh.geometry;
    assert.equal(attributes.position.count, attributes.color.count);
    assert.ok(index.count > 0 && index.count % 3 === 0);
    assert.ok(index.array.every((i) => i < attributes.position.count));
    assert.ok(attributes.position.array.every(Number.isFinite));
  }
  const terrain = scene.getObjectByName("Terrain").geometry;
  const box = terrain.boundingBox;
  const error = validateTile(key, scene.userData, box);
  t.diagnostic(key + " corner error " + error.toFixed(4) + " m");
  const shifted = box.clone();
  shifted.min.z += 1;
  assert.throws(() => validateTile(key, scene.userData, shifted), /corners/);
  assert.throws(
    () => validateTile(key, { ...scene.userData, elevation: 0 }, box),
    /origin/,
  );
  return scene;
}

test("Akure South loads with georeferenced terrain and mapped city layers", async (t) => {
  const scene = await load(t, "akure-south");
  if (!scene) return;
  assert.equal(scene.userData.buildings, 50257);
  const terrain = scene.getObjectByName("Terrain").geometry;
  assert.equal(terrain.attributes.position.count, 436 * 276);
  assert.ok(terrain.boundingBox.min.y < 0 && terrain.boundingBox.max.y > 0);
  assert.ok(scene.userData.landmarks["Akure Central Mosque"]);
});

test("North joins the South terrain without rendering the overlap twice", async (t) => {
  const north = await load(t, "akure-north");
  if (!north) return;
  const south = await load(t, "akure-south");
  if (!south) return;
  assert.ok(north.userData.buildings > 0);
  assert.ok(north.userData.landmarks["NURTW Secretariat"]);
  const terrain = north.getObjectByName("Terrain").geometry;
  const old = south.getObjectByName("Terrain").geometry;
  const { min, max } = old.boundingBox;
  const pos = terrain.attributes.position,
    idx = terrain.index.array;
  assert.equal(pos.count, 801 * 641);
  assert.equal(idx.length, 956800 * 3);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2];
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    if (x < max.x && z > min.z && z < max.z)
      assert.fail("Duplicated terrain in South");
  }
  // The eastern border of South is interpolated onto the new tile.
  const prev = old.attributes.position;
  for (let row = 120; row <= 400; row++) {
    const i = row * 801 + 120;
    assert.ok(Math.abs(pos.getX(i) - max.x) < 0.01);
    const j = ((max.z - pos.getZ(i)) / (max.z - min.z)) * 275;
    const lo = Math.max(0, Math.min(274, Math.floor(j)));
    const a = prev.getY(lo * 436 + 435),
      b = prev.getY((lo + 1) * 436 + 435);
    assert.ok(Math.abs(pos.getY(i) - (a + (b - a) * (j - lo))) < 0.01);
  }
});

test("Northwest matches both neighbours and leaves the South overlap empty", async (t) => {
  const nw = await load(t, "akure-northwest");
  if (!nw) return;
  const south = await load(t, "akure-south"),
    north = await load(t, "akure-north");
  if (!south || !north) return;
  assert.equal(nw.userData.buildings, 14283);
  assert.ok(nw.userData.landmarks["FUTA North Gate"]);
  const geo = (scene) => scene.getObjectByName("Terrain").geometry;
  const { min, max } = geo(south).boundingBox;
  const terrain = geo(nw),
    pos = terrain.attributes.position;
  assert.equal(pos.count, 441 * 281);
  assert.equal(terrain.index.count, 220800 * 3);
  for (const i of terrain.index.array) {
    if (pos.getX(i) > min.x + 0.01 && pos.getZ(i) > min.z + 0.01)
      assert.fail("Northwest overlaps South");
  }
  const east = geo(north).attributes.position;
  for (let j = 40; j <= 280; j++) {
    const a = j * 441 + 440,
      b = (j + 360) * 801;
    for (const axis of ["getX", "getY", "getZ"])
      assert.ok(Math.abs(pos[axis](a) - east[axis](b)) < 0.01);
  }
  const prev = geo(south).attributes.position;
  function edge(i, start, step, t) {
    const n = Math.floor(Math.max(0, t));
    const a = prev.getY(start + n * step),
      b = prev.getY(start + (n + 1) * step);
    assert.ok(Math.abs(pos.getY(i) - (a + (t - n) * (b - a))) < 0.01);
  }
  for (let col = 120; col <= 440; col++) {
    const i = 40 * 441 + col;
    assert.ok(Math.abs(pos.getZ(i) - min.z) < 0.01);
    edge(i, 275 * 436, 1, (435 * (pos.getX(i) - min.x)) / (max.x - min.x));
  }
  for (let row = 0; row < 40; row++) {
    const i = row * 441 + 120;
    assert.ok(Math.abs(pos.getX(i) - min.x) < 0.01);
    edge(i, 0, 436, (275 * (max.z - pos.getZ(i))) / (max.z - min.z));
  }
});

test("southern extensions meet their neighbouring terrain along the full upper edge", async (t) => {
  for (const [key, neighbor, count] of [
    ["akure-southwest", "akure-south", 8313],
    ["akure-oda", "akure-north", 470],
  ]) {
    const tile = await load(t, key);
    if (!tile) return;
    const prior = await load(t, neighbor);
    if (!prior) return;
    assert.equal(tile.userData.buildings, count);
    const terrain = tile.getObjectByName("Terrain").geometry;
    const p = terrain.attributes.position;
    const old = prior.getObjectByName("Terrain").geometry;
    assert.equal(terrain.boundingBox.min.z, old.boundingBox.max.z);
    const q = old.attributes.position;
    const dx = q.getX(1) - q.getX(0);
    for (let i = p.count - 1; p.getZ(i) === terrain.boundingBox.min.z; i--) {
      const u = (p.getX(i) - q.getX(0)) / dx;
      const a = Math.floor(u);
      const expected = q.getY(a) + (u - a) * (q.getY(a + 1) - q.getY(a));
      assert.ok(
        Math.abs(expected - p.getY(i)) < 0.06,
        key + " at " + i + " difference " + (expected - p.getY(i)),
      );
    }
  }
});

test("Southwest meets North along its eastern edge", async (t) => {
  const sw = await load(t, "akure-southwest");
  if (!sw) return;
  const north = await load(t, "akure-north");
  if (!north) return;
  const left = sw.getObjectByName("Terrain").geometry;
  const right = north.getObjectByName("Terrain").geometry;
  const { min, max } = right.boundingBox;
  assert.equal(left.boundingBox.max.x, min.x);
  const p = left.attributes.position,
    q = right.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getX(i) !== min.x) continue;
    const v = ((max.z - p.getZ(i)) / (max.z - min.z)) * 640;
    const a = Math.floor(v);
    const h = q.getY(a * 801) * (1 - (v - a)) + q.getY((a + 1) * 801) * (v - a);
    assert.ok(Math.abs(h - p.getY(i)) < 0.01);
  }
});
