import {
  attachTerrain,
  footprint,
  type Terrain,
} from "../../packages/world-sdk/terrain.ts";
import type { Street } from "../../packages/world-sdk/places.ts";

// Cache only the grid. Opening a place must not shadow future repository edits.
export function autoTerrain(
  storage: Storage,
  load: (s: Street) => Promise<Terrain>,
  update: () => void,
) {
  const failed = new WeakSet<Street>();
  const pending = new Set<Street>();
  let visible: Street[] = [];
  let running = 0;
  function pump() {
    while (running < 2) {
      const street = visible.find(
        (s) =>
          !s.layout.terrain &&
          !s.place.id.endsWith("/market-street-demo") &&
          !pending.has(s) &&
          !failed.has(s),
      );
      if (!street) return;
      pending.add(street);
      running++;
      void resolve(street);
    }
  }
  async function resolve(street: Street) {
    await Promise.resolve();
    const key = "buildng:terrain:" + JSON.stringify(footprint(street.layout));
    try {
      try {
        const cached = storage.getItem(key);
        if (cached) attachTerrain(street, JSON.parse(cached));
      } catch {
        /* A missing or invalid cache entry can be downloaded again. */
      }
      if (!street.layout.terrain) {
        const grid = await load(street);
        attachTerrain(street, grid);
        try {
          storage.setItem(key, JSON.stringify(grid));
        } catch {
          /* Keep in memory if storage is full. */
        }
      }
    } catch {
      failed.add(street);
    } finally {
      pending.delete(street);
      running--;
      pump();
      if (visible.includes(street)) update();
    }
  }
  return {
    show(items: Street[]) {
      visible = items;
      pump();
    },
    retry(items = visible) {
      items.forEach((item) => failed.delete(item));
      pump();
    },
    failed: (item: Street) => failed.has(item),
  };
}
