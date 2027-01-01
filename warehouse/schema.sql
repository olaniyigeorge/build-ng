PRAGMA foreign_keys = ON;

-- A place, mapped point or named road on a particular tile.
CREATE TABLE site (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('scene','road','poi')),
  name TEXT NOT NULL,
  lat REAL NOT NULL CHECK (lat BETWEEN -85 AND 85),
  lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  x_m REAL NOT NULL,
  z_m REAL NOT NULL,
  source_file TEXT NOT NULL,
  source_snapshot TEXT,
  status TEXT NOT NULL,
  details TEXT NOT NULL CHECK (json_valid(details))
) STRICT;

CREATE TABLE survey_task (
  site_id TEXT NOT NULL REFERENCES site(id),
  feature TEXT NOT NULL,
  metric TEXT NOT NULL REFERENCES metric(id),
  question TEXT NOT NULL,
  model_value REAL,
  PRIMARY KEY (site_id, feature, metric)
) STRICT;

-- Each row records one attribute at one time. Verification applies to that row only.
CREATE TABLE observation (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES site(id),
  feature TEXT NOT NULL CHECK(length(trim(feature)) > 0),
  metric TEXT NOT NULL REFERENCES metric(id),
  observed_at TEXT NOT NULL,
  lat REAL NOT NULL CHECK (lat BETWEEN -85 AND 85),
  lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  value REAL NOT NULL CHECK (value >= 0),
  method TEXT NOT NULL CHECK(method IN ('photo-estimate','survey','instrument','published')),
  evidence_id TEXT NOT NULL CHECK(length(trim(evidence_id)) > 0),
  reviewed_at TEXT,
  CHECK (reviewed_at IS NULL OR (reviewed_at >= observed_at AND method <> 'photo-estimate')),
  UNIQUE(site_id,feature,metric,observed_at,evidence_id)
) STRICT;

CREATE TABLE metric (
  id TEXT PRIMARY KEY,
  layer TEXT NOT NULL,
  unit TEXT NOT NULL
) STRICT;
INSERT INTO metric VALUES
  ('carriageway_width','transport','m'),
  ('footpath_width','transport','m'),
  ('building_height','buildings','m'),
  ('setback','buildings','m'),
  ('drain_width','drainage','m'),
  ('drain_depth','drainage','m'),
  ('flood_depth','drainage','m'),
  ('working_streetlights','lighting','count'),
  ('vehicles_per_hour','mobility','vehicles/h'),
  ('pedestrians_per_hour','mobility','people/h');

-- Preserve proposal assumptions, scenarios and predicted outcomes separately.
CREATE TABLE proposal (
  site_id TEXT NOT NULL REFERENCES site(id),
  id TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL,
  document TEXT NOT NULL CHECK (json_valid(document)),
  PRIMARY KEY(site_id,id)
) STRICT;

-- Retain conflicting measurements taken at the same time.
CREATE VIEW latest_readings AS
WITH ranked AS (
  SELECT o.*, m.layer, m.unit,
    dense_rank() OVER (PARTITION BY site_id,feature,metric ORDER BY observed_at DESC) AS recency
  FROM observation o JOIN metric m ON m.id=o.metric
  WHERE reviewed_at IS NOT NULL
)
SELECT * FROM ranked WHERE recency=1;

CREATE VIEW latest_measurement AS
SELECT site_id, feature, metric, layer, unit, observed_at, min(value) AS value
FROM latest_readings
GROUP BY site_id, feature, metric
HAVING count(DISTINCT value)=1;

CREATE VIEW survey_queue AS
SELECT t.site_id,s.name,t.feature,t.metric,m.layer,m.unit,t.question,t.model_value,
  count(v.id) AS reviewed_readings,
  CASE WHEN count(DISTINCT v.value)=0 THEN 'needs survey'
       WHEN count(DISTINCT v.value)>1 THEN 'conflict'
       ELSE 'review model' END AS action,
  CASE WHEN count(DISTINCT v.value)=1 THEN min(v.value) END AS measured_value,
  CASE WHEN count(DISTINCT v.value)=1 THEN min(v.value)-t.model_value END AS difference
FROM survey_task t JOIN site s ON s.id=t.site_id JOIN metric m ON m.id=t.metric
LEFT JOIN latest_readings v USING (site_id,feature,metric)
GROUP BY t.site_id,t.feature,t.metric;

-- Hypothetical comparisons are recomputed on build, never counted as observations.
CREATE TABLE model_run (
  id TEXT PRIMARY KEY,
  experience TEXT NOT NULL,
  inputs TEXT NOT NULL CHECK(json_valid(inputs)),
  road_snapshot TEXT NOT NULL,
  direct_metres REAL NOT NULL,
  baseline_minutes REAL,
  alternative_minutes REAL,
  baseline_on_time INTEGER,
  alternative_on_time INTEGER,
  baseline_label TEXT NOT NULL,
  alternative_label TEXT NOT NULL,
  assumption TEXT NOT NULL,
  speed_profile TEXT NOT NULL CHECK(json_valid(speed_profile)),
  dashboard TEXT NOT NULL CHECK(json_valid(dashboard))
) STRICT;
