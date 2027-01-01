import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessStore, sessionSeconds } from "../server/access.mjs";
import { site } from "../server/site.mjs";
import { once } from "node:events";

test("only unexpired grants and sessions open 3D, including after key rotation", (t) => {
  let time = Date.now();
  const db = accessStore(":memory:", () => time);
  t.after(() => db.close());
  assert.throws(() => db.grant("bad", "free", 3));
  assert.throws(() => db.grant("bad", "paid", 0));
  const key = db.grant("subscriber", "paid", 1);
  const token = db.login(key);
  assert.equal(db.lookup(token).role, "paid");
  assert.equal(db.lookup(key), undefined);
  time += sessionSeconds * 1000;
  assert.equal(db.lookup(token), undefined);
  time += 11 * 3600 * 1000;
  const newer = db.login(key);
  assert.equal(db.lookup(newer).role, "paid");
  time += 3600 * 1000;
  assert.equal(db.lookup(newer), undefined);
  assert.equal(db.login(key), undefined);
  const admin = db.grant("owner", "admin", 30);
  const session = db.login(admin);
  const replacement = db.grant("owner", "admin", 30);
  assert.equal(db.login(admin), undefined);
  assert.equal(db.lookup(session), undefined);
  const active = db.login(replacement);
  assert.equal(db.lookup(active).role, "admin");
  db.revoke("owner");
  assert.equal(db.lookup(active), undefined);
});

test("free visitors only receive films, paid and admin sessions can load the app", async (t) => {
  const db = accessStore(":memory:");
  const dir = mkdtempSync(join(tmpdir(), "buildng-access-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "index.html"), "Interactive 3D street");
  writeFileSync(join(dir, "app.js"), "");
  const app = site(db, dir, "https://buildng.test");
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.close();
    db.close();
  });
  const call = (path, options = {}) =>
    fetch("http://127.0.0.1:" + app.address().port + path, options);
  const post = (path, body, cookie = "", origin = "https://buildng.test") =>
    call(path, {
      method: "POST",
      headers: {
        origin,
        cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  const login = (key) => post("/access/login", "key=" + key + "&role=admin");
  assert.equal((await login("admin")).status, 401);
  const key = db.grant("test", "paid", 1);
  assert.equal(
    (await post("/access/login", "key=" + key, "", "https://elsewhere.test"))
      .status,
    403,
  );
  for (const role of ["paid", "admin"]) {
    const res = await login(db.grant(role, role, 1));
    assert.equal(res.status, 204);
    const set = res.headers.get("set-cookie");
    assert.match(set, /HttpOnly; SameSite=Lax;.+Secure/);
    const cookie = set.split(";")[0];
    const asMember = (path) => call(path, { headers: { cookie } });
    assert.equal((await (await asMember("/access/session")).json()).role, role);
    assert.match(await (await asMember("/")).text(), /Interactive 3D street/);
    assert.equal((await asMember("/app.js")).status, 200);
    assert.equal((await asMember("/api/engine/config")).status, 200);
    if (role === "admin") db.revoke(role);
    else assert.equal((await post("/access/logout", "", cookie)).status, 204);
    assert.equal((await asMember("/app.js")).status, 403);
    assert.equal((await asMember("/api/engine/config")).status, 403);
  }
});

test("public routes and range requests work without an interactive session", async (t) => {
  const db = accessStore(":memory:");
  const app = site(db, "public");
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.close();
    db.close();
  });
  const call = (path, headers = {}) =>
    fetch("http://127.0.0.1:" + app.address().port + path, { headers });
  for (const path of [
    "/?lab=1&scenario=parks&role=admin",
    "/index.html?paid=true",
  ]) {
    const response = await call(path, { cookie: "role=admin" });
    assert.match(response.headers.get("cache-control"), /no-store/);
    const html = await response.text();
    assert.match(html, /<video/);
    assert.doesNotMatch(html, /<canvas|main\.ts|\.glb/);
  }
  for (const path of [
    "/assets/app.js",
    "/assets/city.glb",
    "/apps/world/main.ts",
    "/build/access.sqlite",
    "/world/roads.json.gz",
    "/api/engine/config",
  ]) {
    assert.equal((await call(path)).status, 403);
  }
  for (const scenario of [
    "parks",
    "school",
    "transport",
    "distance",
    "health",
  ]) {
    const response = await call("/films/" + scenario + ".mp4", {
      Range: "bytes=0-19",
    });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("content-type"), "video/mp4");
    assert.equal((await response.arrayBuffer()).byteLength, 20);
  }
});
