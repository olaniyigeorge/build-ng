import type { Scenario, Service, Staffing } from "./scenarios.ts";
import type {
  CaptionCue,
  PlaceEntry,
  UseCaseDescriptor,
} from "./use-cases.ts";

export type EngineMode = "recording" | "gameplay" | "watchplay";

export type NamedPoint = {
  name: string;
  lat: number;
  lng: number;
};

export type SpeedKey = {
  at: number;
  speed: number;
};

export type EngineConfig = {
  version: "1.0";
  engine: "buildng-os-engine";
  useCase: string;
  mode: EngineMode;
  title?: string;
  naturalScript?: string;
  scenario: {
    experience: Scenario["experience"];
    origin: NamedPoint;
    destination: NamedPoint;
    departure: number;
    localLimit: number;
    children: number;
    seats: number;
    service?: Service;
    staffing?: Staffing;
  };
  camera: {
    mode: "overview" | "drone";
    track: 0 | 1;
    heightMetres: number;
    view: "3d" | "2d";
  };
  playback: {
    durationSeconds: number;
    speed: number;
    speedRamp?: SpeedKey[];
    loop: boolean;
    autoplay: boolean;
    visible: [boolean, boolean];
  };
  presentation: {
    overlayMode: "overlay" | "baked";
    style: "strava" | "minimal" | "clean";
    watermark: "subtle" | "none";
    showRouteTrace: boolean;
    showMetrics: boolean;
    showCaptions: boolean;
  };
  captions: CaptionCue[];
};

export const PLAYBACK_SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4] as const;

export function clampSpeed(value: number) {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0.25, Math.min(4, Math.round(value * 100) / 100));
}

export function speedAt(
  baseSpeed: number,
  fraction: number,
  ramp?: SpeedKey[],
) {
  let speed = clampSpeed(baseSpeed);
  if (ramp?.length) {
    for (const key of ramp) {
      if (fraction >= key.at) speed = clampSpeed(key.speed);
    }
  }
  return speed;
}

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "at",
  "in",
  "on",
  "for",
  "with",
  "using",
  "during",
  "comparing",
  "compare",
  "against",
  "and",
  "or",
  "by",
  "of",
  "via",
  "around",
]);

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s.,:-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseCoords(text: string): NamedPoint | undefined {
  const m = text.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
  if (!m) return;
  const lat = Number(m[1]),
    lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
  return { name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, lat, lng };
}

function matchPlace(
  query: string,
  places: PlaceEntry[],
  role?: "station" | "school" | "hospital",
): NamedPoint | undefined {
  const coords = parseCoords(query);
  if (coords) return coords;
  const clean = normalize(query)
    .replace(
      /\b(at \d.*|with .*|comparing .*|using .*|in \d.*|for \d.*|recording.*|gameplay.*|drone.*|overview.*|speed.*)\b.*/i,
      "",
    )
    .trim();
  if (!clean) return;
  const words = clean
    .split(" ")
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
  if (!words.length) return;
  let best: { entry: PlaceEntry; score: number } | undefined;
  for (const entry of places) {
    const name = normalize(entry.name);
    let score = 0;
    if (name === clean) score = 200;
    else if (name.includes(clean)) score = 130;
    else if (clean.includes(name) && name.length >= 4) score = 110;
    else {
      const hits = words.filter((w) => name.includes(w));
      if (hits.length === words.length) score = 90 + hits.length * 5;
      else if (hits.length > 0 && hits.length >= Math.ceil(words.length * 0.6))
        score = hits.length * 25;
    }
    if (!score) continue;
    if (
      role === "station" &&
      (entry.kind === "bus station" || /garage|motor park/i.test(entry.name))
    )
      score += 20;
    if (
      role === "school" &&
      entry.kind === "school" &&
      /school|academy/i.test(entry.name)
    )
      score += 20;
    if (
      role === "hospital" &&
      ["hospital", "clinic"].includes(entry.kind) &&
      /hospital|clinic|^BHC/i.test(entry.name)
    )
      score += 20;
    if (
      !best ||
      score > best.score ||
      (score === best.score && entry.name.length < best.entry.name.length)
    ) {
      best = { entry, score };
    }
  }
  return best
    ? { name: best.entry.name, lat: best.entry.lat, lng: best.entry.lng }
    : undefined;
}

