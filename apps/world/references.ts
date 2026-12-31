import { strToU8, zipSync } from "fflate";
import { project } from "../../packages/world-sdk/coordinates.ts";
import { readLocation } from "../../packages/world-sdk/location.ts";
import type { Point } from "../../packages/world-sdk/places.ts";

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

export function references(panel: HTMLElement, capture: () => Capture) {
  const files = panel.querySelector<HTMLInputElement>("input[type=file]")!;
  const pin = panel.querySelector<HTMLInputElement>("input[type=text]")!;
  const notes = panel.querySelector("textarea")!;
  const save = panel.querySelector<HTMLButtonElement>(".green")!;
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
    sources.forEach((button) => (button.disabled = !view));
    pin.value = view ? coords(view.centre) : "";
    status.textContent = view
      ? "Pinned near " + view.name + "\n" + batch.map((f) => f.name).join("\n")
      : "";
  };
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
        "Attach the ZIP in chat for reconstruction. It includes the original files and location.";
    } catch (error) {
      status.textContent = String(error);
    } finally {
      save.disabled = files.disabled = false;
    }
  };
}
