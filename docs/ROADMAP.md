# BuildNG Implementation Roadmap

BuildNG is designed to be built incrementally **without stalling on massive upfront engine work**. Every phase produces a shippable, verifiable artifact that works in a real browser.

> **Sequencing note:** BuildNG is scoped as a structured side build alongside primary commitments (such as Coopwise's February 2027 launch and Q1 2027 engineering milestones). Protect focus by shipping small, complete vertical slices rather than opening multiple parallel tracks.

---

## Phase 0 — Foundation, Documentation & First Street Selection (Current)

**Goal:** Lock down the vision, architecture, schemas, and the exact single street/corridor that will serve as Reference Template #1.

- [x] Create `build-ng` repository structure and core documentation (`README.md`, `VISION.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `INTEGRATIONS.md`).
- [x] Author initial JSON Schemas (`schemas/place.schema.json`, `schemas/proposal.schema.json`).
- [ ] Choose open-source license(s) (code license + contributed data/asset license) and add `LICENSE`.
- [ ] Pick **Reference Street #1** — one real, bounded corridor (recommended: 500 m – 1.5 km segment in Akure, Ondo State) with:
  - one concrete, observable problem (e.g., transport bottleneck, drainage/flooding, or market access),
  - one practical, researched proposal with explicit assumptions, and
  - one natural real-world integration point (e.g., a Coopwise cooperative/transport group or school endowment along that corridor).

**Exit criterion:** One real corridor and one concrete proposal are chosen and documented in a brief before writing app code.

---

## Phase 1 — Vertical Slice: 1 Real Street, 1 Animated Proposal, 1 Coopwise Hook

**Goal:** Prove the entire end-to-end loop in a live browser link for **one real street**.

- [ ] Initialize pnpm + Vite + TypeScript + Three.js + React workspace (`apps/world`, `packages/world-sdk`).
- [ ] Implement `packages/world-sdk` core primitives:
  - `latLngToLocalENU` coordinate math,
  - `PlaceModule` / `MountedLayer` lifecycle with strict GPU disposal,
  - v0 **Nigerian Street Kit** (asphalt road ribbons, curbs, open/covered gutters, sidewalks, basic buildings, streetlights, trees, and simple instanced vehicles),
  - camera modes: **Overview**, **Walk/Drive Gameplay**, and **Watchplay** timeline player.
- [ ] Build **Reference Street #1 (`base`)** from real OSM road/building footprints + local ground checks.
- [ ] Build **Proposal #1 (`proposals/<slug>`)**:
  - visual diff over `base` (Current State ↔ Proposed State toggle),
  - animated vehicles/pedestrians along splines demonstrating the operational change,
  - Watchplay 45–60 second guided walkthrough,
  - transparent **Assumptions & Sources** drawer.
- [ ] Wire **Integration #1 (Coopwise)**:
  - clickable in-world landmark/hub opening the HUD integration card,
  - deep-link handoff to a real Coopwise contribution/group page (no payment handling inside Three.js).
- [ ] Deploy the live static site (Vercel / Cloudflare Pages) and record a short demo clip.

**Exit criterion:** Anyone can open one URL on a laptop or phone, watch or walk through Reference Street #1, toggle Current vs. Proposed state, inspect the assumptions, and click through to Coopwise.

---

## Phase 2 — Country Shell: Nigeria → Zone → State → City → Street

**Goal:** Give BuildNG its Google Earth-inspired nationwide geography so any user can zoom from all of Nigeria into contributed streets.

- [ ] Add macro 3D map of Nigeria: 6 geopolitical zones, 36 states + FCT boundaries, and terrain relief.
- [ ] Build `tools/build-registry.ts` to auto-index `world/**/place.json` into `world/registry.json`.
- [ ] Display interactive pins/heat markers on the Nigeria map for every contributed street and active proposal.
- [ ] Implement smooth camera transitions: Country → Zone → State → City → Street Micro Scene (with clean memory disposal when switching places).
- [ ] Add basic search & filter bar (search by state, city, street, proposal category: Transport, Drainage, Energy, Markets, Education, Security/Safety).
- [ ] Add auto-generated OSM preview fallback for cities/streets that don't have a custom Micro Scene yet, with a **"Contribute this street"** CTA button.

**Exit criterion:** Users can navigate from the full 3D map of Nigeria down to any contributed street and back out smoothly.

---

## Phase 3 — Open-Source Contributor Experience & Automated Quality Gates

**Goal:** Make it genuinely easy for developers, designers, and urbanists across Nigeria to contribute their own street or development idea via pull request.

- [ ] Build `tools/create-place` CLI: pass a bounding box or street name → fetches OSM footprints, generates `place.json` + starter `base/layout.json` + starter `scene.ts` ready to edit locally.
- [ ] Expand `NigerianStreetKit` with richer reusable assets (roundabouts, pedestrian bridges, BRT shelters, solar streetlights, market roofs, schools, electric/rail transit prototypes, weather/night presets).
- [ ] Add GitHub Actions CI checks on every PR:
  - JSON Schema validation (`place.schema.json`, `proposal.schema.json`),
  - Nigeria GPS bounding-box and state-match check,
  - asset size and triangle/texture budget enforcement,
  - automatic preview URL per PR so reviewers can walk through a contributor's street in the browser before merging.
- [ ] Publish starter contributor templates and a 5-minute walkthrough video showing how to submit your first street PR.

**Exit criterion:** An outside contributor can fork the repo, scaffold their street in under 10 minutes, preview it locally, pass CI checks, and get it merged without touching core engine code.

---

## Phase 4 — Live Progress Loop, Multi-Tool Integrations & Scale

**Goal:** Close the loop between 3D visualization and real-world progress.

- [ ] Add optional read-only public progress feeds to the integration contract (e.g., Coopwise public milestone progress reflecting in the 3D scene as funded community elements light up or complete).
- [ ] Support additional real-world integrations (local business directories, civic trackers, open transport/budget data feeds).
- [ ] Add shareable deep links (`?place=...&proposal=...&mode=watchplay&t=12`) and lightweight embed cards for articles, X, LinkedIn, and public briefings.
- [ ] Support adjacent-street stitching so neighboring contributed corridors in the same city connect into continuous drivable/walkable districts.
- [ ] Establish community maintainers per geopolitical zone / state as contributions grow.
