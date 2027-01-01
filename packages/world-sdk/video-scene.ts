import { layoutEast, layoutNorth } from "./coordinates.ts";
import { check, placeId, type Place, type Street } from "./places.ts";
import { type Area, type MapObject, type XY } from "./area.ts";

export type FrameSample = {
  index: number;
  timeSeconds: number;
  path?: string;
  brightness: number; // 0..1
  greenRatio: number; // 0..1 (foliage/canopy signal)
  skyRatio: number; // 0..1 (openness vs street canyon)
  warmth: number; // -1..1 (cool overcast/dusk vs warm sun/laterite)
  motionScore: number; // 0..1 (estimated camera movement between frames)
};

export type ObservedBuilding = {
  label?: string;
  side: "left" | "right";
  alongMetres: number;
  setbackMetres?: number;
  widthMetres: number;
  depthMetres: number;
  heightMetres: number;
  kind?: "shop" | "house" | "building" | "kiosk";
};

export type ObservedTree = {
  side: "left" | "right";
  alongMetres: number;
  offsetMetres?: number;
};

export type ObservedLight = {
  side: "left" | "right";
  alongMetres: number;
};

export type ObservedWall = {
  side: "left" | "right";
  startMetres: number;
  endMetres: number;
  setbackMetres?: number;
};

export type VideoEnvironment = {
  timeOfDay: "dawn" | "morning" | "midday" | "afternoon" | "dusk" | "night";
  daylightMinutes: number;
  surface: "asphalt" | "interlock" | "laterite" | "concrete";
  canopyDensity: number;
  urbanDensity: number;
  avgBrightness?: number;
  warmth?: number;
  weather?: "clear" | "overcast" | "rain";
};

export type VideoSceneManifest = {
  version: "1.0";
  source: {
    filename: string;
    kind:
      | "social-media"
      | "street-walkthrough"
      | "drone"
      | "reference-zip"
      | "browser-upload";
    url?: string;
    durationSeconds?: number;
    width?: number;
    height?: number;
    fps?: number;
    recordedAt?: string;
    gpsSource?: "exif" | "reference-zip" | "user-pin" | "place-lookup";
  };
  location: {
    name: string;
    zone: string;
    state: string;
    city: string;
    lat: number;
    lng: number;
    altMeters?: number;
    bearingDeg?: number;
  };
  environment: VideoEnvironment;
  scene: {
    layoutType: "area" | "street";
    corridorLengthMetres: number;
    corridorWidthMetres: number;
    roadWidthMetres: number;
    hasSidewalk?: boolean;
    hasDrainage?: boolean;
    buildings?: ObservedBuilding[];
    trees?: ObservedTree[];
    lights?: ObservedLight[];
    walls?: ObservedWall[];
    pois?: { name: string; x: number; z: number }[];
    notes?: string;
  };
  frames: FrameSample[];
  photogrammetry?: {
    contactSheet?: string;
    framesDir?: string;
    colmapCommand?: string;
    splatCommand?: string;
  };
};

// Analyze raw RGB pixel buffer (width * height * 3 bytes) from a video keyframe
// into deterministic environmental signals (works in both Node and browser).
export function analyzeRgbFrame(
  rgb: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  stride = 3,
  prevRgb?: Uint8Array | Uint8ClampedArray,
): Omit<FrameSample, "index" | "timeSeconds" | "path"> {
  const pixels = Math.max(1, width * height);
  const topCutoff = Math.floor(height * 0.35);
  let lumSum = 0,
    warmSum = 0,
    greenHits = 0,
    skyHits = 0,
    topPixels = 0,
    motionSum = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * stride;
      const r = rgb[i] / 255;
      const g = rgb[i + 1] / 255;
      const b = rgb[i + 2] / 255;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumSum += lum;
      warmSum += r - b;
      if (g > r * 1.08 && g > b * 1.12 && g > 0.18) greenHits++;
      if (y < topCutoff) {
        topPixels++;
        if (lum > 0.52 && (b >= r * 0.92 || lum > 0.78)) skyHits++;
      }
      if (prevRgb && prevRgb.length >= i + 3) {
        motionSum +=
          (Math.abs(rgb[i] - prevRgb[i]) +
            Math.abs(rgb[i + 1] - prevRgb[i + 1]) +
            Math.abs(rgb[i + 2] - prevRgb[i + 2])) /
          (3 * 255);
      }
    }
  }
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    brightness: round(Math.max(0, Math.min(1, lumSum / pixels))),
    greenRatio: round(Math.max(0, Math.min(1, greenHits / pixels))),
    skyRatio: round(
      Math.max(0, Math.min(1, skyHits / Math.max(1, topPixels))),
    ),
    warmth: round(Math.max(-1, Math.min(1, (warmSum / pixels) * 2.5))),
    motionScore: prevRgb
      ? round(Math.max(0, Math.min(1, (motionSum / pixels) * 4)))
      : 0,
  };
}

