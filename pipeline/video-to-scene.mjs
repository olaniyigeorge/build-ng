#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, strFromU8 } from "fflate";
import {
  analyzeRgbFrame,
  buildSceneFromVideoManifest,
  inferEnvironmentFromFrames,
  parseIso6709,
} from "../packages/world-sdk/video-scene.ts";
import { defaultUseCaseRegistry } from "../packages/city-engine/akure-use-case.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function slugify(s) {
  return String(s || "video-scene")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function runBin(bin, args, opts = {}) {
  return execFileSync(bin, args, {
    encoding: opts.binary ? undefined : "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function probeVideo(videoPath) {
  const out = runBin("ffprobe", [
    "-v",
    "quiet",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    videoPath,
  ]);
  const info = JSON.parse(out);
  const vstream = (info.streams || []).find((s) => s.codec_type === "video");
  const tags = {
    ...(info.format?.tags || {}),
    ...(vstream?.tags || {}),
  };
  let fps = 30;
  if (vstream?.r_frame_rate && vstream.r_frame_rate.includes("/")) {
    const [num, den] = vstream.r_frame_rate.split("/").map(Number);
    if (num > 0 && den > 0) fps = Math.round((num / den) * 100) / 100;
  }
  const durationSeconds = Number(info.format?.duration || vstream?.duration || 0);
  const gpsTag =
    tags["com.apple.quicktime.location.ISO6709"] ||
    tags.location ||
    tags["location-eng"] ||
    tags.LOCATION;
  const gps = parseIso6709(gpsTag);
  const recordedAt =
    tags.creation_time || tags["com.apple.quicktime.creationdate"];
  return {
    durationSeconds: Number.isFinite(durationSeconds)
      ? Math.round(durationSeconds * 100) / 100
      : 0,
    width: Number(vstream?.width || 0),
    height: Number(vstream?.height || 0),
    fps,
    recordedAt,
    gps,
  };
}

export function extractAndAnalyzeFrames(
  videoPath,
  framesDir,
  durationSeconds,
  maxFrames = 12,
) {
  mkdirSync(framesDir, { recursive: true });
  const count = Math.max(2, Math.min(36, maxFrames));
  const rate =
    durationSeconds > 0
      ? Math.max(0.1, Math.min(2, count / durationSeconds))
      : 1;

  // Extract clean full-res keyframes for visual inspection / Vision AI / COLMAP
  runBin("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-i",
    videoPath,
    "-vf",
    `fps=${rate.toFixed(4)}`,
    "-frames:v",
    String(count),
    "-q:v",
    "3",
    join(framesDir, "frame-%03d.jpg"),
  ]);

  const files = readdirSync(framesDir)
    .filter((f) => /^frame-\d+\.jpg$/.test(f))
    .sort();

  // Build contact sheet (4 columns) for rapid visual or multimodal review
  const contactSheet = join(dirname(framesDir), "contact-sheet.jpg");
  if (files.length >= 2) {
    const cols = Math.min(4, files.length);
    const rows = Math.ceil(files.length / cols);
    try {
      runBin("ffmpeg", [
        "-y",
        "-v",
        "error",
        "-i",
        join(framesDir, "frame-%03d.jpg"),
        "-vf",
        `scale=320:-1,tile=${cols}x${rows}`,
        "-frames:v",
        "1",
        "-q:v",
        "4",
        contactSheet,
      ]);
    } catch {}
  }

  // Analyze each keyframe in small RGB24 (64x36) for fast deterministic environment metrics
  const w = 64,
    h = 36;
  const frames = [];
  let prevRgb;
  for (let i = 0; i < files.length; i++) {
    const fullPath = join(framesDir, files[i]);
    const rgb = runBin(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        fullPath,
        "-vf",
        `scale=${w}:${h}`,
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "pipe:1",
      ],
      { binary: true },
    );
    const stats = analyzeRgbFrame(new Uint8Array(rgb), w, h, 3, prevRgb);
    prevRgb = new Uint8Array(rgb);
    const timeSeconds =
      durationSeconds > 0 && files.length > 1
        ? Math.round((i / (files.length - 1)) * durationSeconds * 100) / 100
        : i;
    frames.push({
      index: i,
      timeSeconds,
      path: fullPath,
      ...stats,
    });
  }
  return {
    frames,
    contactSheet: existsSync(contactSheet) ? contactSheet : undefined,
  };
}

function downloadSocialUrl(url, outDir) {
  mkdirSync(outDir, { recursive: true });
  const target = join(outDir, "source.mp4");
  try {
    runBin("yt-dlp", [
      "-f",
      "mp4/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
      "--merge-output-format",
      "mp4",
      "-o",
      target,
      url,
    ]);
    return target;
  } catch (err) {
    throw Error(
      "Could not download social media URL via yt-dlp. Install yt-dlp (`brew install yt-dlp`) or pass a local video file via --input. Details: " +
        (err instanceof Error ? err.message : String(err)),
    );
  }
}

