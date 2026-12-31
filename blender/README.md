# Akure city models

## Akure South

Open the homepage or visit `/?place=akure-south&view=5th+Street`. The city
and nearby editable places share one geographic origin and camera. The viewer
masks city surfaces under editable places to avoid duplicate buildings.

To rebuild with Blender 5.3, run from the project root with Blender on PATH:

```sh
blender -b --factory-startup --disable-autoexec blender/akure_south.blend --python-exit-code 1 -P blender/build_akure.py
```

Keep the original BlenderGIS file locally in this directory. It includes packed
Google imagery and is ignored by Git. The converter uses only the mesh data,
georeferencing and the recovered SRTM height raster. It uses the larger
building and highway imports to avoid duplicating the smaller overlapping
imports. It samples one DEM because the source applies two displacements.
The GLB uses local metres, +X east, +Y up and +Z south. Scene extras record
the BlenderGIS origin and reference elevation. The mesh is a visual estimate.
Road surfaces, colours and roof profiles are generated. Landmark names are
navigation points, with no custom architectural modelling.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under ODbL. Terrain from SRTM via BlenderGIS. The GLB has no satellite texture.

Git ignores all `.glb` files. On a fresh checkout, copy the generated model to
`world/south-west/ondo/akure/akure-south/city.glb` or regenerate it from the
local Blender file before building. Without the model the studio still builds,
city links fall back to a sample scene, and the model test skips.

The generator also writes `streets.json` beside the GLB. Commit the JSON when
updating city data. Each name maps to segments [x1, z1, x2, z2] in model metres.
Names come from BlenderGIS vertex groups common to both ends of a highway edge.
Signs show mapped names and shared nodes, not surveyed sign locations. The
distance readout measures straight-line ground distance from the camera target.

## Akure North

Keep `akure_north.blend` beside the South source. Install or build South first.
North uses its geographic origin, elevation and boundary heights. The three
overlapping BlenderGIS planes extend mainly east and northeast. The outer
plane sets the footprint. Its intersection with South stays in the South
model. The recovered `akure_north_srtm.tif` covers the middle plane.
[Mapzen elevation tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
supply the remaining terrain. The Blender file has no road or building meshes.
The builder reads OSM ways from four cached Overpass responses, deduplicates
them by ID and estimates missing heights at 3 m per level or 6 m by default.

The original cache lives in `blender/source/akure-north/` and is ignored by Git.
To populate an empty cache, run from the repo root. A fresh OSM snapshot may
change the counts, geometry and names.

```sh
cache=blender/source/akure-north
mkdir -p "$cache"
curl -fsSL https://s3.amazonaws.com/elevation-tiles-prod/skadi/N07/N07E005.hgt.gz -o "$cache/ak-N07E005.hgt.gz"
for b in 7.16629,5.20751,7.1996,5.25 7.1996,5.24,7.2535,5.25 7.2535,5.20751,7.34069,5.25 7.16629,5.25,7.34069,5.42726
do
  curl -fsSL --compressed -G --max-time 250 -A 'BuildNG/1.0 (Akure Blender map import)' \
    --data-urlencode "data=[out:json][timeout:110][bbox:$b];(way[building];way[highway];way[waterway];);out geom qt;" \
    https://overpass-api.de/api/interpreter -o "$cache/ak-north-$b.json" || break
done
```

With the cache in place, generate the extension and validate both models.

```sh
blender -b --factory-startup --disable-autoexec blender/akure_north.blend --python-exit-code 1 -P blender/build_akure.py
pnpm check:coordinates
```

Open `/?place=akure-north` or choose Akure North on the World map. Keep
`world/south-west/ondo/akure/akure-north/streets.json` in sync with its local
`city.glb`. Both source projects and generated models stay out of Git.

## Akure Northwest

Open `/?place=akure-northwest` to start above the FUTA campus. Search for
**FUTA North Gate**, **Akure Tech Hub**, **Stateline Road** or **Orita Obele Road**
in Scene info or on the World map.

Build or install South and North first. The converter reads their terrain
edges to align Northwest. Place `akure_northwest.blend` in this directory and
keep the matching 436 × 275 SRTM raster as `akure_northwest_srtm.tif`.
The project includes the roads, waterways and building geometry from BlenderGIS.
No additional map download is needed for this step.

```sh
blender -b --factory-startup --disable-autoexec blender/akure_northwest.blend --python-exit-code 1 -P blender/build_akure.py
pnpm check:coordinates
```

The builder translates the source into South's coordinate frame, samples
the elevation raster once and keeps South's surface in the shared area.
Northwest follows North's western edge. The North Gate shortcut uses the
mapped security post. Keep the generated `akure-northwest/streets.json`
alongside its ignored `city.glb` under `world/south-west/ondo/akure/`.

## Akure Southwest and Oda Road South

Open `/?place=akure-southwest` or `/?place=akure-oda`. These provisional sections
use OpenStreetMap ways and the cached Mapzen elevation grid. Build South and
North first so the converter can sample the adjoining terrain. Neither new
section requires a BlenderGIS project. Keep the generated GLBs local.

Run from the repository root, with Blender on PATH and the North elevation
cache populated. Rebuilding from a newer snapshot may change counts. The
December 2026 extract produced 8,313 and 470 building models respectively.
No mapped waterways were returned in these extracts. The isolated southern
“Futa South Gate Road” label is excluded from navigation pending verification.

```sh
mkdir -p blender/source/akure-southern
curl -fsSL --compressed -G --max-time 160 -A 'BuildNG/1.0 (Akure southern coverage)' --data-urlencode 'data=[out:json][timeout:100];(way[building](7.178,5.151,7.1992,5.2077);way[highway](7.178,5.151,7.1992,5.2077);way[waterway](7.178,5.151,7.1992,5.2077);way[building](7.161,5.221,7.1665,5.246);way[highway](7.161,5.221,7.1665,5.246);way[waterway](7.161,5.221,7.1665,5.246););out geom qt;' https://overpass-api.de/api/interpreter -o blender/source/akure-southern/ways.json
for tile in akure_southwest akure_oda
do
  blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/build_akure.py -- "$tile" || break
done
pnpm check:coordinates
```

### Place directory

The viewer loads named points within installed terrain from
`world/south-west/ondo/akure/places.json`. Each record keeps its source ID.
Nodes use their coordinates. Ways and relations use their bounding-box
centres, which may be some distance from a public entrance. To regenerate it
independently of Blender, run the following commands.

```sh
curl -fsSL --compressed -G --max-time 90 -A 'BuildNG/1.0 (Akure place index)' --data-urlencode 'data=[out:json][timeout:60];nwr[name][~"^(amenity|place|shop|tourism|leisure|office|public_transport|aeroway)$"~"."](7.1615,5.08667,7.34067,5.42724);out center qt;' https://overpass-api.de/api/interpreter -o /tmp/ak-place-index.json
python3 blender/akure_places.py /tmp/ak-place-index.json
```

The OSM extracts and derived street and place directories are ©
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
