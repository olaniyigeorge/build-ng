import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { roadNetwork } from "../packages/city-engine/network.ts";
import { simulate, experiences } from "../packages/city-engine/scenarios.ts";
import { routeTrack, cueAt } from "../packages/city-engine/track.ts";
import catalog from "../world/south-west/ondo/akure/experiences.json" with { type: "json" };
import parks from "../warehouse/scenarios/benin-garage-parks.json" with { type: "json" };
import health from "../warehouse/scenarios/ijapo-health.json" with { type: "json" };
import school from "../warehouse/scenarios/ijapo-school.json" with { type: "json" };

const network = roadNetwork(
  JSON.parse(
    gunzipSync(
      readFileSync(
        new URL(
          "../world/south-west/ondo/akure/roads.json.gz",
          import.meta.url,
        ),
      ),
    ),
  ),
);

test("managed parks compare services without modifying road travel or cached routes", () => {
  for (const service of catalog.parks.services) {
    const input = { ...parks.input, service };
    const { baseline, alternative, dashboard, drive } = simulate(
      network,
      input,
    );
    assert.equal(baseline.waitMinutes, service.boarding + service.interval / 2);
    assert.equal(
      alternative.waitMinutes,
      service.bayBoarding + service.managedInterval / 2,
    );
    const direct = network.route(input.from, input.to, drive);
    assert.equal(direct.waitMinutes, undefined);
    assert.equal(direct.minutes + alternative.waitMinutes, alternative.minutes);
    assert.deepEqual(baseline.points, alternative.points);
    assert.equal(
      dashboard.find((row) => row.id === "seats").after,
      (service.seats * 60) / service.managedInterval,
    );
  }
  const r = simulate(network, parks.input);
  assert.equal(r.baseline.minutes - r.alternative.minutes, 4.5);
  assert.deepEqual(
    r.dashboard.map(({ before, after }) => [before, after]),
    [
      [11.5, 7],
      [56, 84],
      [16, 0],
    ],
  );
  assert.throws(
    () =>
      simulate(network, {
        ...parks.input,
        service: { ...parks.input.service, managedInterval: 0 },
      }),
    /Invalid service/,
  );
});

test("health staffing measures example shifts independently of travel and fictional alumni", () => {
  const result = simulate(network, health.input);
  assert.ok(result.alternative.minutes > result.baseline.minutes);
  const staffing = {
    ...health.input.staffing,
    plannedDoctors: 0,
    plannedNurses: 1,
  };
  const changed = simulate(network, { ...health.input, staffing });
  assert.equal(result.baseline.minutes, changed.baseline.minutes);
  assert.equal(result.dashboard.find((row) => row.id === "hours").after, 72);
  assert.equal(changed.dashboard.find((row) => row.id === "hours").after, 8);
  assert.equal(catalog.health.profilesAreFictional, true);
  assert.throws(
    () =>
      simulate(network, {
        ...health.input,
        staffing: { ...staffing, hours: -1 },
      }),
    /Invalid staffing/,
  );
});

test("drone and marker share boarding, access links, turns and backwards seeking", () => {
  const a = { x: 0, z: 0 },
    b = { x: 100, z: 100 };
  const track = routeTrack(
    a,
    {
      points: [{ x: 100, z: 0 }, b],
      minutes: 15,
      elapsed: [10, 15],
      waitMinutes: 5,
    },
    b,
  );
  const start = track(0, 80);
  assert.deepEqual(start.marker, a);
  assert.deepEqual(track(4, 80).marker, a);
  assert.ok(start.eye.x < track(4, 80).eye.x);
  const turn = track(10, 80);
  assert.deepEqual(turn.marker, { x: 100, z: 0 });
  assert.ok(turn.eye.x < 100 && turn.eye.z < 0);
  assert.deepEqual(track(15, 80).marker, b);
  assert.deepEqual(track(7.5, 80).marker, { x: 50, z: 0 });
  assert.deepEqual(track(10, 80), turn);
  assert.deepEqual(track(90, 80).marker, b);
  assert.equal(simulate(network, school.input).alternative.waitMinutes, 5);
});

test("every experience has an ordered caption script with deterministic, literal substitution", () => {
  assert.deepEqual(
    Object.keys(catalog).sort(),
    Object.keys(experiences).sort(),
  );
  for (const { description, script } of Object.values(catalog)) {
    assert.ok(description.length > 0);
    assert.equal(script[0].at, 0);
    assert.ok(
      script.every(
        (line, i) =>
          line.text && line.at <= 1 && (!i || line.at > script[i - 1].at),
      ),
    );
  }
  const script = catalog.parks.script;
  assert.match(cueAt(script, 0.62, { seatsAfter: "84" }), /84 passenger/);
  assert.match(cueAt(script, 0.61, { kerbBefore: "16" }), /16 kerb/);
  assert.match(
    cueAt(script, 0, { service: "$&", from: "{to}" }),
    /^\$& at \{to\}/,
  );
});
