import type { viewer } from "../../packages/world-sdk/render.ts";
import type { simulate } from "../../packages/city-engine/scenarios.ts";
import { cueAt } from "../../packages/city-engine/track.ts";
import {
  PLAYBACK_SPEEDS,
  clampSpeed,
  speedAt,
  type EngineConfig,
  type SpeedKey,
} from "../../packages/city-engine/script-config.ts";
import type { CaptionCue } from "../../packages/city-engine/use-cases.ts";
import type { labMap } from "./lab-map.ts";
import { recordTrip, videoFormat, type StatItem } from "./recording.ts";
import catalog from "../../world/south-west/ondo/akure/experiences.json" with { type: "json" };

export const clock = (t: number) =>
  [Math.floor(t / 60) % 24, t % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");

export const playbackMarkup = `
 <p id="labCue"></p>
 <div class="labPlayback">
   <button id="labPlay" class="green">Play</button>
   <input type="range" min="0" max="1000" value="0" aria-label="Trip progress" id="labProgress">
   <strong id="labNow"></strong>
 </div>
 <div class="labSpeedBar" role="group" aria-label="Playback speed">
   <button id="labSlower" type="button" title="Slow down ([)">−</button>
   <span id="labSpeedReadout">1×</span>
   <button id="labFaster" type="button" title="Speed up (])">+</button>
   <button id="labLoop" type="button" aria-pressed="false" title="Loop playback">Loop</button>
   <button id="labHudToggle" type="button" aria-pressed="true" title="Toggle Strava HUD">HUD</button>
 </div>
 <div class="row"><button id="labFit" class="green">Fit trip</button><button id="labView">2D map</button><button id="labExport">Export</button></div>
 <div class="row labFilm">
 <label id="labCameraLabel">Camera<select id="labCamera"><option value="-1">Overview</option></select></label>
 <label id="labAltitude">Height<select id="labHeight"><option value="45">45 m</option><option value="80" selected>80 m</option><option value="150">150 m</option></select></label>
 <label>Length<select id="labLength"><option value="15">15 s</option><option value="30" selected>30 s</option><option value="60">60 s</option><option value="120">120 s</option></select></label>
 </div>
 <label id="labOverlayRow">Flyover info<select id="labOverlayMode"><option value="overlay" selected>UI overlay only (clean video, no text)</option><option value="baked">Baked in video only (no UI overlay)</option></select></label>
`;

export function playback(
  world: ReturnType<typeof viewer>,
  overlay: ReturnType<typeof labMap>,
  panel: HTMLElement,
  fit: () => void,
) {
  const get = <T extends HTMLElement>(key: string) =>
    panel.querySelector<T>("#lab" + key)!;
  const play = get<HTMLButtonElement>("Play"),
    record = get<HTMLButtonElement>("Record"),
    progress = get<HTMLInputElement>("Progress"),
    camera = get<HTMLSelectElement>("Camera"),
    height = get<HTMLSelectElement>("Height"),
    length = get<HTMLSelectElement>("Length"),
    download = get<HTMLAnchorElement>("Download"),
    settings = get<HTMLFieldSetElement>("Settings"),
    speedReadout = get<HTMLElement>("SpeedReadout"),
    loopBtn = get<HTMLButtonElement>("Loop"),
    hudToggle = get<HTMLButtonElement>("HudToggle"),
    overlayModeSelect = get<HTMLSelectElement>("OverlayMode");

  // Live Strava-style floating gameplay HUD & playback dock over the 3D stage
  const hud = document.createElement("div");
  hud.id = "labHud";
  hud.hidden = true;
  hud.innerHTML = `
    <div class="hudWatermark" aria-hidden="true">BuildNG</div>
    <div class="hudCard" id="hudCard">
      <div class="hudEyebrow" id="hudEyebrow"></div>
      <div class="hudRoute" id="hudRoute"></div>
      <div class="hudStats" id="hudStats"></div>
      <div class="hudCaption" id="hudCaption"></div>
    </div>
    <div class="hudDock" role="group" aria-label="Gameplay controls">
      <button type="button" class="hudPlay" id="hudPlay">Play</button>
      <button type="button" id="hudBack" title="Step back">−5%</button>
      <button type="button" id="hudFwd" title="Step forward">+5%</button>
      <div class="hudSpeeds">
        <button type="button" id="hudSlower" title="Slow down ([)">−</button>
        <button type="button" class="hudSpeedPill" data-speed="0.5">0.5×</button>
        <button type="button" class="hudSpeedPill" data-speed="1" aria-pressed="true">1×</button>
        <button type="button" class="hudSpeedPill" data-speed="2">2×</button>
        <button type="button" class="hudSpeedPill" data-speed="4">4×</button>
        <button type="button" id="hudFaster" title="Speed up (])">+</button>
      </div>
      <span class="hudClock" id="hudClock">07:30</span>
    </div>
  `;
  document.body.append(hud);
  const hudEl = <T extends HTMLElement>(id: string) =>
    hud.querySelector<T>("#" + id)!;
  const hudPlay = hudEl<HTMLButtonElement>("hudPlay");
  const hudSpeedPills = [
    ...hud.querySelectorAll<HTMLButtonElement>(".hudSpeedPill"),
  ];

  const format = videoFormat();
  let frame = 0,
    duration = 0,
    currentFraction = 0,
    speed = 1,
    loop = false,
    showHud = true,
    overlayMode: "overlay" | "baked" = "overlay",
    presentationStyle: "strava" | "minimal" | "clean" = "strava",
    watermarkMode: "subtle" | "none" = "subtle",
    speedRamp: SpeedKey[] | undefined,
    customCaptions: CaptionCue[] | undefined,
    stop: (() => void) | undefined,
    ending = false;
  let result: ReturnType<typeof simulate> | undefined,
    times: number[] = [],
    values: Record<string, string> = {};

  function activeScript(): CaptionCue[] {
    if (customCaptions?.length) return customCaptions;
    if (!result) return [];
    return catalog[result.input.experience].script;
  }

  function activeTrip() {
    if (!result) return null;
    const idx = +camera.value >= 0 ? +camera.value : times.findIndex((t) => t > 0);
    return idx === 1 ? result.alternative : result.baseline;
  }

  function buildStats(): StatItem[] {
    const trip = activeTrip();
    const km = trip ? ((trip.roadMetres + trip.accessMetres) / 1000).toFixed(2) + " km" : values.direct || "—";
    const stats: StatItem[] = [
      { label: "TIME", value: get("Now").textContent || "—" },
      { label: "DISTANCE", value: km },
    ];
    if (values.summary) {
      stats.push({ label: "RESULT", value: values.summary });
    }
    return stats;
  }

  function updateHud() {
    hud.hidden = panel.hidden || !result || !times.some(Boolean);
    const bakedOnly = overlayMode === "baked";
    hudEl("hudCard").hidden =
      bakedOnly || !showHud || presentationStyle === "clean";
    hud.querySelector<HTMLElement>(".hudWatermark")!.hidden =
      bakedOnly || watermarkMode === "none";
    hudToggle.disabled = bakedOnly;
    if (hud.hidden || !result) return;
    const mode = result.input.experience;
    const labelIdx = +camera.value >= 0 ? +camera.value : 0;
    const label = result.labels[labelIdx] || "";
    hudEl("hudEyebrow").textContent =
      "Akure · " +
      catalog[mode].title +
      (values.service ? " · " + values.service : "") +
      (label ? " · " + label : "");
    hudEl("hudRoute").textContent = (values.from || "") + " → " + (values.to || "");
    const stats = buildStats();
    hudEl("hudStats").innerHTML = stats
      .map(
        (s, i) =>
          `<div class="hudStat${i === 2 ? " accent" : ""}"><span>${s.label}</span><strong>${s.value}</strong></div>`,
      )
      .join("");
    const caption = get("Cue").textContent || "";
    const capEl = hudEl("hudCaption");
    capEl.textContent = caption;
    capEl.hidden = !caption;
    hudEl("hudClock").textContent =
      (get("Now").textContent || "") + " · " + speed + "×";
  }

  function setSpeed(next: number) {
    speed = clampSpeed(next);
    speedReadout.textContent = speed + "×";
    for (const pill of hudSpeedPills) {
      pill.setAttribute(
        "aria-pressed",
        String(Number(pill.dataset.speed) === speed),
      );
    }
    updateHud();
  }

  function stepSpeed(delta: number) {
    const idx = PLAYBACK_SPEEDS.findIndex((s) => s >= speed);
    const cur = idx < 0 ? PLAYBACK_SPEEDS.length - 1 : idx;
    const target = Math.max(
      0,
      Math.min(PLAYBACK_SPEEDS.length - 1, cur + delta),
    );
    setSpeed(PLAYBACK_SPEEDS[target]);
  }

  function setPlayLabel(playing: boolean) {
    play.textContent = hudPlay.textContent = playing ? "Pause" : "Play";
  }

  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
    setPlayLabel(false);
  }

  function finish() {
    pause();
    if (stop && !ending) {
      ending = true;
      record.disabled = true;
      record.textContent = "Saving…";
      stop();
    }
  }

  function seek(fraction: number) {
    if (!result) return;
    currentFraction = Math.max(0, Math.min(1, fraction));
    progress.value = String(currentFraction * 1000);
    const minutes = duration * currentFraction;
    const time = result.input.departure + minutes;
    get("Now").textContent = clock(Math.round(time));
    overlay.seek(minutes, +camera.value, +height.value);
    world.daylight(time % 1440);
    get("Cue").textContent = cueAt(activeScript(), currentFraction, values);
    updateHud();
  }

  function changeTrack() {
    pause();
    duration = times[+camera.value] ?? Math.max(...times);
    get("Manual").hidden = get("Altitude").hidden = +camera.value < 0;
    get("Gesture").textContent = document
      .querySelector("#inputHint")!
      .textContent!.split(" · Double-click")[0];
    seek(+progress.value / 1000);
  }

  function animate() {
    if (!result || !times.some(Boolean)) return;
    const seconds = +length.value;
    if (currentFraction >= 1) currentFraction = 0;
    let lastNow: number | undefined;
    setPlayLabel(true);
    function tick(now: number) {
      if (lastNow === undefined) lastNow = now;
      const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const effectiveSpeed = speedAt(speed, currentFraction, speedRamp);
      if (effectiveSpeed !== speed && speedRamp?.length) {
        speedReadout.textContent = effectiveSpeed + "×";
      }
      const next = Math.min(1, currentFraction + (dt * effectiveSpeed) / seconds);
      seek(next);
      if (next < 1) {
        frame = requestAnimationFrame(tick);
      } else if (stop) {
        frame = requestAnimationFrame(finish);
      } else if (loop) {
        currentFraction = 0;
        lastNow = now;
        frame = requestAnimationFrame(tick);
      } else {
        pause();
      }
    }
    frame = requestAnimationFrame(tick);
  }

  progress.oninput = () => {
    pause();
    seek(+progress.value / 1000);
  };
  play.onclick = hudPlay.onclick = () => (frame ? pause() : animate());
  get("Slower").onclick = hudEl("hudSlower").onclick = () => stepSpeed(-1);
  get("Faster").onclick = hudEl("hudFaster").onclick = () => stepSpeed(1);
  hudSpeedPills.forEach(
    (pill) => (pill.onclick = () => setSpeed(Number(pill.dataset.speed))),
  );
  hudEl("hudBack").onclick = () => seek(currentFraction - 0.05);
  hudEl("hudFwd").onclick = () => seek(currentFraction + 0.05);
  loopBtn.onclick = () => {
    loop = !loop;
    loopBtn.setAttribute("aria-pressed", String(loop));
  };
  hudToggle.onclick = () => {
    showHud = !showHud;
    hudToggle.setAttribute("aria-pressed", String(showHud));
    updateHud();
  };
  overlayModeSelect.onchange = () => {
    overlayMode =
      overlayModeSelect.value === "baked" ? "baked" : "overlay";
    updateHud();
  };
  camera.onchange = () => (+camera.value < 0 ? fit() : changeTrack());
  get("Recenter").onclick = () => {
    overlay.recenter();
    seek(+progress.value / 1000);
  };
  height.onchange = () => seek(+progress.value / 1000);
  length.onchange = pause;

  // Keyboard gameplay controls when City Lab is open
  document.addEventListener("keydown", (e) => {
    if (panel.hidden) return;
    const target = e.target as HTMLElement | null;
    if (target?.matches?.("input, textarea, select")) return;
    if (e.code === "Space") {
      e.preventDefault();
      frame ? pause() : animate();
    } else if (e.key === "[" || e.key === "-") {
      stepSpeed(-1);
    } else if (e.key === "]" || e.key === "=" || e.key === "+") {
      stepSpeed(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seek(currentFraction - 0.03);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seek(currentFraction + 0.03);
    } else if (e.key.toLowerCase() === "r") {
      seek(0);
      if (!frame) animate();
    }
  });

  function startRecording() {
    if (stop) return finish();
    if (!result || !format) return;
    pause();
    if (+camera.value < 0) camera.value = String(times.findIndex((t) => t > 0));
    progress.value = "0";
    currentFraction = 0;
    changeTrack();
    const current = result,
      mode = current.input.experience;
    const route = values.from + "  →  " + values.to;
    const title =
      catalog[mode].title +
      " · " +
      (values.service ? values.service + " · " : "") +
      current.labels[+camera.value];
    const trip = activeTrip();
    const routePath = trip?.points ?? [];
    const reset = () => {
      stop = undefined;
      ending = false;
      settings.disabled = false;
      record.disabled = !duration;
      record.textContent = "Record flight";
    };
    try {
      stop = recordTrip(
        world,
        format,
        () => ({
          eyebrow: "AKURE · " + title,
          title,
          route,
          clock: get("Now").textContent!,
          caption: get("Cue").textContent!,
          summary: values.summary,
          progress: currentFraction,
          speed: speedAt(speed, currentFraction, speedRamp),
          stats: buildStats(),
          routePath,
          overlayMode,
          style: presentationStyle,
          watermark: watermarkMode,
        }),
        (blob) => {
          pause();
          reset();
          if (!blob) {
            download.hidden = !download.href;
            get("Status").textContent =
              "Recording failed. Try a different browser.";
            return;
          }
          if (download.href) URL.revokeObjectURL(download.href);
          download.href = URL.createObjectURL(blob);
          download.download =
            "akure-" +
            mode +
            "-flight." +
            (blob.type.startsWith("video/mp4") ? "mp4" : "webm");
          download.textContent = "Download " + download.download;
          download.hidden = false;
          get("Status").textContent = "Video ready";
          download.click();
        },
      );
      download.hidden = true;
      settings.disabled = true;
      record.textContent = "Stop & save";
      get("Status").textContent =
        overlayMode === "baked"
          ? "Recording video with baked Strava card · keep this tab active"
          : "Recording clean 3D video (no text burned in) · keep this tab active";
      animate();
    } catch {
      reset();
      get("Status").textContent =
        "Could not start video capture in this browser.";
    }
  }
  record.onclick = startRecording;

  function configure(
    r?: typeof result,
    visible: boolean[] = [],
    in3d = false,
    tokens: Record<string, string> = {},
  ) {
    pause();
    result = r;
    values = tokens;
    const selection = camera.value;
    camera.replaceChildren(new Option("Overview", "-1"));
    times = [r?.baseline, r?.alternative].map((t, i) =>
      visible[i] && t ? t.minutes : 0,
    );
    times.forEach((t, i) => {
      if (in3d && t)
        camera.add(new Option("Drone · " + r!.labels[i], String(i)));
    });
    camera.value = in3d && times[+selection] ? selection : "-1";
    progress.value = "0";
    currentFraction = 0;
    get("CameraLabel").hidden = !in3d;
    play.disabled = progress.disabled = !times.some(Boolean);
    get("Now").textContent = get("Cue").textContent = "";
    changeTrack();
    record.disabled = !format || !in3d || !duration;
    get("Status").textContent = !in3d
      ? "Flight recording requires a route in the 3D city."
      : !format
        ? "Video capture unavailable in this browser."
        : !duration
          ? "Choose a visible route to fly."
          : "";
    updateHud();
  }

  function applyConfig(cfg: EngineConfig) {
    customCaptions = cfg.captions?.length ? cfg.captions : undefined;
    speedRamp = cfg.playback.speedRamp;
    loop = cfg.playback.loop;
    loopBtn.setAttribute("aria-pressed", String(loop));
    overlayMode = cfg.presentation.overlayMode ?? "overlay";
    overlayModeSelect.value = overlayMode;
    presentationStyle = cfg.presentation.style;
    watermarkMode = cfg.presentation.watermark;
    showHud = overlayMode === "overlay" && cfg.presentation.style !== "clean";
    hudToggle.setAttribute("aria-pressed", String(showHud));
    setSpeed(cfg.playback.speed);

    // Ensure height option exists
    const hVal = String(Math.round(cfg.camera.heightMetres));
    if (![...height.options].some((o) => o.value === hVal)) {
      height.add(new Option(hVal + " m", hVal));
    }
    height.value = hVal;

    // Ensure length option exists
    const lVal = String(Math.round(cfg.playback.durationSeconds));
    if (![...length.options].some((o) => o.value === lVal)) {
      length.add(new Option(lVal + " s", lVal));
    }
    length.value = lVal;

    if (cfg.camera.mode === "drone" && times[cfg.camera.track]) {
      camera.value = String(cfg.camera.track);
    } else if (cfg.camera.mode === "drone" && times.some(Boolean)) {
      camera.value = String(times.findIndex((t) => t > 0));
    } else {
      camera.value = "-1";
    }
    changeTrack();
    if (cfg.playback.autoplay && !frame && times.some(Boolean)) {
      animate();
    }
  }

  return {
    configure,
    applyConfig,
    startRecording,
    clearCustomCaptions() {
      customCaptions = undefined;
      speedRamp = undefined;
    },
    hideHud() {
      hud.hidden = true;
    },
    finish,
    following: () => +camera.value,
    captions: () =>
      result &&
      activeScript().map((cue) => ({
        at: cue.at,
        text: cueAt([cue], 1, values),
      })),
    overview() {
      camera.value = "-1";
    },
    settings: () => ({
      camera: camera.selectedOptions[0]?.text,
      heightMetres: +height.value,
      seconds: +length.value,
      speed,
      loop,
      overlayMode,
      style: presentationStyle,
      watermark: watermarkMode,
    }),
  };
}
