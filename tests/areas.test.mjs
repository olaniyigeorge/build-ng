import { test } from "node:test";
import assert from "node:assert/strict";
import {
  areaScene,
  convertArea,
  fetchArea,
} from "../packages/world-sdk/import-map.ts";
import { frame } from "../packages/world-sdk/area.ts";
import { check } from "../packages/world-sdk/places.ts";
import { district } from "../packages/world-sdk/render.ts";
const bounds = { north: 7.001, south: 6.999, west: 4.999, east: 5.001 };
const way = (id, tags, points) => ({
  type: "way",
  id,
  tags,
  nodes: points.map(([lat, lon]) =>
    Math.round((lat - 7) * 1e6 + (lon - 5) * 1e9),
  ),
  geometry: points.map(([lat, lon]) => ({ lat, lon })),
});
const fixture = () => ({
  elements: [
    way(1, { highway: "residential" }, [
      [7, 4.998],
      [7, 5.002],
    ]),
    way(2, { building: "yes", "building:levels": "3" }, [
      [7, 5],
      [7, 5.002],
      [7.0004, 5.002],
      [7.0004, 5],
      [7, 5],
    ]),
    way(3, { natural: "water" }, [
      [6.9995, 5],
      [6.9996, 5.0005],
      [6.9998, 5],
      [6.9995, 5],
    ]),
    { type: "node", id: 9, tags: { natural: "tree" }, lat: 7, lon: 5.0003 },
    {
      type: "node",
      id: 10,
      tags: { shop: "books", name: "Do not store this tag" },
      lat: 7,
      lon: 5.0004,
    },
    { type: "node", id: 11, tags: { natural: "tree" }, lat: 7, lon: 5.002 },
  ],
});
test("visible map becomes a clipped, reloadable 3D area without pins", () => {
  const area = convertArea(fixture(), bounds);
  const scene = areaScene(area, "Block", "south-west", "Ondo", "Akure", "");
  assert.equal(scene.place.anchor.lat, 7);
  assert.deepEqual(scene.place.bounds, bounds);
  assert.equal(area.objects.length, 5);
  const road = area.objects.find((o) => o.kind === "road");
  const building = area.objects.find((o) => o.kind === "building");
  assert.ok(Math.abs(road.points[0][0] + frame(bounds).width / 2) < 0.001);
  assert.ok(Math.abs(building.height - 9.6) < 0.001);
  const text = JSON.stringify(scene);
  assert.ok(!text.includes("Do not store"));
  check(JSON.parse(text));
  const group = district(area);
  assert.ok(group.children.length >= 5);
  for (const mesh of group.children) {
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  road.points[0][0] = 500;
  assert.throws(() => check(scene));
});
test("empty and oversize map areas return useful errors", () => {
  assert.throws(() => convertArea({ elements: [] }, bounds), /No supported/);
  assert.throws(() => frame({ ...bounds, north: 7.04 }), /Zoom in/);
});
test("fallback requests the same map bounds after an outage", async (t) => {
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(url);
    return urls.length === 1
      ? new Response(null, { status: 503 })
      : Response.json(fixture());
  });
  const area = await fetchArea(bounds, new AbortController().signal);
  assert.equal(area.objects.length, 5);
  assert.ok(decodeURIComponent(urls[0]).includes("6.999,4.999,7.001,5.001"));
  assert.ok(urls[1].endsWith("4.999,6.999,5.001,7.001"));
});
