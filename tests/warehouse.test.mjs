import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { populate, addObservation } from "../warehouse/akure.mjs";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  populate(db);
  db.exec("DELETE FROM observation");
  return db;
}
const reading = {
  id: "test-1",
  siteId: "south-west/ondo/oda/oda-junction",
  feature: "main-road",
  metric: "carriageway_width",
  observedAt: "2026-12-01T08:00:00.000Z",
  lat: 7.210256,
  lng: 5.2156135,
  value: 5.5,
  unit: "m",
  method: "survey",
  evidenceId: "synthetic-test",
  reviewedAt: "2026-12-02T10:00:00.000Z",
};

test("city warehouse separates model estimates, pending evidence and conflicting measurements", (t) => {
  const db = fixture(t);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM site WHERE id LIKE '%market-street-demo'",
      )
      .get().n,
    0,
  );
  const query = db.prepare(
    "SELECT * FROM survey_queue WHERE feature='main-road' AND metric='carriageway_width'",
  );
  assert.equal(query.get().model_value, 5);
  assert.equal(query.get().measured_value, null);
  addObservation(db, {
    ...reading,
    id: "photo",
    method: "photo-estimate",
    reviewedAt: null,
    evidenceId: "photo",
  });
  assert.equal(query.get().action, "needs survey");
  addObservation(db, reading);
  assert.equal(query.get().difference, 0.5);
  addObservation(db, {
    ...reading,
    id: "test-2",
    evidenceId: "second",
    value: 6,
  });
  assert.equal(query.get().action, "conflict");
  assert.equal(query.get().measured_value, null);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM latest_measurement").get().n,
    0,
  );
  addObservation(db, {
    ...reading,
    id: "test-3",
    observedAt: "2026-12-02T09:00:00.000Z",
    value: 5.75,
  });
  assert.equal(query.get().difference, 0.75);
  assert.equal(db.prepare("SELECT count(*) AS n FROM observation").get().n, 4);
});

test("city warehouse rejects inconsistent measurements", (t) => {
  const db = fixture(t);
  for (const invalid of [
    { unit: "cm" },
    { lat: 7.4 },
    { siteId: "unknown" },
    { metric: "unknown" },
    { observedAt: "bad" },
    { value: -5 },
    { value: Infinity },
    { method: "photo-estimate" },
    { reviewedAt: "2026-11-30T08:00:00.000Z" },
    { evidenceId: "" },
  ])
    assert.throws(() => addObservation(db, { ...reading, ...invalid }));
});

test("warehouse recomputes the managed park and healthcare dashboards", (t) => {
  const db = fixture(t);
  const metric = db.prepare(`
    SELECT json_extract(m.value,'$.before') AS old_value, json_extract(m.value,'$.after') AS new_value
    FROM model_run, json_each(model_run.dashboard) m
    WHERE model_run.id=? AND json_extract(m.value,'$.id')=?
  `);
  assert.deepEqual(
    { ...metric.get("benin-garage-parks", "seats") },
    { old_value: 56, new_value: 84 },
  );
  assert.deepEqual(
    { ...metric.get("ijapo-health", "hours") },
    { old_value: 48, new_value: 72 },
  );
});
