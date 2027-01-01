import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv from "ajv/dist/2020.js";
import { akureUseCase } from "../packages/city-engine/akure-use-case.ts";
import {
  compileNaturalScript,
  speedAt,
  validateEngineConfig,
} from "../packages/city-engine/script-config.ts";

const schema = JSON.parse(
  readFileSync(
    new URL("../schemas/engine-config.schema.json", import.meta.url),
    "utf8",
  ),
);
const ajv = new Ajv({ allErrors: true, strict: false });
const validateSchema = ajv.compile(schema);

test("natural language script compiles to schema-valid recording config with speed ramp and custom captions", () => {
  const script = `
    Drone at 100m from Benin Garage to Akure Shopping Mall at 7:30am, minibus every 8 min, 45s recording, 1.5x speed, slow down to 0.5x at 70%, strava style
    0%: Departing Benin Garage from a managed bay.
    60%: Halfway down the corridor at {summary}.
    90%: Arriving at {to}.
  `;
  const config = compileNaturalScript(script, akureUseCase);
  assert.equal(validateSchema(config), true, JSON.stringify(validateSchema.errors));
  assert.equal(config.engine, "buildng-os-engine");
  assert.equal(config.useCase, "akure-city-lab");
  assert.equal(config.mode, "recording");
  assert.equal(config.scenario.experience, "parks");
  assert.equal(config.scenario.origin.name, "Benin Garage");
  assert.equal(config.scenario.destination.name, "Akure Shopping Mall");
  assert.equal(config.scenario.departure, 450);
  assert.equal(config.scenario.service?.name, "Minibus");
  assert.equal(config.scenario.service?.managedInterval, 8);
  assert.equal(config.camera.mode, "drone");
  assert.equal(config.camera.heightMetres, 100);
  assert.equal(config.playback.durationSeconds, 45);
  assert.equal(config.playback.speed, 1.5);
  assert.deepEqual(config.playback.speedRamp, [{ at: 0.7, speed: 0.5 }]);
  assert.equal(config.presentation.overlayMode, "overlay");
  assert.equal(config.presentation.style, "strava");
  assert.equal(config.presentation.watermark, "subtle");
  assert.equal(config.captions.length, 3);
  assert.equal(config.captions[1].at, 0.6);
  assert.equal(speedAt(1.5, 0.5, config.playback.speedRamp), 1.5);
  assert.equal(speedAt(1.5, 0.75, config.playback.speedRamp), 0.5);
});

test("natural language script compiles gameplay school shuttle and health scenarios", () => {
  const schoolCfg = compileNaturalScript(
    "Gameplay from Ijapo Estate to Oyemekun Grammar School at 7:20am with 45 children and 24 seats shuttle, 2x speed, loop, no watermark",
    akureUseCase,
  );
  assert.equal(validateSchema(schoolCfg), true);
  assert.equal(schoolCfg.mode, "gameplay");
  assert.equal(schoolCfg.scenario.experience, "school");
  assert.equal(schoolCfg.scenario.departure, 440);
  assert.equal(schoolCfg.scenario.children, 45);
  assert.equal(schoolCfg.scenario.seats, 24);
  assert.equal(schoolCfg.playback.speed, 2);
  assert.equal(schoolCfg.playback.loop, true);
  assert.equal(schoolCfg.presentation.watermark, "none");

  const healthCfg = compileNaturalScript(
    "Watchplay from 7.2512, 5.1951 to First Mercy Specialist Hospital at 5:30 pm with 5 doctors and 10 nurses on a 12 hour shift, overview, baked in video",
    akureUseCase,
  );
  assert.equal(validateSchema(healthCfg), true);
  assert.equal(healthCfg.mode, "watchplay");
  assert.equal(healthCfg.presentation.overlayMode, "baked");
  assert.equal(healthCfg.scenario.experience, "health");
  assert.equal(healthCfg.scenario.departure, 1050);
  assert.equal(healthCfg.scenario.staffing?.plannedDoctors, 5);
  assert.equal(healthCfg.scenario.staffing?.plannedNurses, 10);
  assert.equal(healthCfg.scenario.staffing?.hours, 12);
  assert.equal(healthCfg.camera.mode, "overview");
});

test("validateEngineConfig rejects invalid engine configs", () => {
  assert.throws(() => validateEngineConfig(null), /JSON object/);
  assert.throws(
    () => validateEngineConfig({ version: "2.0", engine: "other" }),
    /Expected version/,
  );
});
