import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ajv from "ajv/dist/2020.js";
import {
  analyzeRgbFrame,
  buildSceneFromVideoManifest,
  inferEnvironmentFromFrames,
  parseIso6709,
} from "../packages/world-sdk/video-scene.ts";
import { district } from "../packages/world-sdk/render.ts";
import {
  ingestVideoToScene,
  refineSceneFromObservations,
} from "../pipeline/video-to-scene.mjs";
import { createMcpRuntime } from "../mcp/server.mjs";

const videoSchema = JSON.parse(
  readFileSync(
    new URL("../schemas/video-scene.schema.json", import.meta.url),
    "utf8",
  ),
);
const ajv = new Ajv({ allErrors: true, strict: false });
const validateVideoManifest = ajv.compile(videoSchema);

test("ISO-6709 GPS parser and RGB environmental frame analyzer work deterministically", () => {
  assert.deepEqual(parseIso6709("+07.2365+005.2144+351.2/"), {
    lat: 7.2365,
    lng: 5.2144,
    altMeters: 351.2,
  });
  assert.equal(parseIso6709("not-gps"), null);

  // Synthetic 8x6 frame: bright blue sky on top 2 rows, lush green foliage below
  const w = 8,
    h = 6;
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      if (y < 2) {
        rgb[i] = 160;
        rgb[i + 1] = 205;
        rgb[i + 2] = 245;
      } else {
        rgb[i] = 45;
        rgb[i + 1] = 155;
        rgb[i + 2] = 50;
      }
    }
  }
  const metrics = analyzeRgbFrame(rgb, w, h, 3);
  assert.ok(metrics.skyRatio > 0.8);
  assert.ok(metrics.greenRatio > 0.5);
  const env = inferEnvironmentFromFrames([
    { index: 0, timeSeconds: 0, ...metrics },
  ]);
  assert.ok(env.canopyDensity > 0.8);
  assert.equal(env.weather, "clear");
});

test("video-to-scene pipeline ingests a real MP4, extracts keyframes, builds a valid 3D scene, and refines via observations", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "buildng-video-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const res = ingestVideoToScene({
    input: "public/films/distance.mp4",
    place: "Akure Shopping Mall",
    name: "Igbatoro Mall Video Test",
    maxFrames: 4,
    outDir: dir,
  });
  assert.equal(
    validateVideoManifest(res.manifest),
    true,
    JSON.stringify(validateVideoManifest.errors),
  );
  assert.equal(existsSync(res.placePath), true);
  assert.equal(existsSync(res.layoutPath), true);
  assert.equal(existsSync(res.contactSheet), true);
  assert.ok(res.manifest.frames.length >= 2);
  assert.ok(res.street.layout.objects.length >= 6);

  // Generated layout builds finite Three.js geometry without errors
  const meshGroup = district(res.street.layout);
  assert.ok(meshGroup.children.length > 0);

  // Refine with explicit visual observations (e.g., from Vision AI / MCP)
  const refined = refineSceneFromObservations(res.manifestPath, {
    scene: {
      roadWidthMetres: 12,
      buildings: [
        {
          label: "Mall Main Block",
          side: "left",
          alongMetres: 0,
          setbackMetres: 8,
          widthMetres: 40,
          depthMetres: 28,
          heightMetres: 14,
        },
        {
          label: "Plaza Shops",
          side: "right",
          alongMetres: 10,
          setbackMetres: 6,
          widthMetres: 22,
          depthMetres: 14,
          heightMetres: 7.5,
        },
      ],
      walls: [{ side: "right", startMetres: -25, endMetres: 25, setbackMetres: 4 }],
    },
  });
  const buildings = refined.street.layout.objects.filter(
    (o) => o.type === "surface" && o.kind === "building",
  );
  assert.equal(buildings.length, 2);
  assert.equal(buildings[0].height, 14);

  // MCP tool exposure check
  const mcp = createMcpRuntime({
    liveConfigPath: join(dir, "live.json"),
    configsDir: join(dir, "configs"),
  });
  const toolNames = mcp.tools.map((x) => x.name);
  assert.ok(toolNames.includes("ingest_video_to_scene"));
  assert.ok(toolNames.includes("refine_scene_from_observations"));
  const directBuilt = buildSceneFromVideoManifest(refined.manifest);
  assert.equal(directBuilt.place.id, refined.street.place.id);
});
