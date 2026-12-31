# Build a connected world

With the [Akure South model](../blender/README.md) installed, the homepage opens the city centre. Search in Scene info or choose a marker, road or list entry on World map. The city includes Akure East and Akure West. These are adjacent samples clipped from the same [OpenStreetMap](https://www.openstreetmap.org/copyright) extract, © OpenStreetMap contributors, ODbL. East and West are working labels. Pan across their shared edge to explore them together.

- **World map** locates every registered place and local draft. Select a marker or directory entry to focus its neighbourhood in 3D. For a distant contribution, move the map and choose **New scene at map centre**. Outside Nigeria, choose **global** and enter the country in State or country. The editor supports latitudes between 85° south and 85° north and individual areas that do not cross the date line.
- **Extend selected area** in New scene places an equal angular rectangle immediately north, east, south or west. Only the highlighted rectangle is imported. Panning or zooming restores free selection. New imports that cover existing area interiors are rejected to avoid duplicate surfaces. Check for overlaps when reviewing repository submissions.
- **Baseline** shows the imported physical features. **Refresh from OpenStreetMap** replaces the selected local snapshot using the same bounds. Export first if you need the previous version. Refresh dates describe retrieval time. Real-world changes appear only when mapped and retrieved.
- **Proposed** displays the separate additions on all loaded areas. Choose a tree, light, building or green space and click inside the green boundary. Undo removes the last addition. Switch to Baseline to hide all additions. Saved proposals survive refresh but should be reviewed against changed geometry.

The viewer projects geographic anchors into the same coordinate system as the terrain. Across Akure South, North, Northwest, Southwest and Oda Road South, the model and editable places share SRTM ground heights. The elevation profile reports the saved scene grid, which can differ from that surface. Oda Junction is an illustrative draft. The fictional Market Street demo appears only when selected and replaces overlapping sample blocks during that visit. Outside the model, panning loads and unloads 3D groups within 4.5 km of the camera target. The selected place stays mounted. A distant jump resets the local origin. The overview is 2D. Unmapped land has a flat placeholder ground. The browser still downloads the repository data at startup.

Revisions stay in browser storage. Use Export ZIP and review the folder in version control to share a change. Local revisions take precedence over repository data for the same ID and bounds.


## Take Me To

Open **Scene info → Take Me To** and type a place or street. Press **Enter** or **Go** for the top suggestion, or use the arrow keys to choose a different result. Try **FUTA**, **Ijapo Estate**, **Akure Shopping Mall** or **5th St**. The search uses loaded scenes, landmarks, named roads and the [local OpenStreetMap directory](../blender/README.md#place-directory). It handles common abbreviations and some spelling errors. Map pins appear when searching World map or zooming in.

The camera flies to 6 m above the local terrain. When a pin falls inside a building the viewer looks for an open spot within 120 m facing the pin. If none is available, the overview stays visible. **Back** returns to the destination overview.

## Place references

1. Centre the view on the site. Open **Scene info → Place references** and choose one or more photos or short videos of the same site.
2. Choosing files freezes the view centre, camera bearing and selected scene for that batch. Switch the site pin to **Selected place** for the scene anchor or paste precise coordinates. Include the shooting direction, date and any known measurements in the notes. The recorded viewer bearing describes the virtual camera.
3. Download the ZIP before refreshing or closing the tab. It contains the original files, including any embedded metadata, and `location.json` with WGS84 and world coordinates. Review it before sharing in chat. The viewer never uploads these files.
4. Use the references to align the site and model visible details. Mark estimates for unseen sides or uncertain dimensions and keep the scene unverified until the evidence supports an update.

## Inspect a street

Double-click the ground in 3D or double-click a modelled spot on **World map** to move the camera 3.5 m above the terrain. The viewer looks for nearby open ground if the point is inside a mapped building. Use **Back** or **Escape** to return to the view before inspection. Use **Orbit** or **Top view** to look around from above. While placing objects, switch to **Move camera** first. Outside coverage, the World map stays open.

## Check a scene’s location

Open **Scene info → World coordinates**. The selected anchor stays fixed while the view centre follows the camera target. Click **Check on OpenStreetMap** or paste an independent latitude, longitude pair or full pin URL to measure the approximate horizontal offset. A street uses its midpoint, a block uses its bounds centre and a city shortcut uses its saved viewpoint. A link that only contains a map camera centre cannot verify a pin.

The permanent origin is the Akure South BlenderGIS reference at 7.2364620905400745° N, 5.183422372342716° E and 350 m elevation. X increases east, Z increases south and Y increases up. The optional Y reading samples the underlying city terrain. `packages/world-sdk/coordinates.ts` converts WGS84 coordinates to Web Mercator offsets scaled by the cosine of the origin latitude. Use `project(point)` and `geographicPoint(worldOrigin, x, z)` for world coordinates. The renderer may rebase a distant scene for precision. Its reported world position stays fixed. Projected metres approximate local distances near the origin. Pin comparisons use great-circle distance.

Run `pnpm check:coordinates` to check repo scenes and installed city models. Street anchors must be within 10 cm of the endpoint midpoint. Area anchors and bounds must agree with the saved layout. The viewer checks each model's shared origin, elevation and terrain corners against registered source bounds within 10 cm. The tests also compare street positions with mapped points on Igoba Road, FUTA South Gate Road, Orita Obele Road and Stateline Road and check the joins between the five terrain models. These tolerances check the conversion. Real-world accuracy depends on the mapping, terrain and survey data.

## Terrain and accuracy

New areas and single streets request [Mapzen Terrarium tiles](https://github.com/tilezen/joerd/blob/master/docs/formats.md#terrarium). The included Nigerian samples use SRTM terrain courtesy of the U.S. Geological Survey. See [terrain data credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) for other regions. Elevations in metres are saved in the layout. Refreshing OpenStreetMap features preserves this grid. An import can finish without elevation if the service is unavailable. The viewer automatically retrieves missing terrain for visible scenes, caches the grid by footprint and retries when connectivity returns. **Retry** is also available after a failure. The fictional Market Street demo stays flat.

The elevation profile shows the selected footprint’s height range. The line follows the centre from south to north for areas and from A to B for street drafts. Average grade is the end elevation minus the start elevation divided by horizontal distance, expressed as a percentage. The area profile can cross multiple streets. **1×** uses the sampled heights, **2×** exaggerates relief for inspection and **Flat comparison** removes it. These settings leave saved heights and grade readings unchanged.

The grid interpolates source pixels. A fine mesh does not add survey detail. Check road grades against field measurements before treating them as measured. A bridge, cutting, retaining wall or storm drain may differ significantly from the terrain. Building footprints are still estimates of the exterior and clipped buildings may have different roof levels across an area boundary.

Keep the map workflow for ordinary streets. For a recognisable public landmark, collect dimensions, photographs and a reference point first. If the procedural shapes miss the roofline or facade, model that one structure in Blender at metre scale with the origin at its base. A custom model importer is not yet included.

## Import the visible map

Open **New scene → Visible area**. Pan and zoom until the map shows the neighbourhood you want. Check the prefilled city, state and zone, especially if you moved away from the current scene. Choose **Import visible area**. No pins, coordinates or street name are needed. The editor supplies a name if left blank. Each side can span up to 1.5 km.

The map rectangle determines the saved bounds and centre. The browser requests [OpenStreetMap](https://www.openstreetmap.org/copyright) data for these bounds from Overpass with the OSM map endpoint as a fallback. Map coverage varies. Only supported geometry returned by the services can appear. This includes roads, paths, railways, waterways, buildings, land use, parks, walls, power lines, trees, lights and selected points of interest. Missing building heights and road widths use estimates. Teal markers indicate points of interest. Names, private tags, map labels and tile images are omitted.

Use Orbit or Top view to inspect an import. Area scenes have no simulated traffic. They autosave in the current browser when space permits. Export a ZIP to keep a backup or add it to the project. The area layout stores clipped map geometry in metres from the centre with east as positive X and south as positive Z. Attribution stays in the manifest. Open **New scene** to import an adjacent area. Dashed rectangles indicate existing areas.

## Sketch a single street

Choose **Single street** for the manual editor. Start with one straight stretch you know. Two endpoints set its length and direction. A screenshot is optional. Give a collaborator a map link for orientation, your observations for detail, and coordinates from GPS or an open dataset for the geometry. Keep proprietary map screenshots, tiles and meshes out of the repository. Use original or appropriately licensed material, record attribution and omit faces, plates and personal information.

## Capture a real street

Pilot one 100–200 m stretch before collecting a neighbourhood. Start and finish at identifiable junctions. Capture from public pedestrian space and avoid identifiable faces, number plates and private interiors. Keep original media and precise tracks outside the public repo.

1. Record a steady pass in each direction for street context. Keep the original timestamps, camera direction and a synchronized GPX track if available. Note the date, weather and anything temporary.
2. For geometry, take sharp overlapping stills from different positions. Move along the frontage, keeping about three quarters of the previous view in frame. Include corners and side views. Capture the same fixed details in at least three photos. Avoid digital zoom.
3. Record a few measured distances between identifiable fixed points in metres. Keep one independent distance for checking the model. For gradients, record surveyed elevations and horizontal distances at the endpoints and changes of slope. Mark estimates separately.
4. Organize originals by place ID and date. Keep a log with filename, time, location, facing direction, feature, measured dimensions, uncertainty and reuse permission. Share only reviewed copies. Leave imagined changes in the proposal layer.
5. Compare the reconstruction with the withheld dimension and both ends of adjacent blocks. Flag mismatches before changing the baseline. Media processing is external to BuildNG today.

See [Agisoft field capture](https://agisoft.freshdesk.com/support/solutions/articles/31000149339-terrestrial-shooting-scenario), [COLMAP reconstruction](https://colmap.github.io/tutorial.html) and [Mapillary geotagging](https://help.mapillary.com/hc/en-us/articles/115001472029-How-can-I-upload-imagery-to-Mapillary).

## A brief you can paste into chat

```text
Street, city, state and zone:
Start pin (latitude, longitude):
End pin (latitude, longitude):
Road width in metres and how I estimated it:
Walking from start to end, what is on the left and right?
At what distance from the start do landmarks appear?
Sources, dates and uncertainties:
Proposed changes to keep separate from current conditions:
```

For example, “At 40 m there’s a kiosk on the left, about 7 m from the centre line. Opposite it is a two-storey shop with a blue roof.” Distances and sides help more than a long description. Photos you took looking in both directions can fill gaps. The browser stores notes as text. It does not interpret photos or generate objects from prose.

## Choose coordinates without typing

Open **New scene → Single street**. The map starts at the selected street. Click twice on the road centre line to set A and B. Drag the pins to refine them. The editor calculates length, direction, midpoint and bounds. Check the prefilled city, state and zone before saving, especially after moving the map. Map tiles come from [OpenStreetMap](https://www.openstreetmap.org/copyright) and require internet access.

- **Find** accepts a full Google Maps or OpenStreetMap URL containing coordinates, or a decimal pair. Expand short links in your browser first. An orange reference marker helps you find the road. A URL containing only an @ position identifies the camera centre, which may be far from the selected place. Paste an explicit pin link directly into A or B to use it as an endpoint.
- **Continue street** uses the selected street’s exact B coordinate as the next A. Pick the new end and give each section a unique name. Split a bend into short straight sections. Saved main roads appear as dashed lines, and the 3D viewer aligns nearby segments.
- [Oda Junction](http://127.0.0.1:5173/?place=south-west/ondo/oda/oda-junction) is a rough reference draft. Its optional `sideRoad` in layout.json gives distance along the main road, signed offset of the branch end and road width, all in metres. It renders a perpendicular turn. For now, add this field in JSON.

## Sketch in the browser

1. [Start the viewer](../README.md#run-the-street-editor). Click **New scene → Single street**. For a practice run use Akure, Ondo, south-west, start `7.2563, 5.1931`, end `7.2579, 5.1931` and width 10 m. These are example values.
2. Click **Create draft**. The editor makes a two-way road with sidewalks and illustrative traffic. Choose **Top view** to see the full segment with the end toward the top. Select a shop, house, kiosk, tree or light and click the ground. Use **Undo last** to remove the last object. Objects can overlap, so check spacing.
3. On a Mac trackpad, swipe with two fingers to pan, pinch to zoom, and hold Option while swiping to orbit or tilt. Click-drag also orbits. Select **Mouse** above the camera buttons to use wheel zoom and right-drag panning. The browser remembers your choice across both viewers. Touch controls use one finger to orbit and two to pan or pinch. **Street** looks down the road from near ground level. **Orbit** resets the camera. Pause traffic to inspect the layout.
4. **Done** closes placement mode. Return to the street selector to reopen local drafts. They autosave in this browser profile at this exact host and port. Clearing site data removes drafts. Export a backup before switching devices or ports.

## Move a draft into the project

Use **Export ZIP**, extract into a temporary folder and copy the street directory into its matching path under the repository root. Review any existing files first. **Edit a copy** keeps the original street ID, so exporting a copy targets the same path. Use **New scene** with a distinct name for a new street.

- `world/<zone>/<state>/<city>/<street>/place.json` holds the ID, midpoint, approximate padded bounds and notes. The anchor uses centre elevation when available and zero as a fallback.
- `world/<zone>/<state>/<city>/<street>/base/layout.json` holds the two pins, road width and objects. Each object uses metres along the road from the start and a signed offset from its centre. Positive is right when facing the end.

For example, the kiosk above is `{"kind":"kiosk","along":40,"offset":-7}`. Edit the JSON for precise positioning. Supported lengths are 30–1,500 m, widths 4–30 m and offsets up to 60 m either side. Dimensions use a local approximation. In single street mode, the endpoints drive the geometry. Update the manifest midpoint and bounds if changing pins manually.

Run `pnpm test` and refresh the viewer. Vite discovers matching file pairs automatically. Select the entry without the Local label to inspect the repository version. No registry or scene code is needed. Keep the draft label until you can document the [verification level](CONTRIBUTING.md#3-accuracy-standards-for-real-places-base). Curves, complex intersections, custom landmarks and proposal layers need further renderer work.
