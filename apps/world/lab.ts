import { gunzipSync, strFromU8 } from "fflate";
import roadsUrl from "../../world/south-west/ondo/akure/roads.json.gz?url";
import directory from "../../world/south-west/ondo/akure/places.json" with { type: "json" };
import {
  roadNetwork,
  type Network,
} from "../../packages/city-engine/network.ts";
import {
  simulate,
  type Scenario,
} from "../../packages/city-engine/scenarios.ts";
import { readLocation } from "../../packages/world-sdk/location.ts";
import type { viewer } from "../../packages/world-sdk/render.ts";
import type { Point, Street } from "../../packages/world-sdk/places.ts";
import type { connectCity } from "./city.ts";
import { labMap } from "./lab-map.ts";
import "./lab.css";

import catalog from "../../world/south-west/ondo/akure/experiences.json" with { type: "json" };
import { cueAt } from "../../packages/city-engine/track.ts";
import { akureUseCase } from "../../packages/city-engine/akure-use-case.ts";
import {
  compileNaturalScript,
  validateEngineConfig,
  type EngineConfig,
} from "../../packages/city-engine/script-config.ts";
import { playback, playbackMarkup, clock } from "./lab-playback.ts";

const km = (m: number) => (m / 1000).toFixed(2) + " km";

export function cityLab(
  world: ReturnType<typeof viewer>,
  city: Awaited<ReturnType<typeof connectCity>>,
  streets: Map<string, Street>,
  enterCity: () => void,
) {
  const button = document.getElementById("openLab")!;
  const panel = document.createElement("aside");
  panel.id = "cityLab";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Akure city lab");
  panel.innerHTML = `
 <div class="labHead"><div><small>Akure · Scenario</small><h2>City lab</h2></div>
 <button id="labClose" aria-label="Close city lab">✕</button></div>
 <fieldset id="labSettings">
 <div class="labTabs"><button data-case="distance">Distance</button><button data-case="transport">Transport</button><button data-case="school">Schools</button><button data-case="health">Health</button></div>
 <select id="labVariant" aria-label="Transport scenario" hidden></select>
 <p id="labDescription"></p>
 <label id="labStop" hidden>A · Motor park or stop<select id="labStation"></select></label>
 <div class="labEndpoints">
 <label>A<input id="labFrom" list="labSites" type="search" aria-label="From" autocomplete="off" value="Ijapo Estate"></label>
 <label>B<input id="labTo" list="labSites" type="search" aria-label="To" autocomplete="off" value="Akure Shopping Mall"></label>
 </div>
 <label id="labFacility" hidden>B · Hospital or clinic<select id="labHospital"></select></label>
 <div id="labPick" class="row" hidden><button id="labPickA">Pick A on map</button><button id="labPickB">Pick B on map</button></div>
 <datalist id="labSites"></datalist><datalist id="labSchools"></datalist>
 <div class="labTime"><label for="labHour">Departure · Akure</label><strong id="labClock"></strong></div>
 <input type="range" id="labHour" min="0" max="1435" step="5" value="450">
 <label id="labPolicy" hidden>Local road limit · km/h<select id="labLimit"><option>10</option><option selected>15</option><option>20</option><option>25</option><option>30</option></select></label>
 <div class="row" id="labService" hidden>
 <label>Vehicle<select id="labVehicle"></select></label>
 <label>Bay interval · min<input id="labInterval" type="number" min="1" max="180" required></label>
 </div>
 <div id="labStaff" hidden>
 <div class="row"><label>Plan · doctors<input id="labDoctors" type="number" min="0" max="10000" required></label>
 <label>Plan · nurses<input id="labNurses" type="number" min="0" max="10000" required></label></div>
 <details><summary>Staff &amp; alumni profiles</summary><p>Fictional examples. No confirmed staff or facility affiliations.</p><div id="labProfiles"></div></details></div>
 <div id="labGroup" class="row" hidden>
 <label>Children<input id="labChildren" type="number" min="1" max="10000" value="30"></label>
 <label>Shuttle seats<input id="labSeats" type="number" min="0" max="10000" value="18"></label></div>
 <div id="labResults" aria-live="polite"></div>
 ${playbackMarkup}
 </fieldset>
 <div id="labManual" hidden>
 <button id="labRecenter">Recenter drone</button>
 <p id="labGesture"></p>
 </div>
 <button id="labRecord">Record flight</button>
 <p id="labStatus" role="status"></p><a id="labDownload" hidden></a>
 <details id="labScriptBox"><summary>Natural script &amp; JSON (MCP)</summary>
   <p>Write a script in plain English or paste an Engine Config JSON to drive the 3D engine in gameplay or recording mode.</p>
   <textarea id="labNlInput" rows="3" placeholder="Drone at 80m from Benin Garage to Akure Shopping Mall at 7:30am, minibus every 10 min, 30s recording, 1.5x speed"></textarea>
   <div class="row">
     <button id="labApplyGameplay" type="button" class="green">Run gameplay</button>
     <button id="labApplyRecord" type="button">Prep recording</button>
   </div>
   <details class="labJsonDetails"><summary>Engine Config JSON</summary>
     <textarea id="labJsonConfig" rows="6" spellcheck="false" aria-label="Engine config JSON"></textarea>
     <div class="row">
       <button id="labApplyJson" type="button">Apply JSON</button>
       <button id="labCopyJson" type="button">Copy JSON</button>
     </div>
   </details>
   <p id="labScriptNotice" role="status"></p>
 </details>
 <details><summary>Scenario script</summary><div id="labScript"></div></details>
 <details><summary>Model assumptions</summary><p id="labBasis"></p>
 <p>Dashed links approximate walks to nearby road nodes within 300 m. Access rules and crossings may be incomplete. Excludes turn restrictions, queues, live traffic and actual school attendance.</p>
 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></details>`;
  const container = document.createElement("div");
  container.id = "labMap";
  container.hidden = true;
  document.body.append(container, panel);
  const overlay = labMap(world, container);
  const input = (id: string) =>
    panel.querySelector<HTMLInputElement>("#lab" + id)!;
  const from = input("From"),
    to = input("To"),
    time = input("Hour"),
    results = input("Results");
  const info = document.querySelector<HTMLDetailsElement>("#scenePanel")!;
  const sites = new Map<string, Point>();
  const schools = new Map<string, Point>();
  const stations = new Map<string, Point>(),
    hospitals = new Map<string, Point>();
  for (const { point, name } of city?.points.values() ?? []) {
    if (name !== "Full extent") sites.set(name, point);
  }
  for (const { place } of streets.values())
    if (!place.id.endsWith("/market-street-demo"))
      sites.set(place.name, place.anchor);
  for (const { name, kind, lat, lng } of directory.places) {
    const point = { lat, lng };
    if (kind === "bus station" || /garage|motor park/i.test(name))
      stations.set(name, point);
    if (
      ["hospital", "clinic"].includes(kind) &&
      /hospital|clinic|^BHC/i.test(name)
    )
      hospitals.set(name, point);
    if (!sites.has(name)) sites.set(name, point);
    if (
      kind === "school" &&
      /school|academy/i.test(name) &&
      !/postgraduate|medical sciences|life sciences/i.test(name)
    )
      schools.set(name, point);
  }
  for (const [id, items] of [
    ["Station", stations],
    ["Hospital", hospitals],
    ["Sites", sites],
    ["Schools", schools],
  ] as const) {
    for (const name of [...items.keys()].sort())
      input(id).append(new Option(name, name));
  }
  const resolve = (field: HTMLInputElement, list: Map<string, Point>) => {
    const text = field.value.trim().toLowerCase();
    const match = [...list].find(([name]) => name.toLowerCase() === text);
    if (match) return match[1];
    if (list === sites)
      try {
        return readLocation(text).point;
      } catch {}
  };
  for (const key of ["transport", "parks"] as const)
    input("Variant").append(new Option(catalog[key].title, key));
  catalog.parks.services.forEach((v, i) =>
    input("Vehicle").append(new Option(v.name, String(i))),
  );
  const service = () => catalog.parks.services[+input("Vehicle").value];
  input("Station").value = catalog.parks.origin;
  input("Hospital").value = catalog.health.destination;
  input("Doctors").value = String(catalog.health.staffing.plannedDoctors);
  input("Nurses").value = String(catalog.health.staffing.plannedNurses);
  input("Interval").value = String(service().managedInterval);
  function paragraph(id: string, text: string) {
    const p = document.createElement("p");
    p.textContent = text;
    input(id).append(p);
  }
  for (const person of catalog.health.profiles) {
    const name = document.createElement("strong");
    name.textContent = person.name + " · " + person.role;
    input("Profiles").append(name);
    paragraph(
      "Profiles",
      person.specialty +
        " · " +
        person.programme +
        ", class of " +
        person.cohort +
        ". " +
        person.contribution,
    );
  }
  const requested = new URLSearchParams(location.search).get("scenario");
  let mode: Scenario["experience"] =
    requested && Object.hasOwn(catalog, requested)
      ? (requested as Scenario["experience"])
      : "distance";
  if (mode === "parks") input("Variant").value = "parks";
  let network: Network | undefined;
  let flat = false,
    wasOpen = false;
  let last: ReturnType<typeof simulate> | undefined;
  let oldTarget = world.controls.target.clone(),
    oldEye = world.camera.position.clone();
  let previousTo = to.value,
    schoolTo = catalog.school.destination;
  if (mode === "school") {
    to.value = schoolTo;
    to.setAttribute("list", "labSchools");
  }
  let picking: HTMLInputElement | undefined;
  function pick(field?: HTMLInputElement) {
    picking = field;
    input("PickA").setAttribute("aria-pressed", String(field === from));
    input("PickB").setAttribute("aria-pressed", String(field === to));
    container.style.cursor = field ? "crosshair" : "";
  }
  input("PickA").onclick = () => pick(picking === from ? undefined : from);
  input("PickB").onclick = () => pick(picking === to ? undefined : to);
  overlay.onPick((point) => {
    if (!picking) return;
    picking.value = point.lat.toFixed(6) + ", " + point.lng.toFixed(6);
    run(false);
  });
  const tabs = panel.querySelectorAll<HTMLButtonElement>("[data-case]");
  const visible = [true, true];
  const player = playback(world, overlay, panel, () => run(true, false));
  let lastSyncedRevision = 0;
  let syncTimer = 0;
  let activeConfig: EngineConfig | undefined;

  function buildCurrentConfig(
    overrideMode: EngineConfig["mode"] = "gameplay",
  ): EngineConfig | undefined {
    if (!last) return;
    const settings = player.settings();
    const originName =
      mode === "parks" ? input("Station").value : from.value;
    const destName =
      mode === "health" ? input("Hospital").value : to.value;
    return {
      version: "1.0",
      engine: "buildng-os-engine",
      useCase: akureUseCase.id,
      mode: overrideMode,
      title: `${catalog[mode].title} · ${originName} → ${destName}`,
      scenario: {
        experience: mode,
        origin: { name: originName, lat: last.input.from.lat, lng: last.input.from.lng },
        destination: { name: destName, lat: last.input.to.lat, lng: last.input.to.lng },
        departure: last.input.departure,
        localLimit: last.input.localLimit,
        children: last.input.children,
        seats: last.input.seats,
        ...(last.input.service ? { service: last.input.service } : {}),
        ...(last.input.staffing ? { staffing: last.input.staffing } : {}),
      },
      camera: {
        mode: player.following() >= 0 ? "drone" : "overview",
        track: (player.following() === 1 ? 1 : 0) as 0 | 1,
        heightMetres: settings.heightMetres,
        view: flat ? "2d" : "3d",
      },
      playback: {
        durationSeconds: settings.seconds,
        speed: settings.speed,
        loop: settings.loop,
        autoplay: overrideMode !== "gameplay",
        visible: [Boolean(visible[0]), Boolean(visible[1])],
      },
      presentation: {
        overlayMode: settings.overlayMode,
        style: settings.style,
        watermark: settings.watermark,
        showRouteTrace: settings.style !== "clean",
        showMetrics: settings.style !== "clean",
        showCaptions: settings.style !== "clean",
      },
      captions: catalog[mode].script,
    };
  }

  function applyEngineConfig(cfg: EngineConfig, sourceLabel = "config") {
    const valid = validateEngineConfig(cfg);
    activeConfig = valid;
    const s = valid.scenario;
    mode = s.experience;
    if (mode === "parks" || mode === "transport") {
      input("Variant").value = mode;
    }
    if (mode === "parks") {
      const stationMatch = [...stations.keys()].find(
        (k) => k.toLowerCase() === s.origin.name.toLowerCase(),
      );
      if (stationMatch) input("Station").value = stationMatch;
      else {
        stations.set(s.origin.name, { lat: s.origin.lat, lng: s.origin.lng });
        input("Station").append(new Option(s.origin.name, s.origin.name));
        input("Station").value = s.origin.name;
      }
      if (s.service) {
        const idx = catalog.parks.services.findIndex(
          (v) => v.name.toLowerCase() === s.service!.name.toLowerCase(),
        );
        if (idx >= 0) input("Vehicle").value = String(idx);
        input("Interval").value = String(s.service.managedInterval);
      }
    } else {
      from.value = sites.has(s.origin.name)
        ? s.origin.name
        : `${s.origin.lat.toFixed(6)}, ${s.origin.lng.toFixed(6)}`;
    }
    if (mode === "health") {
      const hospMatch = [...hospitals.keys()].find(
        (k) => k.toLowerCase() === s.destination.name.toLowerCase(),
      );
      if (hospMatch) input("Hospital").value = hospMatch;
      else {
        hospitals.set(s.destination.name, {
          lat: s.destination.lat,
          lng: s.destination.lng,
        });
        input("Hospital").append(
          new Option(s.destination.name, s.destination.name),
        );
        input("Hospital").value = s.destination.name;
      }
      if (s.staffing) {
        input("Doctors").value = String(s.staffing.plannedDoctors);
        input("Nurses").value = String(s.staffing.plannedNurses);
      }
    } else if (mode === "school") {
      to.setAttribute("list", "labSchools");
      const schoolMatch = [...schools.keys()].find(
        (k) => k.toLowerCase() === s.destination.name.toLowerCase(),
      );
      if (!schoolMatch) {
        schools.set(s.destination.name, {
          lat: s.destination.lat,
          lng: s.destination.lng,
        });
        input("Schools").append(
          new Option(s.destination.name, s.destination.name),
        );
      }
      to.value = schoolMatch ?? s.destination.name;
      input("Children").value = String(s.children);
      input("Seats").value = String(s.seats);
    } else {
      to.setAttribute("list", "labSites");
      to.value = sites.has(s.destination.name)
        ? s.destination.name
        : `${s.destination.lat.toFixed(6)}, ${s.destination.lng.toFixed(6)}`;
    }
    time.value = String(s.departure);
    const limitVal = String(s.localLimit);
    const limitSelect = panel.querySelector<HTMLSelectElement>("#labLimit")!;
    if (![...limitSelect.options].some((o) => o.value === limitVal)) {
      limitSelect.add(new Option(limitVal, limitVal));
    }
    limitSelect.value = limitVal;
    flat = valid.camera.view === "2d";
    visible[0] = valid.playback.visible[0];
    visible[1] = valid.playback.visible[1];
    run(true, false);
    player.applyConfig(valid);
    const jsonBox = panel.querySelector<HTMLTextAreaElement>("#labJsonConfig")!;
    jsonBox.value = JSON.stringify(valid, null, 2);
    if (valid.naturalScript) {
      panel.querySelector<HTMLTextAreaElement>("#labNlInput")!.value =
        valid.naturalScript;
    }
    input("ScriptNotice").textContent =
      `Applied ${valid.mode} config (${sourceLabel}) · ${valid.playback.speed}× · ${valid.camera.mode}`;
  }

  async function pollLiveEngineConfig() {
    if (panel.hidden || document.hidden) return;
    try {
      const response = await fetch("/api/engine/config", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (data?.config && data.revision && data.revision > lastSyncedRevision) {
        lastSyncedRevision = data.revision;
        applyEngineConfig(data.config, "MCP live sync");
      }
    } catch {}
  }

  async function pushConfigToServer(cfg: EngineConfig) {
    try {
      const response = await fetch("/api/engine/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: cfg }),
      });
      if (response.ok) {
        const data = await response.json();
        if (data?.revision) lastSyncedRevision = data.revision;
      }
    } catch {}
  }

  function compileFromUi(targetMode: EngineConfig["mode"]) {
    const nl = panel
      .querySelector<HTMLTextAreaElement>("#labNlInput")!
      .value.trim();
    if (!nl) {
      input("ScriptNotice").textContent =
        "Enter a natural language script first.";
      return;
    }
    try {
      const cfg = compileNaturalScript(nl, akureUseCase, { mode: targetMode });
      applyEngineConfig(cfg, "natural script");
      pushConfigToServer(cfg);
    } catch (err) {
      input("ScriptNotice").textContent =
        err instanceof Error ? err.message : "Could not compile script.";
    }
  }

  panel.querySelector<HTMLButtonElement>("#labApplyGameplay")!.onclick = () =>
    compileFromUi("gameplay");
  panel.querySelector<HTMLButtonElement>("#labApplyRecord")!.onclick = () =>
    compileFromUi("recording");
  panel.querySelector<HTMLButtonElement>("#labApplyJson")!.onclick = () => {
    const raw = panel
      .querySelector<HTMLTextAreaElement>("#labJsonConfig")!
      .value.trim();
    if (!raw) return;
    try {
      const cfg = validateEngineConfig(JSON.parse(raw));
      applyEngineConfig(cfg, "JSON");
      pushConfigToServer(cfg);
    } catch (err) {
      input("ScriptNotice").textContent =
        err instanceof Error ? err.message : "Invalid JSON config.";
    }
  };
  panel.querySelector<HTMLButtonElement>("#labCopyJson")!.onclick = async () => {
    const cfg = activeConfig ?? buildCurrentConfig();
    if (!cfg) return;
    const text = JSON.stringify(cfg, null, 2);
    panel.querySelector<HTMLTextAreaElement>("#labJsonConfig")!.value = text;
    try {
      await navigator.clipboard.writeText(text);
      input("ScriptNotice").textContent = "Engine Config JSON copied.";
    } catch {
      input("ScriptNotice").textContent = "Engine Config JSON updated below.";
    }
  };
  function run(fit = true, reset = true) {
    pick();
    if (reset) visible.fill(true);
    if (!network || panel.hidden) return;
    const park = mode === "parks",
      health = mode === "health",
      school = mode === "school";
    for (const tab of tabs)
      tab.setAttribute(
        "aria-pressed",
        String(tab.dataset.case === (park ? "transport" : mode)),
      );
    const definition = catalog[mode];
    input("Description").textContent =
      definition.description + (park ? " " + service().description : "");
    input("Variant").hidden = !park && mode !== "transport";
    input("Stop").hidden = input("Service").hidden = !park;
    input("Staff").hidden = input("Facility").hidden = !health;
    from.parentElement!.hidden = park;
    to.parentElement!.hidden = health;
    input("Group").hidden = !school;
    input("Policy").hidden = mode !== "transport";
    const origin = park ? input("Station") : from,
      destination = health ? input("Hospital") : to;
    const departure = time.valueAsNumber;
    input("Clock").textContent = clock(departure);
    world.daylight(departure);
    const a = resolve(origin, park ? stations : sites),
      b = resolve(destination, health ? hospitals : school ? schools : sites);
    const fields = school
      ? ["Children", "Seats"]
      : park
        ? ["Interval"]
        : health
          ? ["Doctors", "Nurses"]
          : [];
    const invalid = fields.some(
      (k) => !input(k).value || !input(k).checkValidity(),
    );
    input("Script").replaceChildren();
    if (!a || !b || invalid || (a.lat === b.lat && a.lng === b.lng)) {
      input("Pick").hidden = true;
      last = undefined;
      player.configure();
      overlay.clear();
      results.textContent = invalid
        ? "Enter whole numbers within the allowed range."
        : !a || !b
          ? "Choose a listed place or enter latitude, longitude. For schools, choose a listed school."
          : "Choose two different locations.";
      input("Basis").textContent = "";
      for (const key of ["Fit", "View", "Export"]) input(key).disabled = true;
      return;
    }
    if (!last) fit = true;
    const s: Scenario = {
      experience: mode,
      service: park
        ? { ...service(), managedInterval: +input("Interval").value }
        : undefined,
      staffing: health
        ? {
            ...catalog.health.staffing,
            plannedDoctors: +input("Doctors").value,
            plannedNurses: +input("Nurses").value,
          }
        : undefined,
      from: a,
      to: b,
      departure,
      localLimit: +input("Limit").value,
      children: mode === "school" ? +input("Children").value : 30,
      seats: mode === "school" ? +input("Seats").value : 18,
    };
    const r = (last = simulate(network, s));
    const trips = [r.baseline, r.alternative];
    const in3d = overlay.draw(s, trips, flat, fit, visible, network.paths);
    input("Fit").disabled = input("Export").disabled = false;
    input("Pick").hidden = container.hidden;
    input("PickA").hidden = park;
    input("PickB").hidden = school || health;
    input("View").disabled = !in3d;
    input("View").textContent = !in3d ? "2D only" : flat ? "3D city" : "2D map";
    input("Basis").textContent =
      r.assumption +
      " Walking at 4 km/h. Local and main roads use " +
      r.drive.localKph +
      " and " +
      r.drive.majorKph +
      " km/h. Sample peaks run 07:00–09:00 and 16:00–19:00. Road data from " +
      r.snapshot.slice(0, 10) +
      ".";
    const [base, alt] = trips;
    let summary = km(r.directMetres) + " straight line";
    if ((mode === "transport" || park) && base && alt) {
      const delta = alt.minutes - base.minutes;
      summary =
        Math.abs(delta) < 0.05
          ? "No change in modelled time"
          : (delta > 0 ? "+" : "") + delta.toFixed(1) + " min per trip";
    }
    if (mode === "school" && r.onTime)
      summary = r.onTime.join(" → ") + " of " + s.children + " by 08:00";
    const display = (n: number) => String(+n.toFixed(1));
    const rows = r.dashboard;
    const tokens: Record<string, string> = {
      from: origin.value,
      to: destination.value,
      summary,
      direct: km(r.directMetres),
      limit: String(s.localLimit),
      service: s.service?.name ?? "",
    };
    for (const row of rows ?? []) {
      tokens[row.id + "Before"] = display(row.before);
      tokens[row.id + "After"] = display(row.after);
    }
    player.configure(r, visible, in3d && !flat, tokens);
    for (const cue of definition.script)
      paragraph(
        "Script",
        Math.round(cue.at * 100) + "% · " + cueAt([cue], 1, tokens),
      );
    results.innerHTML =
      "<strong>" +
      summary +
      '</strong><div class="labCompare">' +
      trips
        .map(
          (t, i) =>
            '<div><label><input type="checkbox" data-layer="' +
            i +
            '" ' +
            (visible[i] ? "checked " : "") +
            (t ? "" : "disabled") +
            ">" +
            r.labels[i] +
            "</label>" +
            (t
              ? "<span>" +
                t.minutes.toFixed(1) +
                " min</span>" +
                km(t.roadMetres + t.accessMetres) +
                " · " +
                clock(departure + Math.ceil(t.minutes))
              : "No route") +
            "</div>",
        )
        .join("") +
      "</div><p>" +
      (mode === "distance"
        ? "Estimated travel time and arrival."
        : r.assumption) +
      "</p>";
    if (rows) {
      const table = document.createElement("table");
      table.createCaption().textContent = park
        ? "Street impact · example service"
        : "Example team · " + s.staffing!.hours + " h shift";
      const headers = table.createTHead().insertRow();
      for (const text of [
        "Metric",
        park ? "Street" : "Base",
        park ? "Bays" : "Plan",
      ]) {
        const th = document.createElement("th");
        th.textContent = text;
        headers.append(th);
      }
      const body = table.createTBody();
      for (const row of rows) {
        const tr = body.insertRow();
        for (const text of [row.label, display(row.before), display(row.after)])
          tr.insertCell().textContent = text;
      }
      results.append(table);
    }
    if (s.service) {
      const v = s.service;
      input("Basis").textContent +=
        " " +
        v.seats +
        " seats, " +
        v.interval +
        " → " +
        v.managedInterval +
        " minutes between departures. Boarding takes " +
        v.boarding +
        " → " +
        v.bayBoarding +
        " minutes.";
    }
    results.querySelectorAll<HTMLInputElement>("[data-layer]").forEach(
      (box) =>
        (box.onchange = () => {
          visible[Number(box.dataset.layer)] = box.checked;
          run(
            !box.checked && player.following() === Number(box.dataset.layer),
            false,
          );
          results
            .querySelector<HTMLInputElement>(
              '[data-layer="' + box.dataset.layer + '"]',
            )
            ?.focus();
        }),
    );
    if (!base || !alt)
      results.append(
        "No connected path for one or both modes. Try another pin.",
      );
  }
  for (const tab of tabs)
    tab.onclick = () => {
      player.clearCustomCaptions();
      activeConfig = undefined;
      const next = tab.dataset.case as Scenario["experience"];
      if (mode === "school") schoolTo = to.value;
      else previousTo = to.value;
      mode =
        next === "transport"
          ? (input("Variant").value as Scenario["experience"])
          : next;
      to.value = mode === "school" ? schoolTo : previousTo;
      to.setAttribute("list", mode === "school" ? "labSchools" : "labSites");
      run();
    };
  for (const field of [from, to]) {
    field.onfocus = () => field.select();
    field.onchange = () => run();
    field.onkeydown = (e) => {
      if (e.key === "Enter") field.blur();
    };
  }
  input("Variant").onchange = () => {
    mode = input("Variant").value as "transport" | "parks";
    run();
  };
  input("Vehicle").onchange = () => {
    input("Interval").value = String(service().managedInterval);
    run(false, false);
  };
  for (const key of ["Station", "Hospital"]) input(key).onchange = () => run();
  for (const key of [
    "Doctors",
    "Nurses",
    "Interval",
    "Children",
    "Seats",
    "Limit",
    "Hour",
  ])
    input(key).oninput = () => run(false, false);
  input("Fit").onclick = () => {
    player.overview();
    run(true, false);
  };
  input("View").onclick = () => {
    flat = !flat;
    run(true, false);
  };
  input("Export").onclick = () => {
    if (!last) return;
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              ...last,
              origin: mode === "parks" ? input("Station").value : from.value,
              destination:
                mode === "health" ? input("Hospital").value : to.value,
              scenario: catalog[mode],
              playback: player.settings(),
              engineConfig: activeConfig ?? buildCurrentConfig(),
              visible,
              captions: player.captions(),
              source:
                "© OpenStreetMap contributors https://www.openstreetmap.org/copyright",
              model: "Akure v2 · illustrative",
              coordinates: "X east, Z south in BuildNG metres",
              assumptions: input("Basis").textContent,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "akure-" + mode + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  function close() {
    if (panel.hidden) return;
    clearInterval(syncTimer);
    syncTimer = 0;
    player.finish();
    player.hideHud();
    pick();
    world.back();
    panel.hidden = true;
    info.open = wasOpen;
    document.body.classList.remove("studying");
    button.setAttribute("aria-pressed", "false");
    overlay.clear();
    world.daylight();
    world.controls.target.copy(oldTarget);
    world.camera.position.copy(oldEye);
    world.controls.update();
  }
  input("Close").onclick = close;
  for (const id of ["worldMap", "new"])
    document
      .getElementById(id)!
      .addEventListener("click", close, { capture: true });
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !panel.hidden) {
        e.stopPropagation();
        close();
      }
    },
    true,
  );
  return {
    async toggle() {
      if (!panel.hidden) return close();
      if (!network) {
        button.textContent = "Loading…";
        try {
          const response = await fetch(roadsUrl);
          if (!response.ok) throw Error("Road data unavailable");
          const bytes = new Uint8Array(await response.arrayBuffer());
          network = roadNetwork(
            JSON.parse(strFromU8(bytes[0] === 31 ? gunzipSync(bytes) : bytes)),
          );
        } finally {
          button.textContent = "City lab";
        }
      }
      if (city && !world.region) enterCity();
      world.back();
      oldTarget = world.controls.target.clone();
      oldEye = world.camera.position.clone();
      wasOpen = info.open;
      info.open = false;
      panel.hidden = false;
      button.setAttribute("aria-pressed", "true");
      document.body.classList.add("studying");
      run();
      pollLiveEngineConfig();
      syncTimer = window.setInterval(pollLiveEngineConfig, 2500);
    },
  };
}
