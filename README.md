# BuildNG

**An open-source, code-driven 3D Nigeria — built street by street, city by city, state by state, and region by region in Three.js.**

BuildNG is a living 3D representation of Nigeria that people can explore like a game or watch like an interactive briefing. Contributors model accurate representations of real places, attach concrete animated development proposals to those places, and connect real working tools (starting with [Coopwise](docs/INTEGRATIONS.md#reference-integration-1-coopwise)) so communities can move from *seeing* an idea to *funding and building* it.

---

## City lab

Visitors can watch five recorded Akure flyovers with Strava-style route cards and gameplay-like playback controls (play/pause, `0.25×`–`4×` speed, scrub, loop, HUD toggle). Paid members and admins can open **City lab** to compare routes, local speed limits, managed motor parks, school shuttles and healthcare access, script scenarios in natural language or JSON (including via the BuildNG MCP server), and record Strava-style 3D flights. [Read the model assumptions](docs/CITY_LAB.md), [drive the OS engine via natural language & MCP](docs/ENGINE_MCP.md), and [reproduce a comparison in SQLite](warehouse/README.md#reproduce-city-lab-comparisons).

## Run the street editor

Use Node.js 24+ and pnpm 12. From the repository root, run

```sh
pnpm install
pnpm access:key grant owner admin 365
pnpm dev
```

For first-time setup, save the private key printed by the grant command. Select **Member sign in** and paste it to open the interactive city. Reuse the same key on future visits. Running the grant command again replaces that account’s key. See [access and deployment](docs/CITY_LAB.md#access-and-deployment) for paid access, expiry and sign-out.

Vite opens the local preview in your browser. Use the address printed in the terminal if it doesn't open automatically. Keep the terminal running and use Ctrl+C to stop. The viewer requires WebGL 2.

With the [local Akure South model](blender/README.md), the starting view shows the city and its editable scenes together. Without the model the editor starts with two adjacent Akure samples. The optional extensions open at `/?place=akure-north` for [Akure North](blender/README.md#akure-north) and `/?place=akure-northwest` for [Akure Northwest and FUTA](blender/README.md#akure-northwest). Use **Scene info → World coordinates** to [check a scene against a pin](docs/SCENES.md#check-a-scenes-location). Use the place selector or the searchable World map to jump between streets and scenes. Use **Terrain scale** to compare real-scale elevation, exaggerated slopes and flat ground. [Terrain and accuracy](docs/SCENES.md#terrain-and-accuracy) explains the profiles and source limitations. Select **World map** to navigate, **New scene** to extend an edge, or **Proposed** to sketch additions above the baseline. See [the connected world guide](docs/SCENES.md).

Use **Scene info → [Take Me To](docs/SCENES.md#take-me-to)** to fly to a place at 6 m above ground. **[Place references](docs/SCENES.md#place-references)** packages site photos or short videos with a pin for reconstruction. The [southern extensions](blender/README.md#akure-southwest-and-oda-road-south) open at `/?place=akure-southwest` and `/?place=akure-oda`.

Try **Edit a copy** on Market Street, select **Top view**, choose a tree and tap beside the road. Or open **New scene → Visible area**, frame a neighbourhood and click **Import visible area** to generate a 3D scene from OpenStreetMap. Choose **Single street** for the two-pin editor. Use **Continue street** to reuse the previous endpoint. See [Build a street](docs/SCENES.md) for the reference checklist, controls and export steps.

Run `pnpm test` to check the scene data and geometry, `pnpm build` to type-check and generate `dist/`, and `pnpm preview` to serve the production build locally. Use `pnpm start` for the gated Node server. Publishing `dist/` directly would expose the interactive assets.

## Why BuildNG Exists

Most public development debates stay trapped in PDFs, speeches, or disconnected 2D maps. People rarely get to see their actual street, compare what exists today against a researched upgrade, inspect the math behind an economic claim, or take a direct action from the same place.

BuildNG turns that loop into open-source code:

1. **Accurate reality (`base`):** Represent real Nigerian streets, corridors, landmarks, cities, states, and geopolitical zones in Three.js using real coordinates and ground-verified details.
2. **Playable & watchable proposals (`proposals`):** Build concrete development ideas — transit corridors, drainage, markets, solar microgrids, school upgrades, logistics routes — as animated **gameplay** (walk/drive/inspect) or **watchplay** (guided camera walkthrough) directly inside the 3D world, backed by visible, inspectable assumptions.
3. **Working integrations (`integrations`):** Plug real products and community tools directly into locations inside the 3D world — for example, letting a user click a cooperative hub or school inside a neighborhood and make a real contribution through their connected **Coopwise** account.

---

## What BuildNG Is — and Is Not

| BuildNG is | BuildNG is not |
|---|---|
| A real-coordinate, code-first 3D world of Nigeria in Three.js | A speculative crypto metaverse or closed proprietary engine |
| Open-source and modular so anyone can submit their own street or proposal via PR | A monolithic hand-modeled map owned by one team |
| Grounded in verifiable geometry, public geographic data, and cited assumptions | Unsourced hype renders or arbitrary economic claims |
| Built for public places, infrastructure, and aggregate community needs | A system for profiling, tracking, or mapping private individuals |
| Connected to real external tools (e.g., Coopwise) for action and funding | A payments processor or custodial app inside Three.js |

---

## Documentation Index

| Document | What it covers |
|---|---|
| [docs/VISION.md](docs/VISION.md) | Purpose, core thesis, ethical guardrails, and long-term direction |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Two-layer macro/micro 3D architecture, coordinate math, gameplay/watchplay runtime, performance budgets, and repo layout |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phased build plan from Phase 0 (specs + 1 reference street) through nationwide contributor scale |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | How contributors submit accurate real places (`base`) and development proposals (`proposals`) without merge conflicts |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | Trust boundary and integration spec for plugging live tools (starting with Coopwise) into the 3D world |
| [world/README.md](world/README.md) | Hierarchical directory convention (`world/<zone>/<state>/<city>/<street>/`) |
| [schemas/place.schema.json](schemas/place.schema.json) | Formal JSON Schema for `place.json` manifests |
| [schemas/proposal.schema.json](schemas/proposal.schema.json) | Formal JSON Schema for `proposal.json` development proposals |

---

## Planned Repository Structure

```text
build-ng/
├── apps/
│   └── world/                 # Vite + TypeScript + Three.js interactive web app (Phase 1)
├── packages/
│   └── world-sdk/             # Shared coordinate math, scene contracts, Nigerian street kit (Phase 1)
├── world/
│   └── <zone>/<state>/<city>/<street>/
│       ├── place.json         # Real GPS anchor, bounds, OSM ref, verification level
│       ├── base/              # Accurate Three.js scene + compressed GLB/procedural layout
│       └── proposals/
│           └── <slug>/        # Future state scene, animation paths, assumptions, integrations
├── schemas/                   # JSON Schemas validated automatically in CI
├── tools/                     # OSM scaffolding CLI & asset budget validators (Phase 1–3)
└── docs/                      # Vision, architecture, roadmap, contributing, integrations
```

---

## Current Status

The browser editor supports OpenStreetMap area imports, straight street editing and local drafts. Oda Junction is an approximate sketch based on a map reference. Market Street is a fictional demo anchored near the example coordinates in Akure. The first surveyed corridor, proposal playback, national map and integrations remain on the [roadmap](docs/ROADMAP.md).

---

## License

License selection is pending before the first public release (intended open-source permissive license such as Apache-2.0 or MIT for code, with explicit CC-BY / CC0 rules for contributed 3D assets and geographic data).
