# City lab

Sign in, then open **City lab** or use `/?lab=1`. Choose two listed places or paste decimal
latitude and longitude. In **2D map**, use **Pick A on map** or **Pick B on map**
and click a point. In Schools, B comes from a list of school candidates.
Zoom and orbit in the 3D viewer or use **Fit trip** to frame the comparison.
Use the route checkboxes to isolate a trip. **Overview** plays the longest
visible trip. Scrub the progress bar to compare the same moment.
Departure changes the assumed speed band and illustrative 3D lighting.

## Access and deployment

Signed-out visitors get a video player with five recorded scenarios. A direct
link such as `/?lab=1&scenario=health` selects the matching MP4. Visitors can
play, pause, seek and enter fullscreen. The camera path in each video is fixed.
Signing in on the same link opens the interactive scenario. Select **Member**
or **Admin** in the header to sign out.

Paid members and admins have the same interactive city and camera controls.
An operator grants access from the server terminal after confirming payment
separately. Billing and renewals are manual. Browser users cannot grant roles.
Use a different account ID for each person. The final number is days of access.

```sh
pnpm access:key grant owner admin 365
pnpm access:key grant member-001 paid 30
pnpm access:key revoke member-001
```

Each grant prints a private access key once. Anyone with the key can sign in
as that account. Send it privately and keep it out of URLs and commits.
Reissuing a grant invalidates the old key and its sessions. Sessions expire
after 12 hours or when the grant ends, whichever comes first. Sign-out ends
the current session. The server checks access on private requests and the
open viewer rechecks every 30 seconds and when it regains visibility.
Revocation cannot recall data someone already downloaded.

Run `pnpm build` then `pnpm start` for the production server on loopback
port 5182. Set `PORT` to change the port. Behind an HTTPS reverse proxy, set
`BUILDNG_ORIGIN` to the exact public origin including https and no trailing
slash. Route all requests through the Node server, including assets. Keep Vite
dev and preview local. Direct static hosting bypasses the access checks.
Use a persistent private path in `BUILDNG_ACCESS_DB` for both the CLI and
server when deploying. The local default is `build/access.sqlite`, separate
from the rebuildable Akure warehouse. Preserve this file when cleaning builds.

The public playlist is in `public/watch.html`. To replace a recording, export
a flight, convert to a browser-compatible H.264 MP4 if needed, update
`public/films/<scenario>.mp4` and its matching JPG thumbnail, check the
duration and description in the playlist, then rebuild. Scenario edits and
member recordings do not automatically publish a new film.

## Fly a route and save a video

Open `/?lab=1&scenario=parks` or choose **Transport → Managed motor parks**.
Choose **3D city** if you see the map. Scroll to **Camera** under the playback
buttons. Pick **Drone · Managed**, a height and a playback length. Try 30 or 60
seconds on long trips. **Play** previews the flight. The camera follows the
selected trip until arrival, including any initial wait. While playing or
recording you can pan with two fingers, pinch to zoom and hold Option while
swiping to orbit in trackpad mode. In mouse mode drag to orbit, right-drag
to pan and scroll to zoom. Framing adjustments follow the drone around turns.
**Recenter drone** resets the framing at the current time. **Fit trip** returns
to the overview. Height is relative to terrain. Tall buildings can obstruct
the view, so try a higher setting if needed.

**Record flight** restarts the selected trip. From Overview it follows the
first visible route. Keep the tab active until the automatic download or
choose **Stop & save** for a shorter clip. The download link remains available
in the panel. The browser records the central 16:9 crop of the 3D canvas at
1280 × 720 with the route, clock, result and timed captions. Recording uses
WebM or MP4 according to browser support and captures no microphone or desktop
audio. Recording requires local 3D coverage and browser video capture support.
**Export** separately saves JSON including model inputs, results, script,
resolved captions and camera settings.

## What the comparisons mean