export function inferEnvironmentFromFrames(
  frames: FrameSample[],
  recordedAt?: string,
): VideoEnvironment {
  if (!frames.length) {
    return {
      timeOfDay: "morning",
      daylightMinutes: 540,
      surface: "asphalt",
      canopyDensity: 0.25,
      urbanDensity: 0.55,
      avgBrightness: 0.55,
      warmth: 0.1,
      weather: "clear",
    };
  }
  const avg = (fn: (f: FrameSample) => number) =>
    frames.reduce((s, f) => s + fn(f), 0) / frames.length;
  const avgBrightness = avg((f) => f.brightness);
  const green = avg((f) => f.greenRatio);
  const sky = avg((f) => f.skyRatio);
  const warmth = avg((f) => f.warmth);

  // Use EXIF recording timestamp when available; otherwise estimate from brightness + warmth
  let daylightMinutes = 600;
  let timeOfDay: VideoEnvironment["timeOfDay"] = "morning";
  const timeMatch = recordedAt?.match(/T(\d{2}):(\d{2})/);
  if (timeMatch) {
    daylightMinutes = Number(timeMatch[1]) * 60 + Number(timeMatch[2]);
  } else if (avgBrightness < 0.2) {
    daylightMinutes = 1230;
  } else if (avgBrightness < 0.36) {
    daylightMinutes = warmth > 0.12 ? 1065 : 390;
  } else if (avgBrightness > 0.62) {
    daylightMinutes = 750;
  } else {
    daylightMinutes = warmth > 0.18 ? 960 : 540;
  }

  if (daylightMinutes < 360 || daylightMinutes >= 1170) timeOfDay = "night";
  else if (daylightMinutes < 450) timeOfDay = "dawn";
  else if (daylightMinutes < 660) timeOfDay = "morning";
  else if (daylightMinutes < 870) timeOfDay = "midday";
  else if (daylightMinutes < 1030) timeOfDay = "afternoon";
  else timeOfDay = "dusk";

  const canopyDensity = Math.round(Math.min(1, green * 2.6) * 100) / 100;
  // Lower sky ratio + lower green ratio indicates denser built-up street frontage
  const urbanDensity =
    Math.round(
      Math.max(0.15, Math.min(0.95, 1 - sky * 0.55 - canopyDensity * 0.35)) *
        100,
    ) / 100;
  const surface: VideoEnvironment["surface"] =
    warmth > 0.32 ? "laterite" : avgBrightness > 0.65 ? "concrete" : "asphalt";
  const weather: VideoEnvironment["weather"] =
    avgBrightness < 0.42 && warmth < 0.02 ? "overcast" : "clear";

  return {
    timeOfDay,
    daylightMinutes,
    surface,
    canopyDensity,
    urbanDensity,
    avgBrightness: Math.round(avgBrightness * 1000) / 1000,
    warmth: Math.round(warmth * 1000) / 1000,
    weather,
  };
}

