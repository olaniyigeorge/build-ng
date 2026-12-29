import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { autoTerrain } from "../apps/world/auto-terrain.ts";
const grid = {
  source: "Mapzen Terrarium",
  zoom: 13,
  columns: 2,
  rows: 2,
  heights: [300, 301, 302, 303],
};
function place(id, lng) {
  return {
    place: { id, anchor: {} },
    layout: {
      type: "area",
      bounds: { north: 7.01, south: 7, east: lng + 0.001, west: lng },
    },
  };
}
function storage() {
  const db = new Map();
  return { getItem: (k) => db.get(k), setItem: (k, v) => db.set(k, v) };
}
test("missing terrain loads once for visible scenes and is reused across sessions", async () => {
  const store = storage(),
    a = place("one", 5),
    b = place("two", 6),
    demo = place("test/market-street-demo", 7);
  let loads = 0;
  const init = () =>
    autoTerrain(
      store,
      async () => {
        loads++;
        return grid;
      },
      () => {},
    );
  const loader = init();
  loader.show([a, b, demo]);
  loader.show([a, b, demo]);
  await flush();
  assert.equal(loads, 2);
  assert.equal(a.place.anchor.altMeters, 301.5);
  assert.equal(b.layout.terrain, grid);
  assert.equal(demo.layout.terrain, undefined);
  const reopened = place("one", 5);
  init().show([reopened]);
  await flush();
  assert.equal(loads, 2);
  assert.deepEqual(reopened.layout.terrain, grid);
});
test("failed terrain waits for retry and does not re-fetch on every view update", async () => {
  let loads = 0;
  const a = place("one", 5);
  const loader = autoTerrain(
    storage(),
    async () => {
      if (++loads === 1) throw Error("offline");
      return grid;
    },
    () => {},
  );
  loader.show([a]);
  await flush();
  assert.ok(loader.failed(a));
  loader.show([a]);
  await flush();
  assert.equal(loads, 1);
  loader.retry();
  await flush();
  assert.equal(a.layout.terrain, grid);
});
