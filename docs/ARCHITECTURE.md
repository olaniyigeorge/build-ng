# BuildNG Technical Architecture

This document defines how BuildNG is engineered so that:
- Nigeria can be explored seamlessly from **country → geopolitical zone → state → city → street**,
- street scenes stay crisp and accurate in Three.js without floating-point jitter,
- contributors can add streets and animated proposals independently via Git PRs,
- users can switch cleanly between **Gameplay** (free movement) and **Watchplay** (guided animated playback) and between **Current State** and **Proposed State**, and
- real external tools (like **Coopwise**) plug in safely without coupling financial or auth logic into the 3D engine.

---

## 1. High-Level System Overview

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                        apps/world (Web Client)                          │
│  ┌────────────────────┐  ┌─────────────────────┐  ┌──────────────────┐ │
│  │  Macro Map Layer   │  │  Micro Street Layer │  │  UI / HUD Layer  │ │
│  │  (Nigeria → State  │◄─┼─► (Three.js Scene   │◄─┼─► Mode Switcher  │ │
│  │   → City OSM/DEM)  │  │   + Proposal Sim)   │  │   Watchplay Bar  │ │
│  └─────────┬──────────┘  └──────────┬──────────┘  │   Assumptions    │ │
│            │                        │             │   Integrations   │ │
│            └───────────┬────────────┘             └────────┬─────────┘ │
│                        ▼                                   │           │
│            packages/world-sdk (Core Runtime)               │           │
│   • WGS84 ↔ ENU local meter projection                     │           │
│   • Place Registry & Dynamic Scene Loader                  │           │
│   • Camera Controller (Overview / Walk / Drive / Watchplay)│           │
│   • Deterministic Spline Traffic & Agent Simulator         │           │
│   • Procedural Nigerian Street Kit (Instanced Three.js)    │           │
└────────────────────────┬───────────────────────────────────┼───────────┘
                         │ Static JSON + GLB/KTX2 + OSM      │ External OAuth /
                         ▼                                   │ Deep Link / Public
         world/<zone>/<state>/<city>/<street>/               │ Read-Only Status API
         (Git-versioned Open-Source Modules)                 ▼
                                                 External Live Tools
                                                 (Coopwise, Directories,
                                                  Open Data Feeds)
