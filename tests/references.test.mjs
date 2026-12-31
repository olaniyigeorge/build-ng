import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { unzipSync, strFromU8 } from "fflate";
import { references, referenceZip } from "../apps/world/references.ts";
import { project } from "../packages/world-sdk/coordinates.ts";
test("references retain the original view and media with an editable site pin", async () => {
  const { window } = new JSDOM(readFileSync("index.html", "utf8"));
  const panel = window.document.getElementById("references");
  const files = panel.querySelector("input[type=file]");
  const pin = panel.querySelector("input[type=text]");
  const capture = {
    centre: { lat: 7.24, lng: 5.2 },
    anchor: { lat: 7.246, lng: 5.212 },
    name: "Oda Road",
    bearing: 32,
  };
  const batch = [
    new File(["abc"], "../site.jpg"),
    new File(["video"], "../site.jpg"),
  ];
  references(panel, () => structuredClone(capture));
  Object.defineProperty(files, "files", { value: batch });
  files.dispatchEvent(new window.Event("change"));
  capture.centre.lat = 7.23;
  assert.equal(pin.value, "7.2400000, 5.2000000");
  panel.querySelector("[data-site=anchor]").click();
  assert.equal(pin.value, "7.2460000, 5.2120000");
  panel.querySelector("[data-site=centre]").click();
  assert.equal(pin.value, "7.2400000, 5.2000000");
  const data = unzipSync(
    await referenceZip(capture, "7.212, 5.221", "North side", batch),
  );
  const meta = JSON.parse(strFromU8(data["location.json"]));
  assert.deepEqual(meta.site, { lat: 7.212, lng: 5.221 });
  assert.deepEqual(meta.worldMetres, project(meta.site));
  assert.equal(meta.notes, "North side");
  assert.deepEqual(
    meta.media.map((m) => strFromU8(data[m.path])),
    ["abc", "video"],
  );
  assert.ok(meta.media.every((m) => m.path.split("/").length === 2));
  await assert.rejects(
    referenceZip(
      capture,
      "https://www.google.com/maps/@7.21,5.215,19z",
      "",
      batch,
    ),
    /specific pin/,
  );
  window.close();
});