export function ingestVideoToScene(options) {
  const registry = defaultUseCaseRegistry();
  const outRoot = resolve(
    options.outDir || join(ROOT, "build/reconstructions"),
  );
  let inputPath = options.input ? resolve(options.input) : undefined;
  let sourceKind = options.kind || "street-walkthrough";
  let zipMeta;

  if (options.url && !inputPath) {
    sourceKind = "social-media";
    const dlDir = join(outRoot, slugify(options.name || "social-clip"));
    inputPath = downloadSocialUrl(options.url, dlDir);
  }
  if (!inputPath || !existsSync(inputPath)) {
    throw Error("Provide an existing --input video or reference ZIP path.");
  }

  // Support BuildNG Reference ZIPs exported from Scene info -> Place references
  const tempWorkDir = join(
    outRoot,
    slugify(options.name || basename(inputPath, extname(inputPath))),
  );
  mkdirSync(tempWorkDir, { recursive: true });
  if (extname(inputPath).toLowerCase() === ".zip") {
    sourceKind = "reference-zip";
    const entries = unzipSync(new Uint8Array(readFileSync(inputPath)));
    if (entries["location.json"]) {
      zipMeta = JSON.parse(strFromU8(entries["location.json"]));
    }
    const videoEntry = Object.keys(entries).find((k) =>
      /\.(mp4|mov|webm|mkv|m4v)$/i.test(k),
    );
    if (!videoEntry) {
      throw Error("Reference ZIP does not contain a video file in media/.");
    }
    const extracted = join(tempWorkDir, basename(videoEntry));
    writeFileSync(extracted, entries[videoEntry]);
    inputPath = extracted;
  }

  const probe = probeVideo(inputPath);
  const framesDir = join(tempWorkDir, "frames");
  const { frames, contactSheet } = extractAndAnalyzeFrames(
    inputPath,
    framesDir,
    probe.durationSeconds,
    options.maxFrames || 12,
  );
  const environment = inferEnvironmentFromFrames(frames, probe.recordedAt);

  // Resolve real-world location (explicit coords -> reference zip -> EXIF GPS -> place search)
  let lat = options.lat !== undefined ? Number(options.lat) : undefined;
  let lng = options.lng !== undefined ? Number(options.lng) : undefined;
  let gpsSource = "user-pin";
  let placeName = options.name;
  let bearingDeg =
    options.bearingDeg !== undefined ? Number(options.bearingDeg) : undefined;

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    if (zipMeta?.site) {
      lat = zipMeta.site.lat;
      lng = zipMeta.site.lng;
      gpsSource = "reference-zip";
      placeName = placeName || zipMeta.viewer?.name;
      bearingDeg = bearingDeg ?? zipMeta.viewer?.bearing;
    } else if (probe.gps) {
      lat = probe.gps.lat;
      lng = probe.gps.lng;
      gpsSource = "exif";
    } else if (options.place) {
      const hit = registry.searchPlaces("akure-city-lab", options.place, "all", 1)[0];
      if (hit) {
        lat = hit.lat;
        lng = hit.lng;
        gpsSource = "place-lookup";
        placeName = placeName || hit.name;
      }
    }
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw Error(
      "No GPS metadata found in video. Pass --lat and --lng, --place \"Akure Shopping Mall\", or a BuildNG Reference ZIP.",
    );
  }

  const avgMotion =
    frames.length > 1
      ? frames.reduce((s, f) => s + f.motionScore, 0) / (frames.length - 1)
      : 0.25;
  const estLength = Math.max(
    80,
    Math.min(
      400,
      Math.round(
        options.lengthMetres ||
          Math.max(90, probe.durationSeconds * (3.5 + avgMotion * 8)),
      ),
    ),
  );

  const manifest = {
    version: "1.0",
    source: {
      filename: basename(inputPath),
      kind: sourceKind,
      ...(options.url ? { url: options.url } : {}),
      durationSeconds: probe.durationSeconds,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      ...(probe.recordedAt ? { recordedAt: probe.recordedAt } : {}),
      gpsSource,
    },
    location: {
      name: placeName || basename(inputPath, extname(inputPath)),
      zone: options.zone || "south-west",
      state: options.state || "Ondo",
      city: options.city || "Akure",
      lat,
      lng,
      altMeters: probe.gps?.altMeters ?? 0,
      bearingDeg: Number.isFinite(bearingDeg) ? ((bearingDeg % 360) + 360) % 360 : 0,
    },
    environment,
    scene: {
      layoutType: "area",
      corridorLengthMetres: estLength,
      corridorWidthMetres: Math.max(80, Math.round(estLength * 0.75)),
      roadWidthMetres: Number(options.roadWidthMetres || 9),
      hasSidewalk: true,
      hasDrainage: true,
      ...(options.observations || {}),
      ...(options.notes || zipMeta?.notes
        ? { notes: options.notes || zipMeta?.notes }
        : {}),
    },
    frames,
    photogrammetry: {
      ...(contactSheet ? { contactSheet } : {}),
      framesDir,
      colmapCommand: `colmap automatic_reconstructor --workspace_path "${tempWorkDir}/colmap" --image_path "${framesDir}"`,
      splatCommand: `ns-process-data images --data "${framesDir}" --output-dir "${tempWorkDir}/nerfstudio"`,
    },
  };

  const street = buildSceneFromVideoManifest(manifest);
  const sceneDir = options.writeToWorld
    ? join(ROOT, "world", street.place.id)
    : join(tempWorkDir, "scene");
  mkdirSync(join(sceneDir, "base"), { recursive: true });
  writeFileSync(
    join(sceneDir, "place.json"),
    JSON.stringify(street.place, null, 2) + "\n",
  );
  writeFileSync(
    join(sceneDir, "base", "layout.json"),
    JSON.stringify(street.layout, null, 2) + "\n",
  );
  const manifestPath = join(tempWorkDir, "reconstruction.json");
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

  return {
    manifestPath,
    sceneDir,
    placePath: join(sceneDir, "place.json"),
    layoutPath: join(sceneDir, "base", "layout.json"),
    contactSheet,
    framesDir,
    manifest,
    street,
  };
}

