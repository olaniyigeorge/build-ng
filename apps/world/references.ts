import { strToU8, zipSync } from "fflate";
import { project } from "../../packages/world-sdk/coordinates.ts";
import { readLocation } from "../../packages/world-sdk/location.ts";
import type { Point, Street } from "../../packages/world-sdk/places.ts";
import {
  analyzeRgbFrame,
  buildSceneFromVideoManifest,
  inferEnvironmentFromFrames,
  type FrameSample,
  type VideoSceneManifest,
} from "../../packages/world-sdk/video-scene.ts";

type Capture = {
  scene: string;
  name: string;
  osm?: string;
  anchor: Point;
  centre: Point;
  camera: Point;
  bearing: number;
};

export async function referenceZip(
  view: Capture,
  pin: string,
  notes: string,
  files: File[],
) {
  const { point, kind } = readLocation(pin);
  if (kind !== "pin")
    throw Error("Use a specific pin or coordinates instead of a map centre.");
  if (!files.length) throw Error("Choose photos or videos first.");
  const data: Record<string, Uint8Array> = {};
  const media = [];
  for (const [i, file] of files.entries()) {
    const path =
      "media/" + (i + 1) + "-" + file.name.replace(/[^a-zA-Z0-9_. -]/g, "_");
    media.push({ path, type: file.type });
    data[path] = new Uint8Array(await file.arrayBuffer());
  }
  data["location.json"] = strToU8(
    JSON.stringify(
      {
        verification: "unverified",
        site: point,
        worldMetres: project(point),
        viewer: view,
        notes,
        media,
      },
      null,
      2,
    ),
  );
  return zipSync(data, { level: 0 });
}

