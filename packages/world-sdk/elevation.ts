import { layoutEast, layoutNorth } from "./coordinates.ts";
import { decode } from "fast-png";
import { footprint, validateTerrain, type Terrain } from "./terrain.ts";
import type { Layout } from "./places.ts";

// https://github.com/tilezen/joerd/blob/master/docs/formats.md#terrarium
export function terrarium(r: number, g: number, b: number) {
  return r * 256 + g + b / 256 - 32768;
}
export async function elevationGrid(
  layout: Layout,
  signal: AbortSignal,
  load = async (url: string) => {
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!response.ok) throw Error("Terrain tile unavailable.");
    return new Uint8Array(await response.arrayBuffer());
  },
): Promise<Terrain> {
  const { lat, lng, bearing, width, depth } = footprint(layout);
  const cos = Math.cos((lat * Math.PI) / 180);
  const zoom = Math.min(13, Math.floor(Math.log2((40075016 * cos) / 4500)));
  const size = 256 * 2 ** zoom;
  const columns = Math.ceil(width / 8) + 1,
    rows = Math.ceil(depth / 8) + 1;
  const tiles = new Map<string, Promise<ReturnType<typeof decode>>>();
  function tile(x: number, y: number) {
    const tx = Math.floor(((x + size) % size) / 256),
      ty = Math.floor(y / 256);
    const url =
      "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/" +
      zoom +
      "/" +
      tx +
      "/" +
      ty +
      ".png";
    if (!tiles.has(url))
      tiles.set(
        url,
        load(url).then((bytes) => {
          const image = decode(bytes);
          if (
            image.width !== 256 ||
            image.height !== 256 ||
            image.depth !== 8 ||
            image.channels < 3
          )
            throw Error("Unexpected terrain image.");
          return image;
        }),
      );
    return tiles.get(url)!;
  }
  const pixels = Array.from({ length: columns * rows }, (_, index) => {
    const x = ((index % columns) / (columns - 1) - 0.5) * width,
      z = (Math.floor(index / columns) / (rows - 1) - 0.5) * depth;
    const lon =
      lng + (x * Math.cos(bearing) - z * Math.sin(bearing)) / layoutEast(lat);
    const latitude =
      lat - (x * Math.sin(bearing) + z * Math.cos(bearing)) / layoutNorth;
    const u = ((lon + 180) / 360) * size - 0.5,
      v =
        ((1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) *
          size) /
          2 -
        0.5;
    const i = Math.floor(u),
      j = Math.floor(v);
    for (const a of [i, i + 1]) for (const b of [j, j + 1]) tile(a, b);
    return { i, j, dx: u - i, dz: v - j };
  });
  const ready = new Map(
    await Promise.all(
      [...tiles].map(async ([, value]) => [value, await value] as const),
    ),
  );
  signal.throwIfAborted();
  function height(x: number, y: number) {
    const { channels, data } = ready.get(tile(x, y))!;
    const offset = ((y & 255) * 256 + (x & 255)) * channels;
    return terrarium(data[offset], data[offset + 1], data[offset + 2]);
  }
  const heights = pixels.map(({ i, j, dx, dz }) => {
    const top = height(i, j) * (1 - dx) + height(i + 1, j) * dx;
    const bottom = height(i, j + 1) * (1 - dx) + height(i + 1, j + 1) * dx;
    return Number((top * (1 - dz) + bottom * dz).toFixed(3));
  });
  const result: Terrain = {
    source: "Mapzen Terrarium",
    zoom,
    columns,
    rows,
    heights,
  };
  validateTerrain(result);
  return result;
}
