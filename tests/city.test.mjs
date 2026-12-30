import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

test("Akure South loads with georeferenced terrain and mapped city layers", async (t) => {
  let data;
  try {
    data = await readFile("world/south-west/ondo/akure/akure-south/city.glb");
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
  assert.equal(scene.userData.buildings, 50257);
  const terrain = scene.getObjectByName("Terrain").geometry;
  assert.equal(terrain.attributes.position.count, 436 * 276);
  assert.ok(terrain.boundingBox.min.y < 0 && terrain.boundingBox.max.y > 0);
  assert.ok(scene.userData.landmarks["Akure Central Mosque"]);
  for (const mesh of scene.children) {
    const { attributes, index } = mesh.geometry;
    assert.equal(attributes.position.count, attributes.color.count);
    assert.ok(index.count > 0 && index.count % 3 === 0);
    assert.ok(index.array.every((i) => i < attributes.position.count));
    assert.ok(attributes.position.array.every(Number.isFinite));
  }
});
