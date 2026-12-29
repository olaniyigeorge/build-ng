# BuildNG

**An open-source, code-driven 3D Nigeria — built street by street, city by city, state by state, and region by region in Three.js.**

BuildNG is a living 3D representation of Nigeria that people can explore like a game or watch like an interactive briefing. Contributors model accurate representations of real places, attach concrete animated development proposals to those places, and connect real working tools (starting with [Coopwise](docs/INTEGRATIONS.md#reference-integration-1-coopwise)) so communities can move from *seeing* an idea to *funding and building* it.

---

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

**Phase 0 — Architecture, Specifications & Schemas.**

Next concrete step before writing engine code: select **Reference Street #1** (one real Nigerian street/corridor with clear on-ground measurements, one concrete development proposal, and one Coopwise integration hook) to prove the entire pipeline end-to-end. See [docs/ROADMAP.md](docs/ROADMAP.md).

---

## License

License selection is pending before the first public release (intended open-source permissive license such as Apache-2.0 or MIT for code, with explicit CC-BY / CC0 rules for contributed 3D assets and geographic data).