function findNamedPlace(places: PlaceEntry[], name: string): NamedPoint {
  const found =
    places.find((p) => p.name.toLowerCase() === name.toLowerCase()) ??
    places.find((p) => p.name.toLowerCase().includes(name.toLowerCase())) ??
    places[0];
  if (!found) throw Error(`Place "${name}" not found in use case directory`);
  return { name: found.name, lat: found.lat, lng: found.lng };
}

function parseDeparture(text: string): number {
  const m = text.match(/\b(\d{1,2})(?::|\.)(\d{2})\s*(am|pm)?\b/i);
  if (m) {
    let h = Number(m[1]);
    const min = Number(m[2]);
    const meridiem = m[3]?.toLowerCase();
    if (meridiem === "pm" && h < 12) h += 12;
    if (meridiem === "am" && h === 12) h = 0;
    if (h >= 0 && h < 24 && min >= 0 && min < 60) return h * 60 + min;
  }
  const simple = text.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (simple) {
    let h = Number(simple[1]);
    const meridiem = simple[2].toLowerCase();
    if (meridiem === "pm" && h < 12) h += 12;
    if (meridiem === "am" && h === 12) h = 0;
    if (h >= 0 && h < 24) return h * 60;
  }
  if (/\b(dawn|early morning)\b/i.test(text)) return 390; // 06:30
  if (/\b(morning|rush|commute|school run)\b/i.test(text)) return 450; // 07:30
  if (/\b(midday|noon|afternoon)\b/i.test(text)) return 750; // 12:30
  if (/\b(evening|sunset|dusk|pm peak)\b/i.test(text)) return 1050; // 17:30
  if (/\b(night|late)\b/i.test(text)) return 1230; // 20:30
  return 450;
}

function parseExperience(text: string): Scenario["experience"] {
  if (
    /\b(motor park|parks?|minibus|shared taxi|tricycle|keke|okada|motorcycle taxi|city bus|bus bay|roadside|kerb|boarding)\b/i.test(
      text,
    )
  )
    return "parks";
  if (
    /\b(school|shuttle|children|students|pupils|08:00 bell|morning bell|grammar|academy)\b/i.test(
      text,
    )
  )
    return "school";
  if (
    /\b(health|healthcare|hospital|clinic|doctors?|nurses?|staffing|shift|medical)\b/i.test(
      text,
    )
  )
    return "health";
  if (
    /\b(speed limit|local limit|slow zone|calming|cap|km\/h|kph)\b/i.test(text)
  )
    return "transport";
  return "distance";
}

function parseMode(text: string, fallback?: EngineMode): EngineMode {
  if (fallback) return fallback;
  if (/\b(watchplay|briefing|guided tour|walkthrough)\b/i.test(text))
    return "watchplay";
  if (/\b(gameplay|free roam)\b/i.test(text)) return "gameplay";
  if (
    /\b(record|recording|film|clip|mp4|webm|export video|strava card)\b/i.test(
      text,
    )
  )
    return "recording";
  if (/\bvideo\b/i.test(text) && !/\b(baked|burn[\s-]?in)\b/i.test(text))
    return "recording";
  return "gameplay";
}

