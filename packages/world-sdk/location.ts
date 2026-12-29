import type { Point } from "./places.ts";

export function worldPoint(lat: number, lng: number): Point {
  if (!(lat >= -85 && lat <= 85 && lng >= -180 && lng <= 180))
    throw Error("Choose a point within the world map.");
  return { lat, lng };
}

export function readLocation(input: string) {
  const value = input.trim();
  const number = "(-?\\d+(?:\\.\\d+)?)";
  const pair = number + "\\s*,\\s*" + number;
  function result(match: RegExpMatchArray, kind: "pin" | "centre") {
    return { point: worldPoint(Number(match[1]), Number(match[2])), kind };
  }
  const raw = value.match(new RegExp("^" + pair + "$"));
  if (raw) return result(raw, "pin");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error("Paste latitude, longitude or a full map URL.");
  }
  if (url.hostname === "maps.app.goo.gl" || url.hostname === "goo.gl")
    throw Error(
      "Open the short link first, then copy the full address from your browser.",
    );
  const path = decodeURIComponent(url.pathname);
  const pin = path.match(
    new RegExp("!3d" + number + "!4d" + number + "(?=!|/|$)"),
  );
  if (pin) return result(pin, "pin");
  const named = path.match(
    new RegExp("/maps/(?:place|search)/" + pair + "(?:/|$)"),
  );
  if (named) return result(named, "pin");
  for (const key of ["query", "q", "destination", "origin"]) {
    const match = url.searchParams
      .get(key)
      ?.trim()
      .match(new RegExp("^" + pair + "$"));
    if (match) return result(match, "pin");
  }
  const osmLat = url.searchParams.get("mlat"),
    osmLng = url.searchParams.get("mlon");
  if (osmLat && osmLng)
    return { point: worldPoint(+osmLat, +osmLng), kind: "pin" as const };
  const centre =
    path.match(new RegExp("@" + pair + "(?:,|/|$)")) ??
    url.hash.match(
      new RegExp("#map=[0-9.]+/" + number + "/" + number + "(?:$|&)"),
    );
  if (centre) return result(centre, "centre");
  throw Error(
    "No coordinates found. Copy the pin’s latitude and longitude or click the map.",
  );
}