// Parse ISO-6709 GPS tags embedded in iPhone/Android/social MP4 metadata (e.g. "+07.2365+005.2144+351.2/")
export function parseIso6709(tag?: string): {
  lat: number;
  lng: number;
  altMeters?: number;
} | null {
  if (!tag) return null;
  const m = tag
    .trim()
    .match(/^([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?/);
  if (!m) return null;
  const lat = Number(m[1]),
    lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const altMeters = m[3] ? Number(m[3]) : undefined;
  return { lat, lng, ...(Number.isFinite(altMeters) ? { altMeters } : {}) };
}

function rotateXY(x: number, z: number, rad: number): XY {
  const c = Math.cos(rad),
    s = Math.sin(rad);
  return [
    Math.round((x * c + z * s) * 100) / 100,
    Math.round((-x * s + z * c) * 100) / 100,
  ];
}

function clampToBox(
  [x, z]: XY,
  halfW: number,
  halfD: number,
): XY {
  return [
    Math.round(Math.max(-halfW, Math.min(halfW, x)) * 100) / 100,
    Math.round(Math.max(-halfD, Math.min(halfD, z)) * 100) / 100,
  ];
}

function rectRing(
  cx: number,
  cz: number,
  w: number,
  d: number,
  bearingRad: number,
  halfW: number,
  halfD: number,
): XY[] {
  const hw = w / 2,
    hd = d / 2;
  const corners: XY[] = [
    [cx - hw, cz - hd],
    [cx + hw, cz - hd],
    [cx + hw, cz + hd],
    [cx - hw, cz + hd],
    [cx - hw, cz - hd],
  ];
  return corners.map(([x, z]) =>
    clampToBox(rotateXY(x, z, bearingRad), halfW, halfD),
  );
}

// Synthesize a schema-valid, georeferenced BuildNG Street/Area scene from a
// VideoSceneManifest (combining real video visual metrics, optional user/AI
// observations, and optional OSM base objects).
export function buildSceneFromVideoManifest(
  manifest: VideoSceneManifest,
  baseOsmObjects: MapObject[] = [],
): Street {
  const { location, environment, scene, frames, source } = manifest;
  const bearingRad = ((location.bearingDeg ?? 0) * Math.PI) / 180;
  const corridorLen = Math.max(
    60,
    Math.min(1200, Math.round(scene.corridorLengthMetres)),
  );
  const corridorW = Math.max(
    60,
    Math.min(1200, Math.round(scene.corridorWidthMetres)),
  );
  const roadW = Math.max(4, Math.min(30, scene.roadWidthMetres));

  // Bounding box centered on the georeferenced pin
  const latHalf = corridorLen / 2 / layoutNorth;
  const lngHalf = corridorW / 2 / layoutEast(location.lat);
  const bounds = {
    north: location.lat + latHalf,
    south: location.lat - latHalf,
    east: location.lng + lngHalf,
    west: location.lng - lngHalf,
  };
  const halfW = ((bounds.east - bounds.west) * layoutEast(location.lat)) / 2 - 0.5;
  const halfD = ((bounds.north - bounds.south) * layoutNorth) / 2 - 0.5;

  const objects: MapObject[] = [...baseOsmObjects];

  // Primary road spine oriented along the video travel bearing
  const spineHalf = Math.min(halfD, halfW) * 0.92;
  objects.push({
    type: "path",
    kind: "road",
    width: roadW,
    points: [
      clampToBox(rotateXY(0, spineHalf, bearingRad), halfW, halfD),
      clampToBox(rotateXY(0, -spineHalf, bearingRad), halfW, halfD),
    ],
  });

  // Sidewalks / drainage shoulders along both edges when observed or default urban street
  if (scene.hasSidewalk !== false) {
    for (const sign of [-1, 1]) {
      const offset = roadW / 2 + 1.6;
      objects.push({
        type: "path",
        kind: "footpath",
        width: 2.2,
        points: [
          clampToBox(rotateXY(sign * offset, spineHalf, bearingRad), halfW, halfD),
          clampToBox(rotateXY(sign * offset, -spineHalf, bearingRad), halfW, halfD),
        ],
      });
    }
  }

  // Buildings: use explicit observations if present, otherwise derive representative
  // corridor massing from video frame-by-frame urban density & brightness cues.
  const buildings: ObservedBuilding[] =
    scene.buildings && scene.buildings.length
      ? scene.buildings
      : (() => {
          const derived: ObservedBuilding[] = [];
          const countPerSide = Math.max(
            2,
            Math.min(12, Math.round((corridorLen / 22) * environment.urbanDensity)),
          );
          const span = spineHalf * 1.65;
          for (const side of ["left", "right"] as const) {
            for (let i = 0; i < countPerSide; i++) {
              const frac = (i + 0.5) / countPerSide;
              const frame = frames[Math.min(frames.length - 1, Math.floor(frac * frames.length))];
              const localSky = frame ? frame.skyRatio : 0.4;
              const height = Math.round((4.2 + (1 - localSky) * 7.5) * 10) / 10;
              const along = -span / 2 + frac * span;
              derived.push({
                side,
                alongMetres: Math.round(along),
                setbackMetres: 4.5 + (i % 2) * 1.5,
                widthMetres: 10 + (i % 3) * 3,
                depthMetres: 11 + ((i + (side === "right" ? 1 : 0)) % 3) * 2.5,
                heightMetres: height,
                kind: "building",
              });
            }
          }
          return derived;
        })();

  for (const b of buildings) {
    const sign = b.side === "left" ? -1 : 1;
    const setback = b.setbackMetres ?? 4.5;
    const cx = sign * (roadW / 2 + setback + b.depthMetres / 2);
    const cz = -b.alongMetres;
    const ring = rectRing(
      cx,
      cz,
      b.depthMetres,
      b.widthMetres,
      bearingRad,
      halfW,
      halfD,
    );
    objects.push({
      type: "surface",
      kind: "building",
      height: Math.max(2.5, Math.min(120, b.heightMetres)),
      rings: [ring],
    });
  }

  // Compound/perimeter walls when observed
  for (const w of scene.walls ?? []) {
    const sign = w.side === "left" ? -1 : 1;
    const offset = roadW / 2 + (w.setbackMetres ?? 3.2);
    objects.push({
      type: "path",
      kind: "wall",
      width: 0.4,
      points: [
        clampToBox(rotateXY(sign * offset, -w.startMetres, bearingRad), halfW, halfD),
        clampToBox(rotateXY(sign * offset, -w.endMetres, bearingRad), halfW, halfD),
      ],
    });
  }

  // Trees: explicit observations or derived from canopyDensity
  const trees: ObservedTree[] =
    scene.trees && scene.trees.length
      ? scene.trees
      : (() => {
          const derived: ObservedTree[] = [];
          const count = Math.round(environment.canopyDensity * (corridorLen / 10));
          for (let i = 0; i < count; i++) {
            const side: "left" | "right" = i % 2 === 0 ? "left" : "right";
            const frac = (i + 0.5) / Math.max(1, count);
            const along = (frac - 0.5) * spineHalf * 1.7;
            derived.push({ side, alongMetres: along, offsetMetres: 3.1 });
          }
          return derived;
        })();

  for (const t of trees) {
    const sign = t.side === "left" ? -1 : 1;
    const x = sign * (roadW / 2 + (t.offsetMetres ?? 3));
    const at = clampToBox(rotateXY(x, -t.alongMetres, bearingRad), halfW, halfD);
    objects.push({ type: "spot", kind: "tree", at });
  }

  // Streetlights: explicit observations or regular kerb spacing
  const lights: ObservedLight[] =
    scene.lights && scene.lights.length
      ? scene.lights
      : (() => {
          const derived: ObservedLight[] = [];
          for (let z = -spineHalf * 0.8; z <= spineHalf * 0.8; z += 28) {
            derived.push({
              side: Math.round(z / 28) % 2 === 0 ? "left" : "right",
              alongMetres: z,
            });
          }
          return derived;
        })();

  for (const l of lights) {
    const sign = l.side === "left" ? -1 : 1;
    const x = sign * (roadW / 2 + 1.1);
    const at = clampToBox(rotateXY(x, -l.alongMetres, bearingRad), halfW, halfD);
    objects.push({ type: "spot", kind: "light", at });
  }

  // Green verge strips when canopy is rich
  if (environment.canopyDensity >= 0.35) {
    for (const sign of [-1, 1]) {
      const gx = sign * (roadW / 2 + 2.8);
      objects.push({
        type: "surface",
        kind: "green",
        height: 0,
        rings: [
          rectRing(gx, 0, 2.2, spineHalf * 1.5, bearingRad, halfW, halfD),
        ],
      });
    }
  }

  // Observed POIs
  for (const poi of scene.pois ?? []) {
    objects.push({
      type: "spot",
      kind: "poi",
      at: clampToBox([poi.x, poi.z], halfW, halfD),
    });
  }

  const area: Area = {
    type: "area",
    bounds,
    objects,
    importedAt: new Date().toISOString(),
  };

  const noteParts = [
    scene.notes?.trim(),
    `Reconstructed from video (${source.filename}, ${frames.length} keyframes, ${environment.timeOfDay}, ${environment.surface}, canopy ${Math.round(environment.canopyDensity * 100)}%).`,
  ].filter(Boolean);

  const place: Place = {
    id: placeId(location.zone, location.state, location.city, location.name),
    name: location.name,
    zone: location.zone,
    state: location.state,
    city: location.city,
    anchor: {
      lat: (bounds.north + bounds.south) / 2,
      lng: (bounds.east + bounds.west) / 2,
      altMeters: location.altMeters ?? 0,
    },
    bounds,
    verification: {
      level:
        source.gpsSource === "exif" || source.gpsSource === "reference-zip"
          ? "community-refined"
          : "draft",
      notes: noteParts.join(" ").slice(0, 500),
    },
  };

  const street: Street = { place, layout: area };
  check(street);
  return street;
}
