import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { roadNetwork } from "../packages/city-engine/network.ts";
import { simulate } from "../packages/city-engine/scenarios.ts";

// Both the browser and warehouse compute results from the same road snapshot.
// Only the scenario input is taken from an export.
export function modelRuns(db, exports) {
  if (!exports.length) return;
  const data = new URL(
    "../world/south-west/ondo/akure/roads.json.gz",
    import.meta.url,
  );
  const network = roadNetwork(JSON.parse(gunzipSync(readFileSync(data))));
  const insert = db.prepare(
    "INSERT INTO model_run VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  );
  for (const { id, input } of exports) {
    const result = simulate(network, input);
    const { baseline: a, alternative: b, onTime } = result;
    insert.run(
      id,
      input.experience,
      JSON.stringify(input),
      result.snapshot,
      result.directMetres,
      a?.minutes ?? null,
      b?.minutes ?? null,
      onTime?.[0] ?? null,
      onTime?.[1] ?? null,
      result.labels[0],
      result.labels[1],
      result.assumption,
      JSON.stringify(result.drive),
      JSON.stringify(result.dashboard ?? []),
    );
  }
}
