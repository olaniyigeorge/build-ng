import {
  distanceMetres,
  geographicPoint,
  project,
  worldOrigin,
} from "../../packages/world-sdk/coordinates.ts";
import { readLocation } from "../../packages/world-sdk/location.ts";
import type { Point } from "../../packages/world-sdk/places.ts";
import type { Region } from "../../packages/world-sdk/region.ts";

function describe(point: Point, region?: Region) {
  if (Math.abs(point.lat) > 85) return "Outside the supported map";
  const { x, z } = project(point);
  const ground = region?.contains(x, z)
    ? " · Y " + region.height(x, z).toFixed(1)
    : "";
  return (
    point.lat.toFixed(7) +
    ", " +
    point.lng.toFixed(7) +
    "\nX " +
    x.toFixed(2) +
    " · Z " +
    z.toFixed(2) +
    ground +
    " m"
  );
}

export function coordinatePanel(
  panel: HTMLDetailsElement,
  target: { x: number; z: number },
) {
  const reference = panel.querySelector("input")!;
  const result = panel.querySelector<HTMLElement>(".comparison")!;
  let selected: Point | undefined;
  let base: Point = worldOrigin;
  let region: Region | undefined;

  function compare() {
    if (!selected || !reference.value.trim()) {
      result.textContent = "";
      return;
    }
    try {
      const { point, kind } = readLocation(reference.value);
      result.textContent =
        kind === "centre"
          ? "This link only gives the map centre. Paste a pin to check the scene."
          : distanceMetres(selected, point).toFixed(2) +
            " m from the selected anchor";
    } catch (error) {
      result.textContent = (error as Error).message;
    }
  }
  function update() {
    if (!panel.open || !selected) return;
    const point = geographicPoint(base, target.x, target.z);
    panel.querySelector(".focusPoint")!.textContent = describe(point, region);
  }
  panel.ontoggle = update;
  reference.oninput = compare;
  return {
    update,
    select(point: Point, origin: Point, tile?: Region) {
      selected = point;
      base = origin;
      region = tile;
      const link = panel.querySelector("a")!;
      link.href =
        "https://www.openstreetmap.org/?mlat=" +
        point.lat +
        "&mlon=" +
        point.lng +
        "#map=19/" +
        point.lat +
        "/" +
        point.lng;
      panel.querySelector(".anchorPoint")!.textContent = describe(
        point,
        region,
      );
      compare();
      update();
    },
  };
}
