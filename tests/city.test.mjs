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
    ["Terrain", "Waterways", "Roads", "Buildings"],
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
