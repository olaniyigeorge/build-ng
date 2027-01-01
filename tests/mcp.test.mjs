import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMcpRuntime } from "../mcp/server.mjs";

test("MCP server initializes, lists tools/resources, compiles natural scripts, simulates, and updates live engine config", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "buildng-mcp-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const liveConfigPath = join(dir, "live-engine-config.json");
  const configsDir = join(dir, "configs");
  const mcp = createMcpRuntime({ liveConfigPath, configsDir });

  // Protocol initialize
  const init = mcp.handleMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2024-11-05" },
  });
  assert.equal(init.result.serverInfo.name, "buildng-os-engine-mcp");

  // List tools & resources
  const toolsRes = mcp.handleMessage({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
  });
  const toolNames = toolsRes.result.tools.map((x) => x.name);
  assert.ok(toolNames.includes("compile_natural_script"));
  assert.ok(toolNames.includes("set_live_engine_config"));
  assert.ok(toolNames.includes("list_use_cases"));

  const resList = mcp.handleMessage({
    jsonrpc: "2.0",
    id: 3,
    method: "resources/list",
  });
  assert.equal(resList.result.resources.length, 3);

  // List use cases (Akure as a use case on the OS engine)
  const useCases = mcp.callTool("list_use_cases");
  assert.equal(useCases.engine, "buildng-os-engine");
  assert.equal(useCases.useCases[0].id, "akure-city-lab");
  assert.ok(useCases.useCases[0].placeCount > 100);

  // Search places
  const found = mcp.callTool("search_places", {
    query: "Benin Garage",
    filter: "station",
  });
  assert.equal(found.places[0].name, "Benin Garage");

  // Compile natural script -> recording JSON config + simulation + live sync + saved file
  const compiled = mcp.handleMessage({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      name: "compile_natural_script",
      arguments: {
        script:
          "Drone at 80m from Benin Garage to Akure Shopping Mall at 7:30am, minibus every 10 min, 30s recording, 1.5x speed",
        applyToEngine: true,
        saveAs: "akure-minibus-demo",
      },
    },
  });
  assert.equal(compiled.result.isError, undefined);
  const data = compiled.result.structuredContent;
  assert.equal(data.config.mode, "recording");
  assert.equal(data.config.scenario.experience, "parks");
  assert.ok(data.simulation.baseline.minutes > data.simulation.alternative.minutes);
  assert.ok(data.liveRevision > 0);
  assert.equal(existsSync(liveConfigPath), true);
  assert.equal(existsSync(join(configsDir, "akure-minibus-demo.json")), true);

  // Read live config back via tool and resource
  const live = mcp.callTool("get_live_engine_config");
  assert.equal(live.config.scenario.origin.name, "Benin Garage");

  const schemaRes = mcp.handleMessage({
    jsonrpc: "2.0",
    id: 5,
    method: "resources/read",
    params: { uri: "buildng://schema/engine-config" },
  });
  const parsedSchema = JSON.parse(schemaRes.result.contents[0].text);
  assert.equal(parsedSchema.title, "BuildNG OS Engine Run Config");

  // Saved JSON file matches schema-valid config
  const saved = JSON.parse(
    readFileSync(join(configsDir, "akure-minibus-demo.json"), "utf8"),
  );
  assert.equal(saved.playback.speed, 1.5);
});
