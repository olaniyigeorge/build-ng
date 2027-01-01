import * as T from "three";
import {
  geographicPoint,
  project,
} from "../../packages/world-sdk/coordinates.ts";
import { buildGoogleEarthUrl } from "../../packages/world-sdk/location.ts";
import {
  resolveClickedProperty,
  type PropertyAsset,
  type PropertyRecord,
} from "../../packages/world-sdk/properties.ts";
import type { Point } from "../../packages/world-sdk/places.ts";
import type { viewer } from "../../packages/world-sdk/render.ts";
import propertyCatalog from "../../world/south-west/ondo/akure/properties.json" with { type: "json" };
import directory from "../../world/south-west/ondo/akure/places.json" with { type: "json" };

const LOCAL_ASSETS_KEY = "buildng:propertyAssets:v1";

type SavedAssetsMap = Record<string, PropertyAsset[]>;

function loadSavedAssets(): SavedAssetsMap {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_ASSETS_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function saveLocalAsset(propertyId: string, asset: PropertyAsset) {
  // Blob URLs are session-only; only persist durable HTTP/path URLs in localStorage.
  if (asset.url.startsWith("blob:")) return;
  const map = loadSavedAssets();
  map[propertyId] = [...(map[propertyId] ?? []), asset];
  try {
    localStorage.setItem(LOCAL_ASSETS_KEY, JSON.stringify(map));
  } catch {}
}

export function propertyInspector(
  world: ReturnType<typeof viewer>,
  getOrigin: () => Point,
  notify: (text: string) => void,
) {
  const catalog = propertyCatalog.properties as PropertyRecord[];
  const sessionAssets = new Map<string, PropertyAsset[]>();

  const card = document.createElement("aside");
  card.id = "propertyCard";
  card.hidden = true;
  card.setAttribute("aria-label", "Property assets and tours");
  card.innerHTML = `
    <div class="pHead">
      <div>
        <small id="pBadge">DEVELOPED</small>
        <h3 id="pName"></h3>
        <p id="pAddr"></p>
      </div>
      <button type="button" id="pClose" aria-label="Close property card">✕</button>
    </div>
    <p id="pSummary"></p>
    <div class="pSpecs" id="pSpecs"></div>
    <div class="pActions">
      <button type="button" id="pOrbit" class="pPrimary">3D Tour Around</button>
      <button type="button" id="pEntrance">Entrance</button>
      <a id="pEarthLink" class="pEarthBtn" target="_blank" rel="noopener" title="Open exact 3D view in Google Earth">Earth ↗</a>
    </div>
    <div class="pTabs" role="tablist">
      <button type="button" role="tab" data-ptab="around" aria-selected="true">Around</button>
      <button type="button" role="tab" data-ptab="within" aria-selected="false">Within</button>
      <button type="button" role="tab" data-ptab="assets" aria-selected="false">Assets</button>
    </div>
    <div id="pStageWrap">
      <div id="pVideoBox" hidden>
        <video id="pVideo" playsinline preload="metadata"></video>
        <div class="pVideoBar">
          <button type="button" id="pPlay">Play</button>
          <input type="range" id="pScrub" min="0" max="1000" value="0" aria-label="Tour playback">
          <button type="button" class="pSpd" data-pspd="0.5">0.5×</button>
          <button type="button" class="pSpd" data-pspd="1" aria-pressed="true">1×</button>
          <button type="button" class="pSpd" data-pspd="2">2×</button>
        </div>
        <div id="pClipList" class="pClipList"></div>
      </div>
      <div id="pEmptyTour" class="pEmpty" hidden>
        <p id="pEmptyText"></p>
      </div>
      <div id="pAssetList" class="pAssetList" hidden></div>
      <div class="pUploadRow">
        <button type="button" id="pAttachBtn">+ Attach tour video / photo</button>
        <input type="file" id="pAttachFile" accept="video/*,image/*" hidden>
      </div>
    </div>
  `;
  document.body.append(card);

  const el = <T extends HTMLElement>(id: string) =>
    card.querySelector<T>("#" + id)!;
  const video = el<HTMLVideoElement>("pVideo");
  const playBtn = el<HTMLButtonElement>("pPlay");
  const scrub = el<HTMLInputElement>("pScrub");
  const speedBtns = [...card.querySelectorAll<HTMLButtonElement>(".pSpd")];
  const tabs = [...card.querySelectorAll<HTMLButtonElement>("[data-ptab]")];
  const attachFile = el<HTMLInputElement>("pAttachFile");

  let activeProp: PropertyRecord | undefined;
  let activeWorldPos: { x: number; z: number } | undefined;
  let activeTab: "around" | "within" | "assets" = "around";
  let rate = 1;

  function mergedAssets(prop: PropertyRecord): PropertyAsset[] {
    const persisted = loadSavedAssets()[prop.id] ?? [];
    const ephemeral = sessionAssets.get(prop.id) ?? [];
    return [...prop.assets, ...persisted, ...ephemeral];
  }

  function setSpeed(next: number) {
    rate = next;
    video.playbackRate = rate;
    for (const btn of speedBtns) {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.pspd) === rate));
    }
  }
  speedBtns.forEach(
    (b) => (b.onclick = () => setSpeed(Number(b.dataset.pspd))),
  );

  video.addEventListener("play", () => {
    playBtn.textContent = "Pause";
    video.playbackRate = rate;
  });
  video.addEventListener("pause", () => {
    playBtn.textContent = "Play";
  });
  video.addEventListener("timeupdate", () => {
    const dur = video.duration || 1;
    scrub.value = String(Math.round((video.currentTime / dur) * 1000));
  });
  playBtn.onclick = () => {
    if (video.paused || video.ended) video.play().catch(() => {});
    else video.pause();
  };
  scrub.oninput = () => {
    if (video.duration)
      video.currentTime = (Number(scrub.value) / 1000) * video.duration;
  };

  function loadClip(asset: PropertyAsset) {
    video.pause();
    video.poster = asset.poster || "";
    video.src = asset.url;
    video.playbackRate = rate;
    scrub.value = "0";
    playBtn.textContent = "Play";
  }

  function renderTab() {
    if (!activeProp) return;
    tabs.forEach((t) =>
      t.setAttribute("aria-selected", String(t.dataset.ptab === activeTab)),
    );
    const all = mergedAssets(activeProp);
    const videoBox = el("pVideoBox");
    const emptyBox = el("pEmptyTour");
    const assetList = el("pAssetList");
    const clipList = el("pClipList");

    if (activeTab === "assets") {
      video.pause();
      videoBox.hidden = true;
      emptyBox.hidden = true;
      assetList.hidden = false;
      assetList.replaceChildren();
      if (!all.length) {
        const p = document.createElement("p");
        p.textContent = "No assets attached yet. Add a tour video or photo below.";
        assetList.append(p);
        return;
      }
      for (const a of all) {
        const row = document.createElement("div");
        row.className = "pAssetRow";
        const tag = document.createElement("span");
        tag.className = "pAssetKind";
        tag.textContent = a.kind.replace("video-", "");
        const info = document.createElement("div");
        info.className = "pAssetInfo";
        const title = document.createElement("strong");
        title.textContent = a.title;
        info.append(title);
        if (a.description) {
          const desc = document.createElement("small");
          desc.textContent = a.description;
          info.append(desc);
        }
        row.append(tag, info);
        if (a.kind === "video-around" || a.kind === "video-within") {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = "Play";
          btn.onclick = () => {
            activeTab = a.kind === "video-within" ? "within" : "around";
            renderTab();
            loadClip(a);
            video.play().catch(() => {});
          };
          row.append(btn);
        } else {
          const link = document.createElement("a");
          link.href = a.url;
          link.target = "_blank";
          link.rel = "noopener";
          link.textContent = "Open ↗";
          row.append(link);
        }
        assetList.append(row);
      }
      return;
    }

    assetList.hidden = true;
    const targetKind = activeTab === "within" ? "video-within" : "video-around";
    const clips = all.filter((a) => a.kind === targetKind);
    if (!clips.length) {
      video.pause();
      videoBox.hidden = true;
      emptyBox.hidden = false;
      el("pEmptyText").textContent =
        activeTab === "within"
          ? `No interior walkthrough video attached for ${activeProp.name} yet. Attach a real-life interior clip below to tour inside.`
          : `No pre-recorded surround video attached yet. Use "3D Tour Around" above for a live 360° orbit, or attach a street clip below.`;
      return;
    }
    emptyBox.hidden = true;
    videoBox.hidden = false;
    loadClip(clips[0]);
    clipList.replaceChildren();
    if (clips.length > 1) {
      clips.forEach((clip, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = clip.title;
        if (idx === 0) b.setAttribute("aria-pressed", "true");
        b.onclick = () => {
          clipList
            .querySelectorAll("button")
            .forEach((x) => x.setAttribute("aria-pressed", "false"));
          b.setAttribute("aria-pressed", "true");
          loadClip(clip);
        };
        clipList.append(b);
      });
    }
  }

  tabs.forEach(
    (t) =>
      (t.onclick = () => {
        activeTab = t.dataset.ptab as typeof activeTab;
        renderTab();
      }),
  );

  el("pAttachBtn").onclick = () => attachFile.click();
  attachFile.onchange = () => {
    const file = attachFile.files?.[0];
    if (!file || !activeProp) return;
    const url = URL.createObjectURL(file);
    const isVideo = file.type.startsWith("video/");
    const kind: PropertyAsset["kind"] = isVideo
      ? activeTab === "within"
        ? "video-within"
        : "video-around"
      : "photo";
    const asset: PropertyAsset = {
      id: "local-" + Date.now(),
      kind,
      title: file.name.replace(/\.[^.]+$/, ""),
      url,
      description: isVideo
        ? kind === "video-within"
          ? "Attached interior walkthrough"
          : "Attached exterior tour"
        : "Attached property photo",
    };
    const existing = sessionAssets.get(activeProp.id) ?? [];
    sessionAssets.set(activeProp.id, [...existing, asset]);
    saveLocalAsset(activeProp.id, asset);
    if (!isVideo) activeTab = "assets";
    renderTab();
    if (isVideo) {
      loadClip(asset);
      video.play().catch(() => {});
    }
    notify(`Attached "${asset.title}" to ${activeProp.name}.`);
    attachFile.value = "";
  };

  function openProperty(
    prop: PropertyRecord,
    worldPos: { x: number; z: number },
  ) {
    activeProp = prop;
    activeWorldPos = worldPos;
    const all = mergedAssets(prop);
    activeTab = all.some((a) => a.kind === "video-around")
      ? "around"
      : all.some((a) => a.kind === "video-within")
        ? "within"
        : "assets";
    el("pBadge").textContent =
      `${prop.status.toUpperCase()} · ${prop.category.toUpperCase()}`;
    el("pName").textContent = prop.name;
    el("pAddr").textContent =
      prop.location.address ||
      `${prop.location.lat.toFixed(5)}, ${prop.location.lng.toFixed(5)}`;
    el("pSummary").textContent = prop.summary || "";

    const specsEl = el("pSpecs");
    specsEl.replaceChildren();
    const specItems: [string, string][] = [];
    if (prop.specs?.heightMetres)
      specItems.push(["HEIGHT", `${prop.specs.heightMetres} m`]);
    if (prop.specs?.floors)
      specItems.push(["FLOORS", String(prop.specs.floors)]);
    if (prop.specs?.floorAreaSqm)
      specItems.push([
        "AREA",
        `${prop.specs.floorAreaSqm.toLocaleString("en")} m²`,
      ]);
    if (prop.specs?.hours) specItems.push(["HOURS", prop.specs.hours]);
    else if (prop.specs?.capacity)
      specItems.push(["CAPACITY", prop.specs.capacity]);
    specItems.push(["ASSETS", String(all.length)]);

    for (const [label, val] of specItems.slice(0, 4)) {
      const box = document.createElement("div");
      box.innerHTML = `<span>${label}</span><strong></strong>`;
      box.querySelector("strong")!.textContent = val;
      specsEl.append(box);
    }

    world.highlightBuilding(
      worldPos.x,
      worldPos.z,
      Math.min(48, Math.max(12, (prop.location.radiusMetres ?? 30) * 0.4)),
    );
    const earthLink = el<HTMLAnchorElement>("pEarthLink");
    earthLink.href = buildGoogleEarthUrl(prop.location, {
      altMeters: prop.specs?.heightMetres ?? 10,
      distanceMetres: Math.max(180, (prop.location.radiusMetres ?? 80) * 2.5),
      headingDeg: 45,
      tiltDeg: 48,
    });
    card.hidden = false;
    renderTab();
  }

  function close() {
    if (card.hidden) return;
    video.pause();
    world.stopTour();
    world.highlightBuilding();
    card.hidden = true;
    activeProp = undefined;
  }

  el("pClose").onclick = close;
  el("pOrbit").onclick = () => {
    if (!activeWorldPos || !activeProp) return;
    const r = Math.max(36, Math.min(115, (activeProp.location.radiusMetres ?? 55) * 1.1));
    world.orbitAround(activeWorldPos.x, activeWorldPos.z, r, 18);
    notify(`3D tour orbiting ${activeProp.name} · drag anytime to take control.`);
  };
  el("pEntrance").onclick = () => {
    if (!activeWorldPos || !activeProp) return;
    world.stopTour();
    const ok = world.inspect(activeWorldPos.x, activeWorldPos.z, 6);
    if (!ok) notify("Showing property from current vantage.");
  };

  // Wire 3D building click picking directly on the viewer
  world.onPickBuilding((hit) => {
    // Don't interrupt City Lab mode
    if (document.body.classList.contains("studying")) return;
    const base = getOrigin();
    const point = geographicPoint(base, hit.x, hit.z);
    const prop = resolveClickedProperty(
      point,
      catalog,
      directory.places,
      hit.heightMetres,
    );
    const projected = project(prop.location, base);
    openProperty(prop, prop.synthetic ? { x: hit.x, z: hit.z } : projected);
  });

  // Floating Google Earth-style clickable 3D beacons over developed properties
  const beaconsLayer = document.createElement("div");
  beaconsLayer.id = "propertyBeacons";
  beaconsLayer.setAttribute("aria-label", "Developed property pins");
  document.body.append(beaconsLayer);

  const beaconEntries = catalog.map((prop) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "propBeacon";
    btn.hidden = true;
    btn.innerHTML = `<span class="propDot"></span><span></span>`;
    btn.querySelector("span:last-child")!.textContent = prop.name;
    btn.onclick = (e) => {
      e.stopPropagation();
      const base = getOrigin();
      const projected = project(prop.location, base);
      world.flyToEarthView(projected.x, projected.z, {
        distanceMetres: Math.max(140, (prop.location.radiusMetres ?? 70) * 1.9),
        headingDeg: 35,
        tiltDeg: 52,
      });
      openProperty(prop, projected);
    };
    beaconsLayer.append(btn);
    return { prop, btn };
  });

  const tmpVec = new T.Vector3();
  function updateBeacons() {
    const hideAll =
      !world.region || document.body.classList.contains("studying");
    if (hideAll) {
      for (const { btn } of beaconEntries) btn.hidden = true;
      return;
    }
    world.camera.updateMatrixWorld();
    const base = getOrigin();
    const w = window.innerWidth,
      h = window.innerHeight;
    for (const { prop, btn } of beaconEntries) {
      const p = project(prop.location, base);
      if (!world.region.contains(p.x, p.z)) {
        btn.hidden = true;
        continue;
      }
      const groundY = world.groundHeight(p.x, p.z);
      const roofH = prop.specs?.heightMetres ?? 10;
      tmpVec.set(p.x, groundY + roofH + 10, p.z);
      const dist = world.camera.position.distanceTo(tmpVec);
      if (dist > 6500) {
        btn.hidden = true;
        continue;
      }
      tmpVec.project(world.camera);
      if (
        tmpVec.z < -1 ||
        tmpVec.z > 1 ||
        tmpVec.x < -0.95 ||
        tmpVec.x > 0.95 ||
        tmpVec.y < -0.88 ||
        tmpVec.y > 0.88
      ) {
        btn.hidden = true;
        continue;
      }
      const sx = (tmpVec.x * 0.5 + 0.5) * w;
      const sy = (-tmpVec.y * 0.5 + 0.5) * h;
      btn.hidden = false;
      btn.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
      btn.classList.toggle("active", activeProp?.id === prop.id);
    }
  }
  world.controls.addEventListener("change", updateBeacons);
  window.addEventListener("resize", updateBeacons);
  requestAnimationFrame(updateBeacons);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !card.hidden) {
      close();
    }
  });

  return {
    openByPoint(point: Point) {
      const base = getOrigin();
      const prop = resolveClickedProperty(point, catalog, directory.places);
      openProperty(prop, project(prop.location, base));
    },
    close,
  };
}