function parseCaptions(
  text: string,
  fallback: CaptionCue[],
): CaptionCue[] {
  const cues: CaptionCue[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    const timed = line.match(
      /^(?:[-*•]\s*)?(?:@?\s*(\d{1,3})\s*%|at\s+(0?\.\d+|1(?:\.0)?))\s*[:\-–]\s*(.+)$/i,
    );
    if (timed) {
      const at =
        timed[1] !== undefined
          ? Math.max(0, Math.min(1, Number(timed[1]) / 100))
          : Math.max(0, Math.min(1, Number(timed[2])));
      cues.push({ at, text: timed[3].trim().replace(/^["']|["']$/g, "") });
      continue;
    }
    const labeled = line.match(/^(?:caption|say|beat|narration)\s*:\s*(.+)$/i);
    if (labeled) {
      cues.push({
        at: -1,
        text: labeled[1].trim().replace(/^["']|["']$/g, ""),
      });
    }
  }
  if (!cues.length) return fallback.map((c) => ({ ...c }));
  const untimed = cues.filter((c) => c.at < 0);
  if (untimed.length === cues.length) {
    return cues.map((c, i) => ({
      at: cues.length === 1 ? 0 : Math.round((i / cues.length) * 100) / 100,
      text: c.text,
    }));
  }
  const resolved = cues
    .filter((c) => c.at >= 0)
    .sort((a, b) => a.at - b.at);
  if (resolved[0]?.at > 0) resolved[0].at = 0;
  return resolved;
}

function parseSpeedRamp(text: string): SpeedKey[] | undefined {
  const ramp: SpeedKey[] = [];
  const pattern =
    /\b(?:slow(?:\s+down)?|speed(?:\s+up)?|set speed)\s+(?:to\s+)?(\d+(?:\.\d+)?)\s*x\s+(?:at|from|around)\s+(\d{1,3})\s*%/gi;
  for (const m of text.matchAll(pattern)) {
    const speed = clampSpeed(Number(m[1]));
    const at = Math.max(0, Math.min(1, Number(m[2]) / 100));
    ramp.push({ at, speed });
  }
  if (!ramp.length) return undefined;
  ramp.sort((a, b) => a.at - b.at);
  return ramp;
}

export function compileNaturalScript(
  script: string,
  useCase: UseCaseDescriptor,
  overrides: Partial<{
    mode: EngineMode;
    experience: Scenario["experience"];
    durationSeconds: number;
    speed: number;
  }> = {},
): EngineConfig {
  const raw = script.trim();
  const experience = overrides.experience ?? parseExperience(raw);
  const mode = parseMode(raw, overrides.mode);
  const def = useCase.experiences[experience];

  // Extract origin / destination phrases
  let originPhrase = "",
    destPhrase = "";
  const routeMatch =
    raw.match(/\bfrom\s+([^,\n.;]+?)\s+to\s+([^,\n.;]+)/i) ??
    raw.match(/\bbetween\s+([^,\n.;]+?)\s+and\s+([^,\n.;]+)/i) ??
    raw.match(/([^,\n.;]+?)\s*(?:->|→)\s*([^,\n.;]+)/);
  if (routeMatch) {
    originPhrase = routeMatch[1].trim();
    destPhrase = routeMatch[2].trim();
  } else {
    const toOnly = raw.match(/\bto\s+([^,\n.;]+)/i);
    if (toOnly) destPhrase = toOnly[1].trim();
  }

  const originRole = experience === "parks" ? "station" : undefined;
  const destRole =
    experience === "school"
      ? "school"
      : experience === "health"
        ? "hospital"
        : undefined;

  const origin =
    (originPhrase && matchPlace(originPhrase, useCase.places, originRole)) ||
    findNamedPlace(useCase.places, def.origin ?? useCase.defaultOrigin);
  const destination =
    (destPhrase && matchPlace(destPhrase, useCase.places, destRole)) ||
    findNamedPlace(
      useCase.places,
      def.destination ?? useCase.defaultDestination,
    );

  const departure = parseDeparture(raw);

  // Local speed limit
  const limitMatch = raw.match(/\b(\d{1,2})\s*(?:km\/h|kph)\b/i);
  const localLimit = limitMatch
    ? Math.max(5, Math.min(80, Math.round(Number(limitMatch[1]))))
    : 15;

  // School parameters
  const childrenMatch = raw.match(
    /\b(\d{1,4})\s*(?:children|kids|students|pupils)\b/i,
  );
  const seatsMatch = raw.match(
    /\b(\d{1,4})[-\s]*(?:seat(?:er|s)?)\b/i,
  );
  const children = childrenMatch
    ? Math.max(1, Math.min(10000, Number(childrenMatch[1])))
    : 30;
  const seats = seatsMatch
    ? Math.max(0, Math.min(10000, Number(seatsMatch[1])))
    : 18;

  // Parks service
  let service: Service | undefined;
  if (experience === "parks" && def.services?.length) {
    const matched =
      def.services.find((s) =>
        raw.toLowerCase().includes(s.name.toLowerCase()),
      ) ??
      (/\bkeke\b/i.test(raw)
        ? def.services.find((s) => /tricycle/i.test(s.name))
        : /\bokada\b/i.test(raw)
          ? def.services.find((s) => /motorcycle/i.test(s.name))
          : /\bbus\b/i.test(raw)
            ? def.services.find((s) => /city bus/i.test(s.name))
            : /\btaxi\b/i.test(raw)
              ? def.services.find((s) => /taxi/i.test(s.name))
              : undefined) ??
      def.services[0];
    const intervalMatch = raw.match(
      /\b(\d{1,3})\s*(?:-?\s*min(?:ute)?s?\s*(?:interval|headway|bay|departures?)|every\s+\d+)/i,
    );
    const everyMatch = raw.match(/\bevery\s+(\d{1,3})\s*min/i);
    const managedInterval = Math.max(
      1,
      Math.min(
        180,
        Number(everyMatch?.[1] ?? intervalMatch?.[1] ?? matched.managedInterval),
      ),
    );
    service = {
      name: matched.name,
      seats: matched.seats,
      interval: matched.interval,
      managedInterval,
      boarding: matched.boarding,
      bayBoarding: matched.bayBoarding,
    };
  }

  // Health staffing
  let staffing: Staffing | undefined;
  if (experience === "health" && def.staffing) {
    const docMatch = raw.match(/\b(\d{1,3})\s*doctors?\b/i);
    const nurseMatch = raw.match(/\b(\d{1,3})\s*nurses?\b/i);
    const shiftMatch = raw.match(/\b(\d{1,2})\s*(?:-|\s)?h(?:our|r)?s?\s*shift\b/i);
    staffing = {
      ...def.staffing,
      plannedDoctors: docMatch
        ? Math.min(10000, Number(docMatch[1]))
        : def.staffing.plannedDoctors,
      plannedNurses: nurseMatch
        ? Math.min(10000, Number(nurseMatch[1]))
        : def.staffing.plannedNurses,
      hours: shiftMatch
        ? Math.max(1, Math.min(24, Number(shiftMatch[1])))
        : def.staffing.hours,
    };
  }

  // Camera
  const wantsOverview = /\b(overview|top view|bird'?s?\s*eye|wide view)\b/i.test(
    raw,
  );
  const cameraMode: "overview" | "drone" =
    wantsOverview && !/\bdrone\b/i.test(raw) ? "overview" : "drone";
  const heightMatch = raw.match(
    /\b(\d{2,3})\s*(?:m|metres?|meters?)\b/i,
  );
  const heightMetres = heightMatch
    ? Math.max(20, Math.min(400, Number(heightMatch[1])))
    : /\b(low|close|street)\b/i.test(raw)
      ? 45
      : /\b(high|wide|aerial)\b/i.test(raw)
        ? 150
        : 80;
  const track: 0 | 1 =
    /\b(baseline|roadside|before|current)\b/i.test(raw) &&
    !/\b(managed|proposed|after|alternative|shuttle|speed limit)\b/i.test(raw)
      ? 0
      : experience === "distance" || experience === "health"
        ? /\bwalk(?:ing)?\b/i.test(raw) && !/\bdriv/i.test(raw)
          ? 1
          : 0
        : 1;
  const view: "3d" | "2d" = /\b(2d|flat map)\b/i.test(raw) ? "2d" : "3d";

  // Playback
  const secMatch = raw.match(/\b(\d{1,3})\s*(?:s|sec|secs|seconds?)\b/i);
  const minMatch = raw.match(/\b(\d)\s*(?:min|minutes?)\s*(?:video|film|clip|length|flight)\b/i);
  const durationSeconds =
    overrides.durationSeconds ??
    (secMatch
      ? Math.max(5, Math.min(300, Number(secMatch[1])))
      : minMatch
        ? Math.max(5, Math.min(300, Number(minMatch[1]) * 60))
        : mode === "recording"
          ? 30
          : 30);

  const speedMatch = raw.match(/\b(\d+(?:\.\d+)?)\s*x\b/i);
  const speed = clampSpeed(
    overrides.speed ??
      (speedMatch
        ? Number(speedMatch[1])
        : /\b(slow[\s-]?mo|half speed|slow)\b/i.test(raw)
          ? 0.5
          : /\b(double speed|fast|timelapse)\b/i.test(raw)
            ? 2
            : 1),
  );
  const speedRamp = parseSpeedRamp(raw);
  const loop = /\b(loop|repeat)\b/i.test(raw);

  // Presentation: mutually exclusive — either live UI overlay (clean text-free video) or baked into the video file
  const overlayMode: "overlay" | "baked" =
    /\b(baked|burn[\s-]?in|burned[\s-]?in|on video|in video|standalone video)\b/i.test(
      raw,
    ) && !/\b(no text|clean video|overlay only|raw video)\b/i.test(raw)
      ? "baked"
      : "overlay";
  const style: "strava" | "minimal" | "clean" = /\b(clean|no hud)\b/i.test(raw)
    ? "clean"
    : /\bminimal\b/i.test(raw)
      ? "minimal"
      : "strava";
  const watermark: "subtle" | "none" = /\bno watermark\b/i.test(raw)
    ? "none"
    : "subtle";

  const captions = parseCaptions(raw, def.script);

  return {
    version: "1.0",
    engine: "buildng-os-engine",
    useCase: useCase.id,
    mode,
    title: `${def.title} · ${origin.name} → ${destination.name}`,
    naturalScript: raw || undefined,
    scenario: {
      experience,
      origin,
      destination,
      departure,
      localLimit,
      children,
      seats,
      ...(service ? { service } : {}),
      ...(staffing ? { staffing } : {}),
    },
    camera: {
      mode: cameraMode,
      track,
      heightMetres,
      view,
    },
    playback: {
      durationSeconds,
      speed,
      ...(speedRamp ? { speedRamp } : {}),
      loop,
      autoplay: mode !== "gameplay",
      visible: [true, true],
    },
    presentation: {
      overlayMode,
      style,
      watermark,
      showRouteTrace: style !== "clean",
      showMetrics: style !== "clean",
      showCaptions: style !== "clean",
    },
    captions,
  };
}

export function validateEngineConfig(value: unknown): EngineConfig {
  if (!value || typeof value !== "object")
    throw Error("Engine config must be a JSON object");
  const cfg = value as Partial<EngineConfig>;
  if (cfg.version !== "1.0" || cfg.engine !== "buildng-os-engine")
    throw Error('Expected version "1.0" and engine "buildng-os-engine"');
  if (!cfg.useCase || !/^[a-z0-9-]+$/.test(cfg.useCase))
    throw Error("Invalid useCase slug");
  if (!["recording", "gameplay", "watchplay"].includes(cfg.mode ?? ""))
    throw Error("mode must be recording, gameplay, or watchplay");
  const s = cfg.scenario;
  if (
    !s ||
    !["distance", "transport", "parks", "school", "health"].includes(
      s.experience,
    ) ||
    !s.origin ||
    !s.destination ||
    ![s.origin.lat, s.origin.lng, s.destination.lat, s.destination.lng].every(
      Number.isFinite,
    ) ||
    !Number.isInteger(s.departure) ||
    s.departure < 0 ||
    s.departure >= 1440
  )
    throw Error("Invalid scenario in engine config");
  const c = cfg.camera;
  if (
    !c ||
    !["overview", "drone"].includes(c.mode) ||
    ![0, 1].includes(c.track) ||
    !Number.isFinite(c.heightMetres) ||
    c.heightMetres < 20 ||
    c.heightMetres > 400 ||
    !["3d", "2d"].includes(c.view)
  )
    throw Error("Invalid camera settings in engine config");
  const p = cfg.playback;
  if (
    !p ||
    !Number.isFinite(p.durationSeconds) ||
    p.durationSeconds < 5 ||
    p.durationSeconds > 300 ||
    !Number.isFinite(p.speed) ||
    p.speed < 0.25 ||
    p.speed > 4 ||
    !Array.isArray(p.visible) ||
    p.visible.length !== 2
  )
    throw Error("Invalid playback settings in engine config");
  const pr = cfg.presentation;
  if (
    !pr ||
    (pr.overlayMode !== undefined &&
      !["overlay", "baked"].includes(pr.overlayMode)) ||
    !["strava", "minimal", "clean"].includes(pr.style) ||
    !["subtle", "none"].includes(pr.watermark)
  )
    throw Error("Invalid presentation settings in engine config");
  if (!pr.overlayMode) pr.overlayMode = "overlay";
  if (!Array.isArray(cfg.captions))
    throw Error("captions must be an array");
  return cfg as EngineConfig;
}

export function engineConfigToScenario(cfg: EngineConfig): Scenario {
  return {
    experience: cfg.scenario.experience,
    from: { lat: cfg.scenario.origin.lat, lng: cfg.scenario.origin.lng },
    to: {
      lat: cfg.scenario.destination.lat,
      lng: cfg.scenario.destination.lng,
    },
    departure: cfg.scenario.departure,
    localLimit: cfg.scenario.localLimit,
    children: cfg.scenario.children,
    seats: cfg.scenario.seats,
    service: cfg.scenario.service,
    staffing: cfg.scenario.staffing,
  };
}
