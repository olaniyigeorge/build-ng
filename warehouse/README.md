# Akure planning data

Run `node warehouse/akure.mjs` from the repository root using Node 24 or later.
The builder validates the inputs in memory before replacing the generated
`build/akure.sqlite`. Keep the source files in Git. Edits made directly to the
SQLite copy are lost on rebuild. The viewer does not load this database.

## What the records mean

- **site** stores coordinates, source paths and mapping status. A POI is one record per OSM ID in the full area extract, including points outside installed terrain. A road record covers one name on one tile, with its original metre segments in `details.edges`. Names can repeat across tiles and change. Check road identities before comparing snapshots. The disputed Southwest label needs local confirmation. Editable scenes use their manifest IDs. Oda Junction is included as the survey pilot. Market Street is fictional and excluded.
- **metric** defines the layer and unit. **observation** holds individual dated readings. An image can establish visible features. Record uncertain dimensions as photo estimates. Keep original media and private information outside this public repository.
- **proposal** retains the full proposal manifest with its assumptions, limitations and projected benefits. Even a completed project requires separate observations to support measured outcomes.
- **survey_queue** compares model assumptions with the latest reviewed readings. Missing values stay null. Equal-time disagreements require review. **latest_measurement** excludes conflicts, unreviewed readings and photo estimates. Review timestamps are supplied by contributors. They do not independently certify a measurement.

## First survey at Oda Junction

Open [Oda Junction](http://127.0.0.1:5182/?place=south-west/ondo/oda/oda-junction).
Check the junction pin and road directions first. Capture the approaches and side
road from multiple angles using **Scene info → Place references**. Record the
date, direction, location and a measured dimension. Keep the ZIP in a private
evidence archive with a stable ID. The camera bearing records the viewer's
orientation. Record the actual shooting direction separately.

Use one public-safe JSON file per reading in `warehouse/observations/`.
Use the exact site ID, feature and metric from the queue. Use unique reading
IDs and stable, non-personal evidence IDs. Use UTC timestamps with milliseconds.
Omit `reviewedAt` until someone checks the method, location, units and source.
The allowed methods are `survey`, `instrument`, `published` and `photo-estimate`.
See [the synthetic test](../tests/warehouse.test.mjs) for the input shape.
Preserve earlier readings when adding a later survey.

```sql
SELECT name, feature, metric, model_value, measured_value, unit, difference, action
FROM survey_queue ORDER BY name, feature, metric;
```

After checking a discrepancy, update the scene geometry and compare a render
from the same viewpoint with the source. Review each attribute separately before
using it for a proposed intervention. This first build covers the map directory,
named roads and scene manifests. Individual GLB building inventories, private
evidence storage and budget or project tracking are outside the current dataset.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).

## Reproduce City lab comparisons

The five sample runs in `warehouse/scenarios/` are illustrations. To compare
another trip, choose **City lab → Export**, save the download with a unique
filename in that directory and run `node warehouse/akure.mjs`. The builder uses
the saved inputs and recomputes the results against the local road snapshot.
An unavailable route has a null travel time. These rows stay outside the
observation and survey views. See [City lab](../docs/CITY_LAB.md).

```sql
SELECT id, baseline_label, alternative_label,
       round(baseline_minutes, 1) AS before_min,
       round(alternative_minutes, 1) AS after_min,
       baseline_on_time, alternative_on_time, road_snapshot
FROM model_run;

SELECT r.id, m.value ->> '$.label' AS metric,
       m.value ->> '$.before' AS baseline,
       m.value ->> '$.after' AS plan
FROM model_run r, json_each(r.dashboard) m
WHERE r.experience IN ('parks', 'health');
```
