import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  createJourneyRecorder,
  emptyInput,
  sampleJourney,
  stepManualCamera,
  validateJourney,
} from "../packages/world-sdk/journey.ts";

test("manual game controls move forward, turn, sprint, and follow terrain height", () => {
  const slope = (x, z) => 20 + x * 0.1 - z * 0.05;
  const pos = new T.Vector3(0, 23.5, 0);
  const target = new T.Vector3(0, 22, -15);
  const input = emptyInput();
  input.forward = true;
  input.sprint = true;

  const step = stepManualCamera(pos, target, input, "drive", 0.1, slope);
  assert.equal(step.moved, true);
  assert.ok(pos.z < -2.5, "expected sprint forward motion along -Z");
  assert.ok(
    Math.abs(pos.y - (slope(pos.x, pos.z) + 3.5)) < 1e-5,
    "drive mode must stay locked 3.5m above terrain",
  );

  // Drone mode can ascend freely and clamps safely above ground
  const dronePos = new T.Vector3(0, 30, 0);
  const droneTarget = new T.Vector3(0, 28, -15);
  const upInput = emptyInput();
  upInput.up = true;
  stepManualCamera(dronePos, droneTarget, upInput, "drone", 0.1, slope);
  assert.ok(dronePos.y > 31.5);

  const downInput = emptyInput();
  downInput.down = true;
  dronePos.y = 21;
  stepManualCamera(dronePos, droneTarget, downInput, "drone", 0.1, slope);
  assert.ok(dronePos.y >= slope(0, 0) + 3.5);
});

test("journey recorder captures manual paths and replays deterministically with scrubbing", () => {
  const origin = { lat: 7.2365, lng: 5.2144 };
  const rec = createJourneyRecorder("Akure Drive", "drive", origin, 0.1);
  rec.capture(0, new T.Vector3(0, 10, 0), new T.Vector3(0, 9, -15), true);
  rec.capture(1, new T.Vector3(0, 10, -20), new T.Vector3(0, 9, -35), true);
  rec.capture(2, new T.Vector3(20, 12, -20), new T.Vector3(35, 11, -20), true);
  const journey = validateJourney(rec.finish());

  assert.equal(journey.durationSeconds, 2);
  assert.equal(journey.distanceMetres, 40);
  assert.equal(journey.samples.length, 3);

  const mid = sampleJourney(journey, 0.5);
  assert.ok(Math.abs(mid.position.z - -10) < 1e-6);
  const turn = sampleJourney(journey, 1.5);
  assert.ok(Math.abs(turn.position.x - 10) < 1e-6);
  assert.ok(Math.abs(turn.position.y - 11) < 1e-6);
  // Backwards scrubbing returns identical pose
  assert.deepEqual(
    sampleJourney(journey, 0.5).position.toArray(),
    mid.position.toArray(),
  );
  assert.throws(() => validateJourney({ version: "2.0" }), /Expected version/);
});