```

---

## 2. Two-Layer Geography: Macro Accuracy + Micro Detail

Modeling every street in Nigeria by hand is impossible; rendering only flat 2D maps misses the lived experience. BuildNG solves this with a **two-layer spatial architecture** anchored to real WGS84 coordinates (`EPSG:4326`):

### Layer 1: Macro Layer (Country → Zone → State → LGA → City)
- **Purpose:** Give the entire country real geographic structure on day one so users can browse all 6 geopolitical zones, 36 states + FCT, major highways, and cities immediately.
- **Data sources (open, non-proprietary):**
  - Administrative boundaries (Nigeria zones, states, LGAs) from open geospatial datasets (e.g., GeoBoundaries / Humanitarian Data Exchange / OSM).
  - Road networks, waterways, and building footprints from **OpenStreetMap (OSM)** (served as lightweight vector tiles / PMTiles or pre-baked GeoJSON per city during early phases).
  - Terrain elevation from open DEM datasets (e.g., Copernicus GLO-30 / SRTM / Mapzen Terrarium tiles).
- **Rendering:**
  - The macro view displays Nigeria in 3D with subtle terrain relief, clickable geopolitical zones/states/cities, and visual pins/markers highlighting every street and corridor that has a contributed Micro Scene or active Development Proposal.
  - Selecting a contributed street smoothly transitions the camera down into that street's **Micro Scene** (or loads the OSM-generated starter block if no custom scene exists yet).

### Layer 2: Micro Layer (Street / Corridor / Landmark)
- **Purpose:** High-accuracy, animated Three.js environments built and refined by contributors for specific real streets, junctions, markets, campuses, or transport corridors.
- **Composition:** Each street module combines:
  1. **OSM baseline footprint** (real road centerlines, lane geometry, building footprints, elevation profile).
  2. **Procedural Nigerian Street Kit (`packages/world-sdk`)** — lightweight, reusable, instanced Three.js generators for asphalt/interlock roads, open/covered drainage gutters, sidewalks, roundabouts, streetlights, overhead power poles, market stalls, roadside kiosks, trees, and typical Nigerian vehicle types (danfo/minibuses, keke napep, okada, BRT/coaches, cargo trucks, cars).
  3. **Custom landmarks (`base/assets/*.glb`)** — Draco-compressed GLTF/GLB models for signature buildings, bridges, gates, monuments, or junctions that procedural blocks cannot capture.
  4. **Proposal layers (`proposals/<slug>/`)** — additive or replacement Three.js modules + simulation configs that transform the street when a proposal is toggled on.

---

## 3. Coordinate System & Floating-Point Precision

WebGL / Three.js uses 32-bit floats (`Float32Array`) for vertex positions. Putting a whole country (~1,200 km wide) into one global Three.js coordinate origin causes severe vertex jitter ("floating-point wobble") at street level.

**BuildNG's rule: Geographic storage, local-meter rendering.**

- **In files (`place.json`, OSM exports, routes):** Every anchor and bounding box is stored in **WGS84 decimal degrees (`lat`, `lng`) + elevation in meters (`altMeters`)**.
- **In Three.js runtime:** Each Micro Scene defines a local **East-North-Up (ENU)** tangent plane centered at its `place.json` `anchor` (`(0, 0, 0)` in Three.js meters):
  - `+X` = East (meters)
  - `+Y` = Up (meters)
  - `-Z` = North (meters, standard right-handed Three.js convention)
- `packages/world-sdk` provides deterministic `latLngToLocalENU(lat, lng, anchor)` and `localENUToLatLng(x, z, anchor)` utilities.
- **Why this matters:**
  - Street curbs, lane markings, drainage widths, and vehicle animations stay millimeter-accurate with zero jitter.
  - Two adjacent contributed streets share exact real-world boundaries and can be stitched together cleanly later when neighbors are both contributed.

---

## 4. Module Contract (How Places & Proposals Plug In)

Every place in `world/<zone>/<state>/<city>/<street>/` is a **pure, self-contained module** discovered via a build-time generated registry (`world/registry.json`).

### Directory Anatomy

```text
world/south-west/ondo/akure/oyemekun-road-corridor/
├── place.json                     # Metadata, GPS anchor, bounds, verification status
├── base/
│   ├── scene.ts                   # Exports BaseSceneModule (builds current-state Three.js group)
│   ├── layout.json                # Road segments, building footprints, landmarks, spawn points
│   └── assets/                    # Optional Draco-compressed .glb landmarks (budget-capped)
└── proposals/
    └── dedicated-transit-corridor/
        ├── proposal.json          # Title, problem statement, assumptions, metrics, integrations
        ├── scene.ts               # Exports ProposalSceneModule (diff/overlay over base)
        ├── simulation.json        # Traffic splines, vehicle mixes, pedestrian flows, timings
        └── watchplay.json         # Scripted camera track + timed captions + metric highlights
```

### Runtime Interface (`packages/world-sdk`)

```ts
export interface SceneContext {
  scene: THREE.Scene;
  anchor: { lat: number; lng: number; altMeters: number };
  kit: NigerianStreetKit;          // Reusable instanced meshes & materials
  assets: AssetLoader;             // Cached GLTFLoader + Draco + KTX2
  registerInteractable: (obj: THREE.Object3D, meta: InteractableMeta) => void;
}

export interface PlaceModule {
  id: string;
  mountBase(ctx: SceneContext): Promise<MountedLayer>;
  mountProposal?(proposalId: string, ctx: SceneContext): Promise<MountedLayer>;
}

export interface MountedLayer {
  root: THREE.Group;
  update(dtSeconds: number, simClock: number): void; // Frame-rate independent animation
  dispose(): void;                                    // Strict GPU memory cleanup
}
```

### Clean State Switching (Current vs. Proposed)
When the user switches from **Current (`base`)** to a **Proposal (`proposals/<slug>`)**:
- The runtime either replaces flagged base meshes (`replacesNodeIds` — e.g., replacing an unpaved shoulder with a covered drainage + BRT lane) or mounts additive overlays.
- The active simulation spline set switches seamlessly (e.g., congested mixed-traffic speeds vs. dedicated transit lane throughput).
- The HUD updates to show **Baseline vs. Modeled Proposal Metrics** along with the full assumptions panel.
- Disposing a place calls `dispose()` on every geometry, material, and texture so users can jump between cities without leaking GPU memory.

---

## 5. Gameplay & Watchplay Runtime

Users arrive with different intents and devices — an engineer on a laptop may want to walk around and inspect curb widths, while a citizen on a phone from X/WhatsApp may want a 45-second guided view. Both run on the **exact same Three.js scene**.

### Camera Modes
1. **Overview Mode:** Top-down / angled orbit camera (Google Earth feel) with smooth pan, zoom, and tilt over the country, state, city, or street.
2. **Gameplay — Free Walk / Street View:** First-person or over-the-shoulder ground camera (`WASD` / arrow keys + mouse look on desktop; virtual joystick + drag-look on mobile) locked to terrain/sidewalk height with basic collision bounds.
3. **Gameplay — Ride / Drive Mode:** Attach the camera to a simulated bus, keke, train, or pedestrian agent moving along a proposal's route so users literally experience the commute.
4. **Watchplay Mode (Guided Briefing):**
   - Reads `watchplay.json`: an ordered list of camera keyframes (Catmull-Rom spline), look-at targets, scene state switches (`base` → `proposal`), timed story captions, and metric callouts.
   - Includes Play / Pause / Scrub timeline + "Take Control" button at any moment to drop immediately from Watchplay into Gameplay.

### Animation & Simulation Engine
- **Deterministic & lightweight:** Runs on fixed-step or clamped-`dt` math in TypeScript — no heavy physics engine required for Phase 1–2.
- **Spline traffic & crowd agents:** Vehicles and pedestrians follow road/footpath `CatmullRomCurve3` paths with simple headway spacing, traffic light / junction phases, and configurable spawn rates.
- **Instanced rendering:** Hundreds of vehicles, trees, streetlights, and market stalls render in a handful of draw calls via `THREE.InstancedMesh`, keeping frame rates smooth on integrated GPUs and mid-range phones.
- **Day/night & weather presets (optional per scene):** Simple sun-angle + sky shader presets (Morning Rush, Midday, Dusk/Night — crucial for demonstrating streetlight/solar proposals, and Rainy Season — crucial for drainage proposals).

---

## 6. Tech Stack

| Layer | Choice | Rationale |
|---|---|---|
| Build & Dev Server | **Vite + pnpm workspaces** | Fast HMR, clean monorepo boundaries (`apps/world`, `packages/world-sdk`, `tools`) |
| Language | **TypeScript (strict mode)** | Safe contributor contracts, typed scene SDK, autocomplete for place authors |
| 3D Renderer | **Three.js (WebGL2 baseline)** | Mature, open-source, works across almost all laptops and mobile browsers |
| UI / HUD Shell | **React + Tailwind CSS** | Fast HUD overlays (Watchplay scrubber, Assumptions drawer, Coopwise integration panel, Place switcher) |
| Macro Geospatial Data | **OpenStreetMap + PMTiles / GeoJSON + Open DEM** | Free, open-licensed, zero vendor lock-in, full Nigeria coverage |
| 3D Asset Format | **GLB (glTF 2.0) + Draco geometry + WebP/KTX2 textures** | Industry-standard, compact downloads over Nigerian mobile networks |
| Schema Validation | **Ajv (JSON Schema) + GitHub Actions** | Automated contributor PR checks for manifests, GPS bounds, and file-size budgets |
| Hosting (Phase 1+) | **Static CDN (Cloudflare Pages / Vercel)** | Zero backend cost to serve the core 3D world; external tools provide their own APIs |

---

## 7. Performance & Device Budgets

BuildNG targets **≥ 30 FPS on mid-range Android phones and integrated-GPU laptops** over 4G mobile data. Every contributor PR is checked against hard budgets:

| Metric | Street Module Budget (v1 defaults) |
|---|---|
| Initial app shell download (gzipped) | < 600 KB (excluding lazily loaded street scenes) |
| Single street `base/` total asset size | ≤ 5 MB compressed (GLB + textures) |
| Single proposal `proposals/<slug>/` asset delta | ≤ 3 MB compressed |
| Triangle count per active street view | ≤ 250,000 triangles (desktop) / LOD fallback ≤ 100,000 (mobile) |
| Draw calls per active street view | ≤ 150 draw calls (enforced via `InstancedMesh` + material sharing) |
| Max texture resolution | 1024×1024 (2048×2048 only for primary hero landmark) |

---

## 8. Build-Time Registry & CI Pipeline

Contributors should never edit a central mega-file (which causes constant merge conflicts).

1. Contributors only add or edit files inside `world/<zone>/<state>/<city>/<street>/`.
2. A build script (`tools/build-registry.ts`) scans `world/**/place.json` and `world/**/proposals/*/proposal.json`, validates every file against `schemas/*.schema.json`, verifies coordinates fall inside Nigeria's bounding box (`lat: 4.1°–13.9° N`, `lng: 2.6°–14.7° E`) and match the declared state, checks asset byte budgets, and generates the lightweight `world/registry.json` index used by the app.
3. GitHub Actions runs this validator + TypeScript typecheck + Vite production build on every pull request.
