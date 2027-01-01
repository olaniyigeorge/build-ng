// Build the lazy routing asset from an Overpass "out geom" highway extract.
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { project } from "../packages/world-sdk/coordinates.ts";

const input = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (input.remark || !input.elements?.length)
  throw Error("Incomplete highway extract");
const nodes = [],
  ways = [],
  ids = new Map();
const denied = (value) => ["private", "no", "permit"].includes(value);
for (const { tags: t, geometry, nodes: refs, id } of input.elements) {
  if (!t.highway || t.area === "yes") continue;
  const walk = !denied(t.foot ?? t.access) && !/^motorway/.test(t.highway);
  const drive =
    !denied(t.motorcar ?? t.motor_vehicle ?? t.vehicle ?? t.access) &&
    /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service|road)(_link)?$/.test(
      t.highway,
    );
  if (!walk && !drive) continue;
  const one = t.oneway ?? (t.junction === "roundabout" ? "yes" : "no");
  const mode =
    (walk ? 1 : 0) |
    (drive && one !== "-1" ? 2 : 0) |
    (drive && !["yes", "1", "true"].includes(one) ? 4 : 0);
  const path = refs.map((ref, i) => {
    if (!ids.has(ref)) {
      const { lat, lon } = geometry[i];
      const { x, z } = project({ lat, lng: lon });
      ids.set(ref, nodes.length);
      nodes.push([Math.round(x * 10), Math.round(z * 10)]);
    }
    return ids.get(ref);
  });
  ways.push([id, t.highway, mode, path]);
}
const source = input.osm3s;
const bytes = gzipSync(JSON.stringify({ source, nodes, ways }), { level: 9 });
writeFileSync(
  new URL("../world/south-west/ondo/akure/roads.json.gz", import.meta.url),
  bytes,
);
console.log({ vertices: nodes.length, ways: ways.length, bytes: bytes.length });
