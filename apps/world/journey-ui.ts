import * as T from "three";
import type { viewer } from "../../packages/world-sdk/render.ts";
import type { Point } from "../../packages/world-sdk/places.ts";
import {
  TRAVEL_PROFILES,
  createJourneyRecorder,
  emptyInput,
  sampleJourney,
  stepManualCamera,
  validateJourney,
  type JourneyRecording,
  type TravelMode,
} from "../../packages/world-sdk/journey.ts";
import { recordTrip, videoFormat } from "./recording.ts";

const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4] as const;

function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

export function journeyController(
  world: ReturnType<typeof viewer>,
  getOrigin: () => Point,
  getPlaceName: () => string,
  notify: (text: string) => void,
) {
  const trigger = document.getElementById("freeRoam") as HTMLButtonElement;
  const hud = document.createElement("aside");
  hud.id = "journeyHud";
  hud.hidden = true;
  hud.setAttribute("aria-label", "Manual game controls and journey recorder");
  hud.innerHTML = `
    <div class="jHead">
      <div><small>Free roam · Manual controls</small><h3 id="jTitle">Explore &amp; Record</h3></div>
      <button type="button" id="jClose" aria-label="Exit free roam">✕</button>
    </div>
    <div class="jModes" role="group" aria-label="Travel mode">
      <button type="button" data-travel="walk">Walk</button>
      <button type="button" data-travel="drive" aria-pressed="true">Drive</button>
      <button type="button" data-travel="drone">Drone</button>
    </div>
    <div class="jTelemetry" id="jTelemetry">
      <div><span>TIME</span><strong id="jTime">0:00</strong></div>
      <div><span>DISTANCE</span><strong id="jDist">0.00 km</strong></div>
      <div><span>SPEED</span><strong id="jSpeed">0 km/h</strong></div>
      <div><span>ALT</span><strong id="jAlt">3.5 m</strong></div>
    </div>
    <div class="jPad" aria-label="On-screen game controls">
      <button type="button" data-hold="turnLeft" title="Turn left (←)">↶</button>
      <button type="button" data-hold="forward" title="Forward (W)">▲</button>
      <button type="button" data-hold="turnRight" title="Turn right (→)">↷</button>
      <button type="button" data-hold="left" title="Strafe left (A)">◀</button>
      <button type="button" data-hold="backward" title="Backward (S)">▼</button>
      <button type="button" data-hold="right" title="Strafe right (D)">▶</button>
      <button type="button" data-hold="down" title="Descend (Q)">− Alt</button>
      <button type="button" data-hold="sprint" title="Boost (Shift)">Boost</button>
      <button type="button" data-hold="up" title="Ascend (E)">+ Alt</button>
    </div>
    <p class="jHint">W/A/S/D move · ←/→ turn · Q/E altitude · Shift boost · Drag to look</p>
    <label class="jOverlayLabel">Recording video
      <select id="jOverlayMode">
        <option value="overlay" selected>Clean video (no text burned in)</option>
        <option value="baked">Baked Strava card (for sharing)</option>
      </select>
    </label>
    <div class="jActions">
      <button type="button" id="jRecord" class="jRecBtn">● Record journey</button>
      <button type="button" id="jImportBtn">Import JSON</button>
      <input type="file" id="jImportFile" accept="application/json,.json" hidden>
    </div>
    <div id="jReplay" hidden>
      <div class="jReplayBar">
        <button type="button" id="jPlay" class="green">Play</button>
        <input type="range" id="jScrub" min="0" max="1000" value="0" aria-label="Journey replay position">
        <span id="jReplayClock">0:00</span>
      </div>
      <div class="jSpeeds" role="group" aria-label="Replay speed">
        <button type="button" id="jSlower">−</button>
        <span id="jReplaySpeed">1×</span>
        <button type="button" id="jFaster">+</button>
        <button type="button" id="jExportJson">Save JSON</button>
        <a id="jVideoLink" hidden>Video ↓</a>
      </div>
    </div>
    <p id="jStatus" role="status"></p>
  `;
  document.body.append(hud);

  const el = <T extends HTMLElement>(id: string) =>
    hud.querySelector<T>("#" + id)!;
  const recordBtn = el<HTMLButtonElement>("jRecord");
  const overlaySelect = el<HTMLSelectElement>("jOverlayMode");
  const replayBox = el("jReplay");
  const playBtn = el<HTMLButtonElement>("jPlay");
  const scrub = el<HTMLInputElement>("jScrub");
  const videoLink = el<HTMLAnchorElement>("jVideoLink");
  const status = el("jStatus");

  const input = emptyInput();
  let active = false;
  let mode: TravelMode = "drive";
  let raf = 0;
  let lastNow = 0;
  let recorder: ReturnType<typeof createJourneyRecorder> | undefined;
  let stopVideo: (() => void) | undefined;
  let recordStart = 0;
  let lastSpeedMps = 0;
  let savedJourney: JourneyRecording | undefined;
  let replayPlaying = false;
  let replayTime = 0;
  let replaySpeed = 1;

  function setMode(next: TravelMode) {
    mode = next;
    hud.querySelectorAll<HTMLButtonElement>("[data-travel]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.travel === mode));
    });
    const profile = TRAVEL_PROFILES[mode];
    const floor = world.groundHeight(
      world.camera.position.x,
      world.camera.position.z,
    );
    const targetY =
      profile.lockToGround
        ? floor + profile.eyeHeight
        : Math.max(world.camera.position.y, floor + profile.eyeHeight);
    const dy = targetY - world.camera.position.y;
    world.camera.position.y = targetY;
    world.controls.target.y += dy;
    world.controls.update();
    world.invalidate();
    updateReadouts(0, 0);
  }

  function updateReadouts(elapsedSec: number, speedMps: number) {
    el("jTime").textContent = fmtTime(elapsedSec);
    const dist = recorder
      ? recorder.distance()
      : savedJourney?.distanceMetres ?? 0;
    el("jDist").textContent = (dist / 1000).toFixed(2) + " km";
    el("jSpeed").textContent = Math.round(speedMps * 3.6) + " km/h";
    const floor = world.groundHeight(
      world.camera.position.x,
      world.camera.position.z,
    );
    const alt = Math.max(0, world.camera.position.y - floor);
    el("jAlt").textContent = alt.toFixed(1) + " m";
  }

  function applyJourneyAt(t: number) {
    if (!savedJourney) return;
    const dur = Math.max(0.01, savedJourney.durationSeconds);
    replayTime = Math.max(0, Math.min(dur, t));
    const pose = sampleJourney(savedJourney, replayTime);
    if (!pose) return;
    world.camera.position.copy(pose.position);
    world.controls.target.copy(pose.target);
    world.controls.update();
    world.invalidate();
    scrub.value = String(Math.round((replayTime / dur) * 1000));
    el("jReplayClock").textContent = fmtTime(replayTime) + " / " + fmtTime(dur);
    updateReadouts(replayTime, pose.speedMps);
  }

  function stopReplay() {
    replayPlaying = false;
    playBtn.textContent = "Play";
  }

  function stopRecording() {
    if (!recorder) return;
    const elapsed = (performance.now() - recordStart) / 1000;
    recorder.capture(
      elapsed,
      world.camera.position,
      world.controls.target,
      true,
    );
    savedJourney = recorder.finish();
    recorder = undefined;
    recordBtn.textContent = "● Record journey";
    recordBtn.classList.remove("recording");
    if (stopVideo) {
      const stopper = stopVideo;
      stopVideo = undefined;
      stopper();
    }
    replayBox.hidden = false;
    applyJourneyAt(0);
    status.textContent = `Recorded ${fmtTime(savedJourney.durationSeconds)} · ${(savedJourney.distanceMetres / 1000).toFixed(2)} km (${savedJourney.samples.length} poses).`;
  }

  function startRecording() {
    stopReplay();
    const title = getPlaceName() + " · " + TRAVEL_PROFILES[mode].label;
    recorder = createJourneyRecorder(title, mode, getOrigin(), 0.08);
    recordStart = performance.now();
    recorder.capture(0, world.camera.position, world.controls.target, true);
    recordBtn.textContent = "■ Stop recording";
    recordBtn.classList.add("recording");
    videoLink.hidden = true;
    const format = videoFormat();
    const overlayMode =
      overlaySelect.value === "baked" ? "baked" : "overlay";
    el("jTelemetry").hidden = overlayMode === "baked";
    if (format) {
      try {
        stopVideo = recordTrip(
          world,
          format,
          () => {
            const elapsed = (performance.now() - recordStart) / 1000;
            const dist = recorder ? recorder.distance() : 0;
            return {
              eyebrow: "BUILDNG · FREE ROAM",
              title,
              route: getPlaceName(),
              clock: fmtTime(elapsed),
              caption: "",
              summary: (dist / 1000).toFixed(2) + " km",
              progress: 1,
              stats: [
                { label: "TIME", value: fmtTime(elapsed) },
                { label: "DISTANCE", value: (dist / 1000).toFixed(2) + " km" },
                {
                  label: "SPEED",
                  value: Math.round(lastSpeedMps * 3.6) + " km/h",
                },
              ],
              routePath: recorder?.points() ?? [],
              overlayMode,
              style: "strava",
              watermark: "subtle",
            };
          },
          (blob) => {
            el("jTelemetry").hidden = false;
            if (!blob) return;
            if (videoLink.href) URL.revokeObjectURL(videoLink.href);
            videoLink.href = URL.createObjectURL(blob);
            videoLink.download =
              "buildng-journey." +
              (blob.type.startsWith("video/mp4") ? "mp4" : "webm");
            videoLink.hidden = false;
          },
        );
      } catch {
        el("jTelemetry").hidden = false;
      }
    }
    status.textContent =
      overlayMode === "baked"
        ? "Recording manual journey (baked Strava card)…"
        : "Recording manual journey (clean text-free video + JSON track)…";
  }

  function tick(now: number) {
    if (!active) return;
    if (!lastNow) lastNow = now;
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;

    if (replayPlaying && savedJourney) {
      const nextT = replayTime + dt * replaySpeed;
      if (nextT >= savedJourney.durationSeconds) {
        applyJourneyAt(savedJourney.durationSeconds);
        stopReplay();
      } else {
        applyJourneyAt(nextT);
      }
    } else {
      const res = stepManualCamera(
        world.camera.position,
        world.controls.target,
        input,
        mode,
        dt,
        world.groundHeight,
      );
      lastSpeedMps = res.speedMps;
      if (res.moved) {
        world.controls.update();
        world.invalidate();
      }
      if (recorder) {
        const elapsed = (now - recordStart) / 1000;
        const sample = recorder.capture(
          elapsed,
          world.camera.position,
          world.controls.target,
        );
        lastSpeedMps = Math.max(res.speedMps, sample.speedMps);
        updateReadouts(elapsed, lastSpeedMps);
        world.invalidate();
      } else if (res.moved) {
        updateReadouts(0, res.speedMps);
      }
    }
    raf = requestAnimationFrame(tick);
  }

  function setKey(code: string, pressed: boolean, e?: KeyboardEvent) {
    if (!active) return;
    const target = e?.target as HTMLElement | null;
    if (pressed && target?.matches?.("input, textarea, select")) return;
    const map: Record<string, keyof typeof input> = {
      KeyW: "forward",
      ArrowUp: "forward",
      KeyS: "backward",
      ArrowDown: "backward",
      KeyA: "left",
      KeyD: "right",
      ArrowLeft: "turnLeft",
      ArrowRight: "turnRight",
      KeyE: "up",
      KeyQ: "down",
      ShiftLeft: "sprint",
      ShiftRight: "sprint",
    };
    const prop = map[code];
    if (!prop) return;
    if (pressed) e?.preventDefault();
    input[prop] = pressed;
  }

  window.addEventListener("keydown", (e) => setKey(e.code, true, e));
  window.addEventListener("keyup", (e) => setKey(e.code, false, e));
  window.addEventListener("blur", () => Object.assign(input, emptyInput()));

  // On-screen hold buttons
  hud.querySelectorAll<HTMLButtonElement>("[data-hold]").forEach((btn) => {
    const key = btn.dataset.hold as keyof typeof input;
    const on = (e: Event) => {
      e.preventDefault();
      input[key] = true;
    };
    const off = () => {
      input[key] = false;
    };
    btn.addEventListener("pointerdown", on);
    btn.addEventListener("pointerup", off);
    btn.addEventListener("pointerleave", off);
    btn.addEventListener("pointercancel", off);
  });

  hud.querySelectorAll<HTMLButtonElement>("[data-travel]").forEach((btn) => {
    btn.onclick = () => setMode(btn.dataset.travel as TravelMode);
  });

  recordBtn.onclick = () => (recorder ? stopRecording() : startRecording());
  playBtn.onclick = () => {
    if (!savedJourney) return;
    if (replayPlaying) stopReplay();
    else {
      if (replayTime >= savedJourney.durationSeconds) replayTime = 0;
      replayPlaying = true;
      playBtn.textContent = "Pause";
    }
  };
  scrub.oninput = () => {
    if (!savedJourney) return;
    stopReplay();
    applyJourneyAt((Number(scrub.value) / 1000) * savedJourney.durationSeconds);
  };
  function stepReplaySpeed(delta: number) {
    const idx = SPEEDS.findIndex((s) => s >= replaySpeed);
    const cur = idx < 0 ? SPEEDS.length - 1 : idx;
    replaySpeed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, cur + delta))];
    el("jReplaySpeed").textContent = replaySpeed + "×";
  }
  el("jSlower").onclick = () => stepReplaySpeed(-1);
  el("jFaster").onclick = () => stepReplaySpeed(1);

  el("jExportJson").onclick = () => {
    if (!savedJourney) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(savedJourney, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "buildng-journey.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const importFile = el<HTMLInputElement>("jImportFile");
  el("jImportBtn").onclick = () => importFile.click();
  importFile.onchange = async () => {
    const file = importFile.files?.[0];
    if (!file) return;
    try {
      const parsed = validateJourney(JSON.parse(await file.text()));
      savedJourney = parsed;
      replayBox.hidden = false;
      applyJourneyAt(0);
      status.textContent = `Loaded journey "${parsed.title}" (${fmtTime(parsed.durationSeconds)}).`;
    } catch (err) {
      status.textContent =
        err instanceof Error ? err.message : "Invalid journey JSON.";
    } finally {
      importFile.value = "";
    }
  };

  function close() {
    if (!active) return;
    stopRecording();
    stopReplay();
    Object.assign(input, emptyInput());
    cancelAnimationFrame(raf);
    active = false;
    hud.hidden = true;
    trigger.setAttribute("aria-pressed", "false");
  }

  function open() {
    if (active) return close();
    active = true;
    hud.hidden = false;
    trigger.setAttribute("aria-pressed", "true");
    el("jTitle").textContent = getPlaceName();
    // Ensure a crisp forward look vector right in front of the camera for manual movement
    const dir = world.controls.target
      .clone()
      .sub(world.camera.position)
      .setY(0);
    if (dir.lengthSq() < 1) dir.set(0, 0, -1);
    dir.normalize();
    if (world.camera.position.distanceTo(world.controls.target) > 45) {
      world.controls.target
        .copy(world.camera.position)
        .addScaledVector(dir, 18);
      world.controls.update();
    }
    setMode(mode);
    lastNow = 0;
    raf = requestAnimationFrame(tick);
    notify("Free roam active · use W/A/S/D or on-screen controls and Record journey.");
  }

  trigger.onclick = open;
  el("jClose").onclick = close;
  return { open, close, active: () => active };
}
