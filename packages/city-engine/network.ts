import { project } from "../world-sdk/coordinates.ts";
import type { Point } from "../world-sdk/places.ts";

export type NetworkData = {
  source: { timestamp_osm_base: string };
  nodes: [number, number][];
  // OSM way, road class, access bits (walk, drive forward, drive back), node indices
  ways: [number, string, number, number[]][];
};
export type XY = { x: number; z: number };
type Edge = {
  to: number;
  length: number;
  walk: boolean;
  drive: boolean;
  major: boolean;
  way: number;
};
export type Trip = {
  points: XY[];
  elapsed: number[];
  roadMetres: number;
  accessMetres: number;
  minutes: number;
  waitMinutes?: number;
  ways: number[];
};
export type Profile = {
  mode: "walk" | "drive";
  localKph: number;
  majorKph: number;
  walkKph: number;
};
const metres = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.z - b.z);

type Entry = { id: number; cost: number; priority: number };
class Queue {
  items: Entry[] = [];
  push(item: Entry) {
    let i = this.items.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].priority <= item.priority) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }
  pop() {
    const top = this.items[0],
      last = this.items.pop()!;
    if (this.items.length) {
      let i = 0;
      while (2 * i + 1 < this.items.length) {
        let j = 2 * i + 1;
        if (this.items[j + 1]?.priority < this.items[j].priority) j++;
        if (this.items[j].priority >= last.priority) break;
        this.items[i] = this.items[j];
        i = j;
      }
      this.items[i] = last;
    }
    return top;
  }
}

export function roadNetwork(data: NetworkData) {
  const nodes = data.nodes.map(([x, z]) => ({ x: x / 10, z: z / 10 }));
  const graph = nodes.map(() => [] as Edge[]);
  const access = new Uint8Array(nodes.length);
  for (const [way, kind, bits, path] of data.ways) {
    const major = /^(motorway|trunk|primary|secondary|tertiary)/.test(kind);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      const length = metres(nodes[a], nodes[b]);
      const edge = { length, major, way, walk: !!(bits & 1) };
      graph[a].push({ ...edge, to: b, drive: !!(bits & 2) });
      graph[b].push({ ...edge, to: a, drive: !!(bits & 4) });
      access[a] |= bits;
      access[b] |= (bits & 1) | ((bits & 2) << 1) | ((bits & 4) >> 1);
    }
  }
  function nearest(p: XY, mask: number) {
    let best = 300,
      id = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (!(access[i] & mask) || Math.abs(nodes[i].x - p.x) > best) continue;
      const d = metres(nodes[i], p);
      if (d < best) {
        best = d;
        id = i;
      }
    }
    return { id, distance: best };
  }
  // A* uses free travel at the fastest allowed speed as a lower bound.
  function route(start: Point, end: Point, p: Profile): Trip | null {
    if (
      ![p.localKph, p.majorKph, p.walkKph].every(
        (v) => Number.isFinite(v) && v > 0,
      )
    )
      throw Error("Invalid speed");
    const walk = p.mode === "walk";
    const a = nearest(project(start), walk ? 1 : 2),
      b = nearest(project(end), walk ? 1 : 4);
    if (a.id < 0 || b.id < 0) return null;
    const fastest = walk ? p.walkKph : Math.max(p.localKph, p.majorKph);
    const queue = new Queue();
    const costs = new Float64Array(nodes.length).fill(Infinity);
    const prev = new Int32Array(nodes.length).fill(-1);
    const via = new Float64Array(nodes.length);
    costs[a.id] = 0;
    queue.push({ id: a.id, cost: 0, priority: 0 });
    while (queue.items.length) {
      const { id, cost } = queue.pop();
      if (cost !== costs[id]) continue;
      if (id === b.id) {
        const points: XY[] = [],
          ways: number[] = [];
        let roadMetres = 0;
        for (let i = id; i >= 0; i = prev[i]) {
          points.push(nodes[i]);
          if (prev[i] >= 0) {
            roadMetres += metres(nodes[i], nodes[prev[i]]);
            if (ways.at(-1) !== via[i]) ways.push(via[i]);
          }
        }
        const accessMetres = a.distance + b.distance;
        const elapsed = [];
        for (let i = id; i >= 0; i = prev[i])
          elapsed.push(0.06 * (a.distance / p.walkKph + costs[i]));
        return {
          points: points.reverse(),
          elapsed: elapsed.reverse(),
          ways: ways.reverse(),
          roadMetres,
          accessMetres,
          minutes: 0.06 * (cost + accessMetres / p.walkKph),
        };
      }
      for (const edge of graph[id]) {
        if (!edge[p.mode]) continue;
        const speed = walk ? p.walkKph : edge.major ? p.majorKph : p.localKph;
        const next = cost + edge.length / speed;
        if (next >= costs[edge.to]) continue;
        costs[edge.to] = next;
        prev[edge.to] = id;
        via[edge.to] = edge.way;
        queue.push({
          id: edge.to,
          cost: next,
          priority: next + metres(nodes[edge.to], nodes[b.id]) / fastest,
        });
      }
    }
    return null;
  }
  // Reuse paths when the clock changes within a speed band or only capacity changes.
  const cache = new Map<string, Trip | null>();
  function cachedRoute(a: Point, b: Point, p: Profile) {
    const key = JSON.stringify([
      a.lat,
      a.lng,
      b.lat,
      b.lng,
      p.mode,
      p.localKph,
      p.majorKph,
      p.walkKph,
    ]);
    if (cache.has(key)) return cache.get(key)!;
    const result = route(a, b, p);
    if (cache.size >= 16) cache.delete(cache.keys().next().value!);
    cache.set(key, result);
    return result;
  }
  function paths() {
    return data.ways.map(([, , , path]) => path.map((i) => nodes[i]));
  }
  return {
    route: cachedRoute,
    paths,
    snapshot: data.source.timestamp_osm_base,
  };
}
export type Network = ReturnType<typeof roadNetwork>;
