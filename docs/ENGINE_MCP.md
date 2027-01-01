# BuildNG Open-Source Engine, Natural Language Scripts & MCP

BuildNG separates its **open-source 3D geospatial engine** (`packages/world-sdk` + `packages/city-engine`) from **civic use cases** built on top of it (such as `akure-city-lab`). Any use case registers its georeferenced place directory, road graph, and scenario definitions, and can be driven declaratively through a single validated JSON format (`schemas/engine-config.schema.json`) in **recording**, **gameplay**, or **watchplay** mode.

## Natural language to Engine Config JSON

Write a plain-English script either in **City lab → Natural script & JSON (MCP)** or through the MCP server:

```text
Drone at 80m from Benin Garage to Akure Shopping Mall at 7:30am, minibus every 10 min, 30s recording, 1.5x speed, slow down to 0.5x at 70%
0%: Leaving Benin Garage with scheduled bay boarding.
55%: Compare street loading with dedicated bays.
85%: Arriving at Akure Shopping Mall · {summary}
```

The deterministic compiler (`packages/city-engine/script-config.ts`) resolves:
- **Use case & scenario** (`distance`, `transport`, `parks`, `school`, `health`)
- **Origin & destination** (fuzzy matched against the use case's place directory or decimal `lat, lng`)
- **Departure clock & scenario parameters** (local speed cap, vehicle service & interval, school children/seats, clinic staffing)
- **Camera & playback** (`overview` or `drone`, track, altitude, duration, base speed `0.25×`–`4×`, dynamic `speedRamp` keyframes, loop, autoplay)
- **Presentation** (`overlayMode: "overlay" | "baked"` — mutually exclusive so text is never duplicated: `"overlay"` records a 100% text-free video and renders glassmorphism HUD exclusively in the player, while `"baked"` burns the Strava card into the video file and hides the player overlay; plus `style`: `strava` / `minimal` / `clean` and `watermark`: `subtle` / `none`)
- **Timed captions** (`@30%:` / `50%:` / `caption:` lines, or the use case's default cues)

## Running the BuildNG MCP Server

Start the stdio JSON-RPC 2.0 MCP server from the repository root:

```sh
pnpm mcp
```

### Example MCP Client Configuration

```json
{
  "mcpServers": {
    "buildng": {
      "command": "node",
      "args": ["/path/to/build-ng/mcp/server.mjs"]
    }
  }
}
```

### Available MCP Tools

| Tool | Purpose |
|---|---|
| `list_use_cases` | Inspect civic/spatial use cases built on the BuildNG OS engine |
| `search_places` | Search georeferenced places, motor parks, schools, and hospitals |
| `compile_natural_script` | Compile natural language into validated Engine Config JSON, simulate routes/metrics, and optionally apply live (`applyToEngine: true`) or save (`saveAs: "slug"`) |
| `create_engine_config` | Validate, simulate, and optionally save or push a structured Engine Config JSON |
| `simulate_config` | Run any Engine Config JSON against the road network and return travel times, dashboards, and resolved captions |
| `set_live_engine_config` | Push a validated config to `build/live-engine-config.json` so an open signed-in City Lab browser session picks it up live |
| `get_live_engine_config` | Read the currently active live engine config |

### Available MCP Resources

- `buildng://schema/engine-config` — formal JSON Schema for Engine Config
- `buildng://use-case/akure-city-lab` — Akure City Lab descriptor and experiences
- `buildng://engine/live-config` — currently active live engine config

## Building a New Use Case on the OS Engine

1. Prepare a georeferenced `places.json`, `roads.json.gz`, and `experiences.json` for your city or domain.
2. Create a `UseCaseDescriptor` (see `packages/city-engine/akure-use-case.ts`) and register it in `createUseCaseRegistry` (`packages/city-engine/use-cases.ts`).
3. The same natural-language compiler, JSON schema, Strava-style video recorder, gameplay playback controls, and MCP tools automatically work with your use case.

## Security & Access Control

The live sync endpoint (`/api/engine/config`) enforces the exact same server-side member/admin session checks and origin checks as the interactive 3D viewer. Signed-out visitors receive `403` and only see the public watch page and scenario films.
