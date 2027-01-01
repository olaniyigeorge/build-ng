import { modelRuns } from "./scenarios.mjs";
import addFormats from "ajv-formats";
import { DatabaseSync } from "node:sqlite";
import { globSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv/dist/2020.js";
import {
  geographicPoint,
  project,
  worldOrigin,
} from "../packages/world-sdk/coordinates.ts";
import { streetCentre } from "../apps/world/streets.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
const city = "world/south-west/ondo/akure";
const pilot = "south-west/ondo/oda/oda-junction";

function timestamp(text) {
  if (
    typeof text !== "string" ||
    !Number.isFinite(Date.parse(text)) ||
    new Date(text).toISOString() !== text
  )
    throw Error("Expected a UTC timestamp with milliseconds");
  return text;
}

export function addObservation(db, row) {
  const {
    id,
    siteId,
    feature,
    metric,
    observedAt,
    lat,
    lng,
    value,
    method,
    evidenceId,
    reviewedAt,
  } = row;
  if (![lat, lng, value].every(Number.isFinite) || !id?.trim())
    throw Error("Invalid measurement or ID");
  const site = db
    .prepare("SELECT kind,details FROM site WHERE id=?")
    .get(siteId);
  if (!site) throw Error("Unknown site");
  if (site.kind === "scene") {
    const { north, south, east, west } = JSON.parse(site.details).bounds;
    if (lat < south || lat > north || lng < west || lng > east)
      throw Error("Pin outside scene");
  }
  const unit = db
    .prepare("SELECT unit FROM metric WHERE id=?")
    .get(metric)?.unit;
  if (
    !unit ||
    unit !== row.unit ||
    (unit === "count" && !Number.isInteger(value))
  )
    throw Error("Invalid metric, unit or count");
  db.prepare("INSERT INTO observation VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(
    id,
    siteId,
    feature,
    metric,
    timestamp(observedAt),
    lat,
    lng,
    value,
    method,
    evidenceId,
    reviewedAt == null ? null : timestamp(reviewedAt),
  );
}

export function populate(db) {
  db.exec(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
  const insert = db.prepare("INSERT INTO site VALUES(?,?,?,?,?,?,?,?,?,?,?)");
  function site(id, kind, name, point, path, status, details, snapshot = null) {
    const { x, z } = project(point);
    insert.run(
      id,
      kind,
      name,
      point.lat,
      point.lng,
      x,
      z,
      path,
      snapshot,
      status,
      JSON.stringify(details),
    );
  }
  const file = city + "/places.json";
  const { source, places } = read(file);
  for (const p of places)
    site(
      "osm:" + p.osm,
      "poi",
      p.name,
      p,
      file,
      "mapped",
      p,
      source.timestamp_osm_base,
    );
  for (const path of globSync(city + "/akure-*/streets.json", {
    cwd: root,
  }).sort()) {
    for (const [name, edges] of Object.entries(read(path))) {
      const { x, z } = streetCentre(edges);
      const uncertain =
        path.includes("/akure-southwest/") && name === "Futa South Gate Road";
      site(
        "road:" + dirname(path).slice(6) + "/" + name,
        "road",
        name,
        geographicPoint(worldOrigin, x, z),
        path,
        uncertain ? "disputed-name" : "mapped",
        { edges },
      );
    }
  }
  const validate = addFormats(new Ajv()).compile(
    read("schemas/proposal.schema.json"),
  );
  for (const path of [
    ...globSync(city + "/*/place.json", { cwd: root }),
    "world/" + pilot + "/place.json",
  ]) {
    const place = read(path);
    if (place.id.endsWith("/market-street-demo")) continue;
    if (path !== "world/" + place.id + "/place.json")
      throw Error("Scene ID mismatch in " + path);
    site(
      place.id,
      "scene",
      place.name,
      place.anchor,
      path,
      place.verification.level,
      place,
    );
    for (const proposal of globSync(
      dirname(path) + "/proposals/*/proposal.json",
      { cwd: root },
    )) {
      const p = read(proposal);
      if (
        !validate(p) ||
        p.placeId !== place.id ||
        proposal !== dirname(path) + "/proposals/" + p.id + "/proposal.json"
      )
        throw Error("Invalid proposal " + proposal);
      db.prepare("INSERT INTO proposal VALUES (?,?,?,?,?)").run(
        p.placeId,
        p.id,
        p.category,
        p.status,
        JSON.stringify(p),
      );
    }
  }
  modelRuns(
    db,
    globSync("warehouse/scenarios/*.json", { cwd: root })
      .sort()
      .map((path) => ({
        id: path.split("/").pop().slice(0, -5),
        input: read(path).input,
      })),
  );
  const layout = read("world/" + pilot + "/base/layout.json");
  const task = db.prepare("INSERT INTO survey_task VALUES(?,?,?,?,?)");
  task.run(
    pilot,
    "main-road",
    "carriageway_width",
    "How wide is the main carriageway at the junction?",
    layout.width,
  );
  task.run(
    pilot,
    "side-road",
    "carriageway_width",
    "How wide is the side road at its entrance?",
    layout.sideRoad.width,
  );
  task.run(
    pilot,
    "main-road",
    "footpath_width",
    "How much clear walking space is there at the junction?",
    null,
  );
  task.run(
    pilot,
    "main-road",
    "drain_width",
    "Is there a drain and what is its internal width?",
    null,
  );
  task.run(
    pilot,
    "junction",
    "working_streetlights",
    "How many lights operate within 50 m of the junction after dark?",
    null,
  );
  for (const path of globSync("warehouse/observations/*.json", {
    cwd: root,
  }).sort()) {
    try {
      addObservation(db, read(path));
    } catch (error) {
      throw Error(path + ": " + error.message, { cause: error });
    }
  }
}

if (import.meta.main) {
  const output = join(root, "build/akure.sqlite");
  mkdirSync(dirname(output), { recursive: true });
  const db = new DatabaseSync(":memory:");
  try {
    populate(db);
    console.table(
      db
        .prepare(
          "SELECT kind,status,count(*) AS records FROM site GROUP BY kind,status",
        )
        .all(),
    );
    console.table(
      db
        .prepare(
          "SELECT feature,metric,model_value,unit,action FROM survey_queue",
        )
        .all(),
    );
    const temp = output + "." + process.pid + ".tmp";
    db.prepare("VACUUM INTO ?").run(temp);
    renameSync(temp, output);
  } finally {
    db.close();
  }
}
