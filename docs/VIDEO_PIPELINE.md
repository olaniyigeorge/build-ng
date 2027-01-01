# Real-Life Video to 3D Scene Pipeline & Manual Journey Recording

## 1. Video-to-Scene Reconstruction Pipeline

BuildNG can ingest real-life street videos — social media clips (TikTok, Instagram, X, YouTube via `yt-dlp`), pre-recorded phone walkthroughs, drone clips, or BuildNG **Place reference ZIPs** — and build georeferenced 3D scenes (`place.json` + `base/layout.json`) and environment metadata.

### CLI Usage

```sh
# From a local video anchored to a named Akure place
pnpm video:scene --input ./clip.mp4 --place "Akure Shopping Mall" --name "Igbatoro Mall Frontage"

# From a local video with explicit GPS & bearing, writing directly to world/
pnpm video:scene --input ./street.mp4 --lat 7.2365 --lng 5.2144 --bearing 45 --name "Igbatoro Road" --write-world

# From a BuildNG Reference ZIP exported in Scene info -> Place references
pnpm video:scene --input ./site-7.23647-5.21437.zip

# From a social media URL (requires yt-dlp installed locally)
pnpm video:scene --url "https://..." --place "Oja Oba" --name "Oja Oba Market Approach"
```

### What the Pipeline Produces
1. **Media probe & GPS extraction** (`ffprobe`): duration, resolution, FPS, recording timestamp, and embedded ISO-6709 GPS tags when present.
2. **Keyframe & contact-sheet extraction** (`ffmpeg`): extracts crisp keyframes (`frames/frame-001.jpg ...`) and a tiled `contact-sheet.jpg` for human or Vision AI inspection.
3. **Environmental analysis** (`packages/world-sdk/video-scene.ts`): derives daylight clock (`timeOfDay`, `daylightMinutes`), road surface class (`asphalt`, `interlock`, `laterite`, `concrete`), `canopyDensity`, `urbanDensity`, weather, and camera motion scores.
4. **Schema-validated BuildNG 3D scene**: synthesizes `place.json` (valid against `schemas/place.schema.json`) and `base/layout.json` (`type: "area"` with roads, sidewalks, buildings, trees, streetlights, walls, and green verges), plus `reconstruction.json` (`schemas/video-scene.schema.json`) with ready-to-run COLMAP / Nerfstudio photogrammetry commands for dense mesh or 3D Gaussian Splat upgrades.

### In-Browser & MCP Workflows
- **Browser (`Scene info → Place references`)**: pick a local video, set the site pin, and click **Build 3D scene** to analyze frames client-side and load the new 3D scene immediately.
- **MCP (`pnpm mcp`)**:
  - `ingest_video_to_scene` — runs the full pipeline and returns keyframe paths + `contactSheet` + `manifestPath`.
  - `refine_scene_from_observations` — takes exact building heights, setbacks, road width, trees, lights, walls, and lighting observed by a Vision AI agent or surveyor from the keyframes and regenerates the scene accurately.

---

## 2. Manual Game Controls & Live Journey Recording

Select **Free roam** in the bottom navigation bar of the 3D viewer to explore Nigeria manually like a game and record your journey:

- **Travel modes**: **Walk** (2.2 m eye, terrain-locked), **Drive** (3.5 m eye, terrain-locked), **Drone** (free altitude with `Q`/`E`).
- **Controls**: `W`/`A`/`S`/`D` (or `↑`/`↓`) to move, `←`/`→` to turn, `Q`/`E` to descend/ascend, `Shift` to boost, drag/trackpad to look around, plus on-screen touch/mouse buttons.
- **Record journey**: simultaneously records:
  1. A **video recording** (mutually exclusive: **Clean video with no text** by default, or **Baked Strava card** for standalone sharing).
  2. A **replayable Journey JSON** (`version: "1.0"`, timestamped camera poses, lat/lng, heading, speed, and distance) that you can replay in 3D with gameplay controls (`0.25×`–`4×` speed, scrub bar, play/pause), export, or import later.
