#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import Ajv from "ajv/dist/2020.js";
import { roadNetwork } from "../packages/city-engine/network.ts";
import { simulate } from "../packages/city-engine/scenarios.ts";
import { cueAt } from "../packages/city-engine/track.ts";
import { defaultUseCaseRegistry } from "../packages/city-engine/akure-use-case.ts";
import {
  compileNaturalScript,
  engineConfigToScenario,
  validateEngineConfig,
} from "../packages/city-engine/script-config.ts";
import {
  ingestVideoToScene,
  refineSceneFromObservations,
} from "../pipeline/video-to-scene.mjs";
import { validatePropertyAsset } from "../packages/world-sdk/properties.ts";
import { parseGoogleEarthUrl } from "../packages/world-sdk/location.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA_PATH = join(ROOT, "schemas/engine-config.schema.json");
const ROADS_PATH = join(ROOT, "world/south-west/ondo/akure/roads.json.gz");
const DEFAULT_PROPERTIES_PATH = join(
  ROOT,
  "world/south-west/ondo/akure/properties.json",
);

export function createMcpRuntime(options = {}) {
  const liveConfigPath =
    options.liveConfigPath ||
    process.env.BUILDNG_LIVE_CONFIG ||
    join(ROOT, "build/live-engine-config.json");
  const configsDir =
    options.configsDir || join(ROOT, "warehouse/configs");
  const propertiesPath = options.propertiesPath || DEFAULT_PROPERTIES_PATH;
  const registry = defaultUseCaseRegistry();
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validateSchema = ajv.compile(schema);

  let cachedNetwork;
  function getNetwork() {
    if (!cachedNetwork) {
      const raw = gunzipSync(readFileSync(ROADS_PATH)).toString("utf8");
      cachedNetwork = roadNetwork(JSON.parse(raw));
    }
    return cachedNetwork;
  }

  function assertValidConfig(config) {
    const valid = validateSchema(config);
    if (!valid) {
      const msg = (validateSchema.errors || [])
        .map((e) => `${e.instancePath || "/"} ${e.message}`)
        .join("; ");
      throw Error("Engine config schema validation failed: " + msg);
    }
    return validateEngineConfig(config);
  }

  function runSimulation(config) {
    const valid = assertValidConfig(config);
    const network = getNetwork();
    const scenario = engineConfigToScenario(valid);
    const result = simulate(network, scenario);
    const km = (m) => (m / 1000).toFixed(2) + " km";
    const [base, alt] = [result.baseline, result.alternative];
    let summary = km(result.directMetres) + " straight line";
    if (
      (scenario.experience === "transport" || scenario.experience === "parks") &&
      base &&
      alt
    ) {
      const delta = alt.minutes - base.minutes;
      summary =
        Math.abs(delta) < 0.05
          ? "No change in modelled time"
          : (delta > 0 ? "+" : "") + delta.toFixed(1) + " min per trip";
    }
    if (scenario.experience === "school" && result.onTime) {
      summary =
        result.onTime.join(" → ") + " of " + scenario.children + " by 08:00";
    }
    const tokens = {
      from: valid.scenario.origin.name,
      to: valid.scenario.destination.name,
      summary,
      direct: km(result.directMetres),
      limit: String(scenario.localLimit),
      service: scenario.service?.name ?? "",
    };
    for (const row of result.dashboard ?? []) {
      tokens[row.id + "Before"] = String(+row.before.toFixed(1));
      tokens[row.id + "After"] = String(+row.after.toFixed(1));
    }
    const resolvedCaptions = valid.captions.map((cue) => ({
      at: cue.at,
      text: cueAt([cue], 1, tokens),
    }));
    return {
      summary,
      directMetres: Math.round(result.directMetres),
      labels: result.labels,
      baseline: base
        ? {
            minutes: +base.minutes.toFixed(2),
            roadMetres: Math.round(base.roadMetres),
            accessMetres: Math.round(base.accessMetres),
            waitMinutes: base.waitMinutes ?? 0,
          }
        : null,
      alternative: alt
        ? {
            minutes: +alt.minutes.toFixed(2),
            roadMetres: Math.round(alt.roadMetres),
            accessMetres: Math.round(alt.accessMetres),
            waitMinutes: alt.waitMinutes ?? 0,
          }
        : null,
      dashboard: result.dashboard ?? null,
      onTime: result.onTime ?? null,
      resolvedCaptions,
      assumption: result.assumption,
      snapshot: result.snapshot,
    };
  }

  function writeLiveConfig(config) {
    const valid = assertValidConfig(config);
    mkdirSync(dirname(liveConfigPath), { recursive: true });
    const payload = {
      revision: Date.now(),
      updatedAt: new Date().toISOString(),
      config: valid,
    };
    writeFileSync(liveConfigPath, JSON.stringify(payload, null, 2) + "\n");
    return payload;
  }

  function readLiveConfig() {
    if (!existsSync(liveConfigPath)) {
      return { revision: 0, updatedAt: null, config: null };
    }
    return JSON.parse(readFileSync(liveConfigPath, "utf8"));
  }

  function saveNamedConfig(slug, config) {
    const clean = String(slug || "")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!clean) throw Error("saveAs must contain alphanumeric characters");
    const valid = assertValidConfig(config);
    mkdirSync(configsDir, { recursive: true });
    const target = join(configsDir, clean + ".json");
    writeFileSync(target, JSON.stringify(valid, null, 2) + "\n");
    return target;
  }

  const tools = [
    {
      name: "list_use_cases",
      description:
        "List civic/spatial use cases registered on top of the open-source BuildNG 3D engine (e.g., akure-city-lab), along with their available experiences and place counts.",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
    {
      name: "search_places",
      description:
        "Search georeferenced places, motor parks, schools, or hospitals in a BuildNG use case directory.",
      inputSchema: {
        type: "object",
        properties: {
          useCase: {
            type: "string",
            default: "akure-city-lab",
            description: "Use-case slug (default: akure-city-lab).",
          },
          query: {
            type: "string",
            description: "Place name or keyword to search.",
          },
          filter: {
            type: "string",
            enum: ["all", "station", "school", "hospital"],
            default: "all",
          },
          limit: { type: "integer", minimum: 1, maximum: 50, default: 10 },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
    {
      name: "compile_natural_script",
      description:
        "Compile a natural-language script into a validated BuildNG OS Engine JSON config for recording, gameplay, or watchplay mode. Also simulates the scenario on the road network and can apply it directly to the live engine or save it to disk.",
      inputSchema: {
        type: "object",
        properties: {
          script: {
            type: "string",
            description:
              "Natural language description of the route, scenario, camera, playback speed/ramps, Strava HUD style, and optional timed captions.",
          },
          useCase: { type: "string", default: "akure-city-lab" },
          mode: {
            type: "string",
            enum: ["recording", "gameplay", "watchplay"],
            description: "Optional override for engine mode.",
          },
          applyToEngine: {
            type: "boolean",
            default: false,
            description:
              "If true, writes the compiled config to the live BuildNG engine sync file so an open browser viewer loads it automatically.",
          },
          saveAs: {
            type: "string",
            description:
              "Optional slug to save the generated JSON config under warehouse/configs/<slug>.json.",
          },
        },
        required: ["script"],
        additionalProperties: false,
      },
    },
    {
      name: "create_engine_config",
      description:
        "Validate, simulate, and optionally save or push a structured BuildNG OS Engine JSON config directly.",
      inputSchema: {
        type: "object",
        properties: {
          config: {
            type: "object",
            description: "Complete EngineConfig JSON matching schemas/engine-config.schema.json.",
          },
          applyToEngine: { type: "boolean", default: false },
          saveAs: { type: "string" },
        },
        required: ["config"],
        additionalProperties: false,
      },
    },
    {
      name: "simulate_config",
      description:
        "Simulate a BuildNG EngineConfig JSON on the open-source city engine and return modelled travel times, distances, dashboard metrics, and resolved timed captions.",
      inputSchema: {
        type: "object",
        properties: {
          config: { type: "object" },
        },
        required: ["config"],
        additionalProperties: false,
      },
    },
    {
      name: "set_live_engine_config",
      description:
        "Push a validated BuildNG EngineConfig JSON to the live running engine so the 3D browser viewer updates its scenario, camera, speed, captions, and HUD.",
      inputSchema: {
        type: "object",
        properties: {
          config: { type: "object" },
        },
        required: ["config"],
        additionalProperties: false,
      },
    },
    {
      name: "get_live_engine_config",
      description:
        "Read the currently active live BuildNG EngineConfig JSON pushed to the running engine.",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
    {
      name: "ingest_video_to_scene",
      description:
        "Run the BuildNG video-to-scene reconstruction pipeline on a local real-life video (social media clip, phone walkthrough, drone clip, or BuildNG Reference ZIP). Extracts keyframes, builds a contact sheet, infers daylight/canopy/surface environment, and synthesizes a schema-valid BuildNG 3D scene (place.json + base/layout.json).",
      inputSchema: {
        type: "object",
        properties: {
          input: {
            type: "string",
            description: "Path to a local video file (.mp4/.mov/.webm) or BuildNG Reference ZIP.",
          },
          url: {
            type: "string",
            description: "Optional social media video URL (requires yt-dlp installed locally).",
          },
          name: { type: "string", description: "Scene name (e.g., 'Oba Adesida Road South')." },
          place: {
            type: "string",
            description: "Optional Akure place name to georeference when video lacks GPS EXIF.",
          },
          lat: { type: "number" },
          lng: { type: "number" },
          zone: { type: "string", default: "south-west" },
          state: { type: "string", default: "Ondo" },
          city: { type: "string", default: "Akure" },
          bearingDeg: { type: "number" },
          roadWidthMetres: { type: "number" },
          maxFrames: { type: "integer", minimum: 2, maximum: 36, default: 12 },
          writeToWorld: {
            type: "boolean",
            default: false,
            description: "If true, writes place.json + base/layout.json directly under world/<zone>/<state>/<city>/<slug>/.",
          },
          notes: { type: "string" },
        },
        additionalProperties: false,
      },
    },
    {
      name: "refine_scene_from_observations",
      description:
        "Refine a reconstructed BuildNG 3D scene using detailed visual observations extracted from video keyframes (exact building heights/setbacks, trees, streetlights, walls, road width, lighting/surface environment).",
      inputSchema: {
        type: "object",
        properties: {
          manifestPath: {
            type: "string",
            description: "Path to reconstruction.json returned by ingest_video_to_scene.",
          },
          location: { type: "object" },
          environment: { type: "object" },
          scene: { type: "object" },
          writeToWorld: { type: "boolean", default: false },
        },
        required: ["manifestPath"],
        additionalProperties: false,
      },
    },
    {
      name: "list_properties",
      description:
        "List developed properties/buildings in the 3D world along with their available assets (video-within interior tours, video-around surround tours, photos, floorplans, and links).",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional search filter." },
          category: { type: "string" },
        },
        additionalProperties: false,
      },
    },
    {
      name: "attach_property_asset",
      description:
        "Attach a new video tour (video-within or video-around), photo, floorplan, document, or link asset to a developed property so clicking that building in 3D displays it.",
      inputSchema: {
        type: "object",
        properties: {
          propertyId: { type: "string" },
          asset: {
            type: "object",
            properties: {
              id: { type: "string" },
              kind: {
                type: "string",
                enum: [
                  "video-within",
                  "video-around",
                  "photo",
                  "floorplan",
                  "document",
                  "link",
                ],
              },
              title: { type: "string" },
              url: { type: "string" },
              poster: { type: "string" },
              durationSeconds: { type: "number" },
              description: { type: "string" },
            },
            required: ["id", "kind", "title", "url"],
            additionalProperties: false,
          },
        },
        required: ["propertyId", "asset"],
        additionalProperties: false,
      },
    },
    {
      name: "parse_google_earth_url",
      description:
        "Parse a Google Earth Web 3D URL (lat, lng, altitude, camera distance, heading, tilt, and Knowledge Graph entity ID) and return ready-to-use BuildNG coordinates, camera framing, and OSM import bounds.",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full https://earth.google.com/web/@... URL." },
        },
        required: ["url"],
        additionalProperties: false,
      },
    },
  ];

  const resources = [
    {
      uri: "buildng://schema/engine-config",
      name: "BuildNG Engine Config JSON Schema",
      mimeType: "application/json",
    },
    {
      uri: "buildng://use-case/akure-city-lab",
      name: "Akure City Lab Use Case",
      mimeType: "application/json",
    },
    {
      uri: "buildng://engine/live-config",
      name: "Live Engine Config",
      mimeType: "application/json",
    },
  ];

  function callTool(name, args = {}) {
    if (name === "list_use_cases") {
      return {
        engine: "buildng-os-engine",
        version: "1.0",
        useCases: registry.list(),
      };
    }
    if (name === "search_places") {
      const ucId = args.useCase || "akure-city-lab";
      const matches = registry.searchPlaces(
        ucId,
        String(args.query || ""),
        args.filter || "all",
        args.limit || 10,
      );
      return { useCase: ucId, count: matches.length, places: matches };
    }
    if (name === "compile_natural_script") {
      const ucId = args.useCase || "akure-city-lab";
      const uc = registry.get(ucId);
      if (!uc) throw Error(`Unknown use case: ${ucId}`);
      const config = assertValidConfig(
        compileNaturalScript(String(args.script || ""), uc, {
          ...(args.mode ? { mode: args.mode } : {}),
        }),
      );
      const simulation = runSimulation(config);
      const live = args.applyToEngine ? writeLiveConfig(config) : undefined;
      const savedPath = args.saveAs
        ? saveNamedConfig(args.saveAs, config)
        : undefined;
      const url = `/?lab=1&scenario=${encodeURIComponent(config.scenario.experience)}`;
      return {
        config,
        simulation,
        url,
        ...(live ? { liveRevision: live.revision } : {}),
        ...(savedPath ? { savedPath } : {}),
      };
    }
    if (name === "create_engine_config") {
      const config = assertValidConfig(args.config);
      const simulation = runSimulation(config);
      const live = args.applyToEngine ? writeLiveConfig(config) : undefined;
      const savedPath = args.saveAs
        ? saveNamedConfig(args.saveAs, config)
        : undefined;
      return {
        config,
        simulation,
        ...(live ? { liveRevision: live.revision } : {}),
        ...(savedPath ? { savedPath } : {}),
      };
    }
    if (name === "simulate_config") {
      return runSimulation(args.config);
    }
    if (name === "set_live_engine_config") {
      const payload = writeLiveConfig(args.config);
      const simulation = runSimulation(payload.config);
      return { ...payload, simulation };
    }
    if (name === "get_live_engine_config") {
      return readLiveConfig();
    }
    if (name === "ingest_video_to_scene") {
      const res = ingestVideoToScene(args);
      return {
        placeId: res.street.place.id,
        sceneDir: res.sceneDir,
        placePath: res.placePath,
        layoutPath: res.layoutPath,
        manifestPath: res.manifestPath,
        contactSheet: res.contactSheet,
        framesDir: res.framesDir,
        framesExtracted: res.manifest.frames.length,
        environment: res.manifest.environment,
        objectsBuilt: res.street.layout.objects.length,
        photogrammetry: res.manifest.photogrammetry,
      };
    }
    if (name === "refine_scene_from_observations") {
      const res = refineSceneFromObservations(args.manifestPath, {
        location: args.location,
        environment: args.environment,
        scene: args.scene,
        writeToWorld: args.writeToWorld,
      });
      return {
        placeId: res.street.place.id,
        sceneDir: res.sceneDir,
        placePath: res.placePath,
        layoutPath: res.layoutPath,
        manifestPath: res.manifestPath,
        environment: res.manifest.environment,
        objectsBuilt: res.street.layout.objects.length,
      };
    }
    if (name === "list_properties") {
      const data = JSON.parse(readFileSync(propertiesPath, "utf8"));
      let items = data.properties || [];
      if (args.query) {
        const q = String(args.query).toLowerCase();
        items = items.filter((p) =>
          (p.name + " " + (p.summary || "") + " " + (p.location?.address || ""))
            .toLowerCase()
            .includes(q),
        );
      }
      if (args.category) {
        items = items.filter((p) => p.category === args.category);
      }
      return { count: items.length, properties: items };
    }
    if (name === "attach_property_asset") {
      const data = JSON.parse(readFileSync(propertiesPath, "utf8"));
      const prop = (data.properties || []).find(
        (p) => p.id === args.propertyId,
      );
      if (!prop) throw Error(`Unknown propertyId: ${args.propertyId}`);
      const asset = validatePropertyAsset(args.asset);
      prop.assets = [
        ...(prop.assets || []).filter((a) => a.id !== asset.id),
        asset,
      ];
      writeFileSync(propertiesPath, JSON.stringify(data, null, 2) + "\n");
      return { propertyId: prop.id, totalAssets: prop.assets.length, asset };
    }
    if (name === "parse_google_earth_url") {
      const view = parseGoogleEarthUrl(String(args.url || ""));
      if (!view) throw Error("Expected a valid https://earth.google.com/web/@... URL");
      const halfMetres = Math.max(80, Math.min(700, (view.distanceMetres ?? 400) * 0.35));
      const dLat = halfMetres / 111320;
      const dLng =
        halfMetres /
        (111320 * Math.max(0.1, Math.cos((view.point.lat * Math.PI) / 180)));
      return {
        ...view,
        suggestedBounds: {
          north: +(view.point.lat + dLat).toFixed(6),
          south: +(view.point.lat - dLat).toFixed(6),
          east: +(view.point.lng + dLng).toFixed(6),
          west: +(view.point.lng - dLng).toFixed(6),
        },
      };
    }
    throw Error(`Unknown tool: ${name}`);
  }

  function readResource(uri) {
    if (uri === "buildng://schema/engine-config") {
      return {
        uri,
        mimeType: "application/json",
        text: JSON.stringify(schema, null, 2),
      };
    }
    if (uri === "buildng://use-case/akure-city-lab") {
      const uc = registry.get("akure-city-lab");
      return {
        uri,
        mimeType: "application/json",
        text: JSON.stringify(
          {
            id: uc.id,
            name: uc.name,
            region: uc.region,
            description: uc.description,
            defaultOrigin: uc.defaultOrigin,
            defaultDestination: uc.defaultDestination,
            placeCount: uc.places.length,
            experiences: uc.experiences,
          },
          null,
          2,
        ),
      };
    }
    if (uri === "buildng://engine/live-config") {
      return {
        uri,
        mimeType: "application/json",
        text: JSON.stringify(readLiveConfig(), null, 2),
      };
    }
    throw Error(`Unknown resource: ${uri}`);
  }

  function handleMessage(msg) {
    if (!msg || typeof msg !== "object") return null;
    const { id, method, params } = msg;
    const ok = (result) =>
      id === undefined ? null : { jsonrpc: "2.0", id, result };
    const fail = (code, message) =>
      id === undefined
        ? null
        : { jsonrpc: "2.0", id, error: { code, message } };
    try {
      if (method === "initialize") {
        return ok({
          protocolVersion: params?.protocolVersion || "2024-11-05",
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: {
            name: "buildng-os-engine-mcp",
            version: "1.0.0",
          },
        });
      }
      if (method === "notifications/initialized") return null;
      if (method === "ping") return ok({});
      if (method === "tools/list") return ok({ tools });
      if (method === "tools/call") {
        const result = callTool(params?.name, params?.arguments || {});
        return ok({
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
          structuredContent: result,
        });
      }
      if (method === "resources/list") return ok({ resources });
      if (method === "resources/read") {
        return ok({ contents: [readResource(params?.uri)] });
      }
      return fail(-32601, `Method not found: ${method}`);
    } catch (err) {
      if (method === "tools/call") {
        return ok({
          isError: true,
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
        });
      }
      return fail(-32000, err instanceof Error ? err.message : String(err));
    }
  }

  return { tools, resources, callTool, readResource, handleMessage };
}

function startStdioServer() {
  const runtime = createMcpRuntime();
  let buffer = "";
  const write = (payload) => {
    if (!payload) return;
    process.stdout.write(JSON.stringify(payload) + "\n");
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        const reply = runtime.handleMessage(msg);
        if (reply) write(reply);
      } catch (err) {
        write({
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32700,
            message: "Parse error: " + (err instanceof Error ? err.message : String(err)),
          },
        });
      }
    }
  });
}

if (import.meta.main) {
  startStdioServer();
}
