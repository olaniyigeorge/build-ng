import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ajv from "ajv/dist/2020.js";
import {
  resolveClickedProperty,
  validatePropertyAsset,
} from "../packages/world-sdk/properties.ts";
import {
  buildGoogleEarthUrl,
  parseGoogleEarthUrl,
  readLocation,
} from "../packages/world-sdk/location.ts";
import { createMcpRuntime } from "../mcp/server.mjs";
import catalog from "../world/south-west/ondo/akure/properties.json" with { type: "json" };
import directory from "../world/south-west/ondo/akure/places.json" with { type: "json" };

const schema = JSON.parse(
  readFileSync(
    new URL("../schemas/property.schema.json", import.meta.url),
    "utf8",
  ),
);
const ajv = new Ajv({ allErrors: true, strict: false });
const validateSchema = ajv.compile(schema);

test("every curated developed property in Akure matches property.schema.json", () => {
  assert.ok(catalog.properties.length >= 5);
  for (const prop of catalog.properties) {
    assert.equal(
      validateSchema(prop),
      true,
      prop.id + ": " + JSON.stringify(validateSchema.errors),
    );
  }
});

test("clicking a developed building resolves curated tours, mapped OSM places, or any structure", () => {
  // 1. Clicking near Akure Shopping Mall opens its rich developed card & video tours
  const mall = resolveClickedProperty(
    { lat: 7.2365, lng: 5.2144 },
    catalog.properties,
    directory.places,
    11.8,
  );
  assert.equal(mall.id, "akure-shopping-mall");
  assert.ok(mall.assets.some((a) => a.kind === "video-around"));

  // 2. Clicking a mapped OSM place without curated tours builds a mapped property card
  const police = resolveClickedProperty(
    { lat: 7.25181, lng: 5.20449 },
    catalog.properties,
    directory.places,
    7.2,
  );
  assert.equal(police.name, "A Division Police Station");
  assert.equal(police.category, "civic");
  assert.equal(police.specs.heightMetres, 7.2);
  assert.equal(police.specs.floors, 2);

  // 3. Clicking any other developed building still returns an interactive card
  const unnamed = resolveClickedProperty(
    { lat: 7.24123, lng: 5.19123 },
    catalog.properties,
    directory.places,
    9.9,
  );
  assert.equal(unnamed.name, "Developed Building");
  assert.equal(unnamed.specs.floors, 3);
  assert.ok(unnamed.assets.length >= 1);
});

test("MCP server lists developed properties and attaches Within/Around video tour assets", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "buildng-props-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const propsPath = join(dir, "properties.json");
  writeFileSync(propsPath, JSON.stringify(catalog, null, 2));

  const mcp = createMcpRuntime({
    liveConfigPath: join(dir, "live.json"),
    configsDir: join(dir, "configs"),
    propertiesPath: propsPath,
  });

  const listed = mcp.callTool("list_properties", { query: "mall" });
  assert.equal(listed.count, 1);
  assert.equal(listed.properties[0].id, "akure-shopping-mall");

  const attached = mcp.callTool("attach_property_asset", {
    propertyId: "akure-shopping-mall",
    asset: {
      id: "mall-atrium-within",
      kind: "video-within",
      title: "Main Atrium Interior Tour",
      url: "/films/mall-interior.mp4",
      durationSeconds: 24,
      description: "Walkthrough inside the central retail atrium.",
    },
  });
  assert.equal(attached.asset.kind, "video-within");
  const updated = mcp.callTool("list_properties", { query: "mall" });
  assert.ok(
    updated.properties[0].assets.some((a) => a.id === "mall-atrium-within"),
  );
  assert.throws(() => validatePropertyAsset({ id: "x" }), /requires id/);
});

test("Google Earth Web 3D URLs parse full camera framing, entity ID, and round-trip cleanly", () => {
  const ekoUrl =
    "https://earth.google.com/web/@6.41112959,3.40597421,1.44154023a,1095.3471087d,35y,87.31065826h,39.4366797t,0r/data=ChcaEQoNL2cvMTFnMWZ2cHN5MRgBQgIIAToDCgEwQgIIAA";
  const view = parseGoogleEarthUrl(ekoUrl);
  assert.ok(view);
  assert.ok(Math.abs(view.point.lat - 6.41112959) < 1e-7);
  assert.ok(Math.abs(view.point.lng - 3.40597421) < 1e-7);
  assert.ok(Math.abs(view.altMeters - 1.44154023) < 1e-5);
  assert.ok(Math.abs(view.distanceMetres - 1095.3471087) < 1e-4);
  assert.equal(view.fovDeg, 35);
  assert.ok(Math.abs(view.headingDeg - 87.31065826) < 1e-5);
  assert.ok(Math.abs(view.tiltDeg - 39.4366797) < 1e-5);
  assert.equal(view.entityId, "/g/11g1fvpsy1");

  // readLocation accepts Google Earth links as pinned views
  const loc = readLocation(ekoUrl);
  assert.equal(loc.kind, "pin");
  assert.equal(loc.earthView?.entityId, "/g/11g1fvpsy1");

  // Round-trip builder
  const built = buildGoogleEarthUrl(view.point, view);
  const reparsed = parseGoogleEarthUrl(built);
  assert.ok(Math.abs(reparsed.point.lat - view.point.lat) < 1e-6);
  assert.ok(Math.abs(reparsed.headingDeg - view.headingDeg) < 0.02);

  // MCP tool
  const mcp = createMcpRuntime();
  const res = mcp.callTool("parse_google_earth_url", { url: ekoUrl });
  assert.equal(res.entityId, "/g/11g1fvpsy1");
  assert.ok(res.suggestedBounds.north > res.suggestedBounds.south);
});