- **Distance** reports the great-circle separation and the fastest modelled drive and walk. Road distance includes the dashed connections from each pin to the nearest eligible road node. These short links assume walking in a straight line. Each is limited to 300 metres. An unavailable path is shown as missing.
- **Transport** applies a speed cap to local roads. It recomputes the fastest vehicle route under the cap. The result is the change for one trip, with no assumptions about how many people travel.
- **Managed motor parks** uses a selected stop and a hypothetical service. Each passenger waits half a departure interval on average, then boards. Seats per hour equal seats per departure times 60 divided by the interval in minutes. Roadside vehicle-minutes per hour equal departures per hour times kerb boarding minutes. The plan moves all boarding to dedicated bays. This estimates kerb use and offered capacity. It does not predict ridership, queues or how other vehicles respond. All services share the driving graph. Local operating restrictions and actual service areas need verification.
- **Health** compares driving and walking to a mapped hospital or clinic. The staffing table independently compares two example shifts. Staff-hours equal total doctors and nurses times shift length. Staff and alumni profiles are fictional examples without verified links to any facility. The model has no service availability, patient demand or clinical outcomes.
- **Schools** compares walking with one hypothetical shuttle that takes five minutes to board. Children without a seat walk. Everyone starts at the selected origin together. The model counts arrivals by 08:00 on the departure day. School candidates are filtered by OSM category and name. Pins may fall inside a campus. The model has no enrolment, home address or attendance records.

Walking uses 4 km/h. Local and major roads use 20 and 30 km/h during the sample
07:00–09:00 and 16:00–19:00 periods and 30 and 45 km/h otherwise. The departure
band applies for the whole trip. These speeds are assumptions. Calibration
requires timestamped travel surveys, school entrances, observed demand and
service schedules. The route model uses shared OSM node IDs, directional driving
and basic access tags. It omits turn restrictions, signals, footway continuity
checks and congestion feedback. The 2D view also works without local GLBs.
The local road layer works offline once loaded. The detailed basemap needs internet access.

## Editing a script

[experiences.json](../world/south-west/ondo/akure/experiences.json) contains
the descriptions and caption scripts. Its keys also work as the `scenario`
query parameter with `?lab=1`. Each script starts at zero and advances in
ascending fractions of the selected playback length. For example, the
following line appears 60% of the way through a motor park flight.

```json
{ "at": 0.6, "text": "{service} from {from} offers {seatsAfter} seats per hour." }
```

Text is literal. Common fields include `{from}`, `{to}`, `{direct}` and
`{summary}`. Each dashboard metric ID supplies a Before and After field, such
as `{hoursBefore}` and `{hoursAfter}`. **Scenario script** shows the resolved
lines. Edit `parks.services` to add a vehicle, its description, passenger
seats, departure intervals and boarding times in minutes. Edit `health.staffing`
to change the example shift and `health.profiles` for fictional alumni.
These public examples are separate from warehouse observations. The warehouse
recomputes dashboard figures from saved inputs, so updating defaults leaves
previous exports reproducible with the same road snapshot and engine version.

## Adding an experience

The pure TypeScript engine in `packages/city-engine` works in Node and the
browser. The network returns paths, elapsed minutes at each vertex, access
distances and way IDs. Add a scenario to the experience registry in
`scenarios.ts`, name the baseline and alternative, document assumptions and
expose the relevant controls in `apps/world/lab.ts`. The map consumes route
geometry independently of the calculation. [Warehouse instructions](../warehouse/README.md#reproduce-city-lab-comparisons)
explain how to use exported JSON in SQLite.

## Refreshing Akure roads

The compressed asset contains projected nodes in tenths of a metre and indexed
ways. Its metadata records the extract date. Run these commands at the repo root.

```sh
curl -fsSL --compressed --max-time 160 -G -A 'BuildNG/1.0 (Akure transport model)' --data-urlencode 'data=[out:json][timeout:120];way[highway][highway!~"^(construction|proposed|abandoned|platform|raceway)$"](7.1615,5.08667,7.34067,5.42725);out geom qt;' https://overpass-api.de/api/interpreter -o /tmp/buildng-road-ways.json
node warehouse/roads.mjs /tmp/buildng-road-ways.json
node warehouse/akure.mjs
```

Road data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
The routing snapshot and older 3D exports can differ.