async function sampleBrowserVideo(
  file: File,
  maxFrames = 8,
): Promise<{
  frames: FrameSample[];
  durationSeconds: number;
  width: number;
  height: number;
}> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(Error("Could not decode video file."));
    });
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const count = Math.max(2, Math.min(maxFrames, Math.ceil(duration)));
    const w = 64,
      h = 36;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const frames: FrameSample[] = [];
    let prev: Uint8ClampedArray | undefined;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : (i / (count - 1)) * Math.max(0.1, duration - 0.05);
      await new Promise<void>((resolve) => {
        const done = () => {
          video.onseeked = null;
          resolve();
        };
        video.onseeked = done;
        video.currentTime = t;
      });
      ctx.drawImage(video, 0, 0, w, h);
      const rgba = ctx.getImageData(0, 0, w, h).data;
      const stats = analyzeRgbFrame(rgba, w, h, 4, prev);
      prev = new Uint8ClampedArray(rgba);
      frames.push({
        index: i,
        timeSeconds: Math.round(t * 100) / 100,
        ...stats,
      });
    }
    return {
      frames,
      durationSeconds: Math.round(duration * 100) / 100,
      width: video.videoWidth || 0,
      height: video.videoHeight || 0,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function references(
  panel: HTMLElement,
  capture: () => Capture,
  onBuildScene?: (street: Street, daylightMinutes: number) => void,
) {
  const files = panel.querySelector<HTMLInputElement>("input[type=file]")!;
  const pin = panel.querySelector<HTMLInputElement>("input[type=text]")!;
  const notes = panel.querySelector("textarea")!;
  const save =
    panel.querySelector<HTMLButtonElement>("#saveRefZip") ??
    panel.querySelector<HTMLButtonElement>(".green")!;
  const buildBtn = panel.querySelector<HTMLButtonElement>("#buildFromVideo");
  const status = panel.querySelector<HTMLElement>("[role=status]")!;
  let view: Capture | undefined;
  const sources = panel.querySelectorAll<HTMLButtonElement>("[data-site]");
  const coords = ({ lat, lng }: Point) =>
    lat.toFixed(7) + ", " + lng.toFixed(7);
  for (const source of sources)
    source.onclick = () => {
      if (view)
        pin.value = coords(
          source.dataset.site === "anchor" ? view.anchor : view.centre,
        );
    };
  files.onchange = () => {
    const batch = Array.from(files.files ?? []);
    view = batch.length ? capture() : undefined;
    save.disabled = !view;
    if (buildBtn) buildBtn.disabled = !view || !onBuildScene;
    sources.forEach((button) => (button.disabled = !view));
    pin.value = view ? coords(view.centre) : "";
    status.textContent = view
      ? "Pinned near " + view.name + "\n" + batch.map((f) => f.name).join("\n")
      : "";
  };
  if (buildBtn) {
    buildBtn.onclick = async () => {
      if (!view || !onBuildScene) return;
      const batch = Array.from(files.files ?? []);
      if (!batch.length) return;
      buildBtn.disabled = save.disabled = files.disabled = true;
      status.textContent = "Analyzing real-life media & synthesizing 3D scene…";
      try {
        const { point, kind } = readLocation(pin.value);
        if (kind !== "pin")
          throw Error(
            "Use a specific pin or coordinates instead of a map centre.",
          );
        const videoFile = batch.find((f) => f.type.startsWith("video/")) ?? batch[0];
        let frames: FrameSample[] = [];
        let durationSeconds = 12;
        let width = 0,
          height = 0;
        if (videoFile.type.startsWith("video/")) {
          const sampled = await sampleBrowserVideo(videoFile, 8);
          frames = sampled.frames;
          durationSeconds = sampled.durationSeconds;
          width = sampled.width;
          height = sampled.height;
        }
        const environment = inferEnvironmentFromFrames(frames);
        const cleanTitle =
          (notes.value.trim().split(/[.\n]/)[0] ||
            videoFile.name.replace(/\.[^.]+$/, "") ||
            view.name + " Video Scene")
            .replace(/[^a-zA-Z0-9 -]/g, " ")
            .trim()
            .slice(0, 60) || "Video Scene";
        const manifest: VideoSceneManifest = {
          version: "1.0",
          source: {
            filename: videoFile.name,
            kind: "browser-upload",
            durationSeconds,
            width,
            height,
            gpsSource: "user-pin",
          },
          location: {
            name: cleanTitle,
            zone: "south-west",
            state: "Ondo",
            city: "Akure",
            lat: point.lat,
            lng: point.lng,
            altMeters: 0,
            bearingDeg: Math.round(((view.bearing % 360) + 360) % 360),
          },
          environment,
          scene: {
            layoutType: "area",
            corridorLengthMetres: Math.max(
              90,
              Math.min(300, Math.round(durationSeconds * 6)),
            ),
            corridorWidthMetres: 110,
            roadWidthMetres: 9,
            hasSidewalk: true,
            hasDrainage: true,
            notes: notes.value.trim() || undefined,
          },
          frames,
        };
        const street = buildSceneFromVideoManifest(manifest);
        onBuildScene(street, environment.daylightMinutes);
        status.textContent =
          `Built 3D scene "${street.place.name}" (${environment.timeOfDay}, ${environment.surface}, ${street.layout.type === "area" ? street.layout.objects.length : 0} objects).`;
      } catch (error) {
        status.textContent = String(error);
      } finally {
        buildBtn.disabled = save.disabled = files.disabled = false;
      }
    };
  }
  save.onclick = async () => {
    if (!view) return;
    save.disabled = files.disabled = true;
    try {
      const bytes = await referenceZip(
        view,
        pin.value,
        notes.value,
        Array.from(files.files ?? []),
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: "application/zip" }),
      );
      link.download =
        "site-" +
        view.centre.lat.toFixed(5) +
        "-" +
        view.centre.lng.toFixed(5) +
        ".zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      status.textContent =
        "Attach the ZIP in chat or run `pnpm video:scene --input <zip>` for full keyframe reconstruction.";
    } catch (error) {
      status.textContent = String(error);
    } finally {
      save.disabled = files.disabled = false;
    }
  };
}