export function refineSceneFromObservations(manifestPath, updates = {}) {
  const fullPath = resolve(manifestPath);
  const manifest = JSON.parse(readFileSync(fullPath, "utf8"));
  if (updates.location) {
    manifest.location = { ...manifest.location, ...updates.location };
  }
  if (updates.environment) {
    manifest.environment = { ...manifest.environment, ...updates.environment };
  }
  if (updates.scene) {
    manifest.scene = { ...manifest.scene, ...updates.scene };
  }
  const street = buildSceneFromVideoManifest(manifest);
  const outDir = dirname(fullPath);
  const sceneDir = updates.writeToWorld
    ? join(ROOT, "world", street.place.id)
    : join(outDir, "scene");
  mkdirSync(join(sceneDir, "base"), { recursive: true });
  writeFileSync(
    join(sceneDir, "place.json"),
    JSON.stringify(street.place, null, 2) + "\n",
  );
  writeFileSync(
    join(sceneDir, "base", "layout.json"),
    JSON.stringify(street.layout, null, 2) + "\n",
  );
  writeFileSync(fullPath, JSON.stringify(manifest, null, 2) + "\n");
  return {
    manifestPath: fullPath,
    sceneDir,
    placePath: join(sceneDir, "place.json"),
    layoutPath: join(sceneDir, "base", "layout.json"),
    manifest,
    street,
  };
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--write-world") opts.writeToWorld = true;
    else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const val = argv[++i];
      if (key === "input") opts.input = val;
      else if (key === "url") opts.url = val;
      else if (key === "name") opts.name = val;
      else if (key === "place") opts.place = val;
      else if (key === "lat") opts.lat = Number(val);
      else if (key === "lng") opts.lng = Number(val);
      else if (key === "zone") opts.zone = val;
      else if (key === "state") opts.state = val;
      else if (key === "city") opts.city = val;
      else if (key === "bearing") opts.bearingDeg = Number(val);
      else if (key === "road-width") opts.roadWidthMetres = Number(val);
      else if (key === "length") opts.lengthMetres = Number(val);
      else if (key === "max-frames") opts.maxFrames = Number(val);
      else if (key === "out") opts.outDir = val;
      else if (key === "notes") opts.notes = val;
      else if (key === "observations")
        opts.observations = JSON.parse(readFileSync(resolve(val), "utf8"));
    }
  }
  return opts;
}

if (import.meta.main) {
  const opts = parseCliArgs(process.argv.slice(2));
  const result = ingestVideoToScene(opts);
  console.log(
    JSON.stringify(
      {
        placeId: result.street.place.id,
        sceneDir: result.sceneDir,
        manifestPath: result.manifestPath,
        contactSheet: result.contactSheet,
        framesExtracted: result.manifest.frames.length,
        environment: result.manifest.environment,
        objectsBuilt: result.street.layout.objects.length,
      },
      null,
      2,
    ),
  );
}
