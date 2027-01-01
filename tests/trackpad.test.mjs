import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { PerspectiveCamera } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { trackpadControls } from "../packages/world-sdk/trackpad.ts";

test("trackpad gestures pan, orbit and zoom independently of mouse wheel zoom", () => {
  const { window } = new JSDOM(
    `<canvas></canvas>
    <select id="inputMode"><option>mouse</option><option>trackpad</option></select>
    <span id="inputHint"></span>`,
    { url: "http://localhost" },
  );
  const { document, localStorage } = window;
  const frames = [];
  Object.assign(globalThis, {
    document,
    localStorage,
    requestAnimationFrame: (cb) => frames.push(cb),
  });
  const canvas = document.querySelector("canvas");
  Object.defineProperty(canvas, "clientHeight", { value: 800 });
  const camera = new PerspectiveCamera(48, 1, 1, 1000);
  camera.position.set(0, 60, 80);
  const controls = new OrbitControls(camera, canvas);
  camera.updateMatrixWorld();
  controls.minDistance = 30;
  controls.maxDistance = 150;
  localStorage.setItem("buildng:inputMode", "trackpad");
  trackpadControls(canvas, camera, controls);
  const wheel = (opts) =>
    canvas.dispatchEvent(
      new window.WheelEvent("wheel", { cancelable: true, ...opts }),
    );
  const flush = () => {
    frames.shift()();
    camera.updateMatrixWorld();
  };
  wheel({ deltaY: 20 });
  wheel({ deltaX: 15 });
  assert.equal(frames.length, 1);
  flush();
  assert.ok(controls.target.x > 0 && controls.target.z < 0);
  assert.equal(controls.target.y, 0);
  assert.ok(Math.abs(controls.getDistance() - 100) < 1e-6);
  const target = controls.target.clone();
  const tilt = controls.getPolarAngle();
  wheel({ deltaX: 60, deltaY: 10, altKey: true });
  flush();
  assert.ok(controls.getAzimuthalAngle() > 0);
  assert.ok(controls.getPolarAngle() > tilt);
  assert.ok(controls.target.equals(target));
  wheel({ ctrlKey: true, deltaY: -20 });
  flush();
  const zoomed = controls.getDistance();
  assert.ok(zoomed < 100);
  const gesture = (type, scale) =>
    canvas.dispatchEvent(
      Object.assign(new window.Event(type, { cancelable: true }), { scale }),
    );
  gesture("gesturestart", 1);
  gesture("gesturechange", 1.5);
  gesture("gesturechange", 2);
  gesture("gestureend", 2);
  flush();
  assert.ok(Math.abs(controls.getDistance() - zoomed / 2) < 1e-6);
  wheel({ ctrlKey: true, deltaY: -100 });
  flush();
  assert.ok(Math.abs(controls.getDistance() - 30) < 1e-6);
  const mode = document.querySelector("select");
  mode.value = "mouse";
  mode.dispatchEvent(new window.Event("change"));
  assert.equal(localStorage.getItem("buildng:inputMode"), "mouse");
  wheel({ deltaY: 100 });
  assert.equal(frames.length, 0);
  assert.ok(controls.getDistance() > 30);
  assert.ok(controls.target.equals(target));
  controls.dispose();
  window.close();
});

test("drone retains pan, zoom and orbit around turns and can recenter", async () => {
  const { flightCamera } =
    await import("../packages/city-engine/flight-camera.ts");
  const camera = new PerspectiveCamera(48, 1, 1, 1000);
  const controls = new OrbitControls(camera, null);
  const rig = flightCamera(camera, controls);
  const ground = () => 0;
  const tick = (x, z = 0) => rig.follow({ x, z: z + 80 }, { x, z }, 60, ground);
  tick(0);
  assert.equal(controls.getDistance(), 100);
  controls.target.set(10, 0, 0);
  camera.position.set(50, 30, 0);
  controls.update();
  tick(5);
  assert.ok(controls.target.distanceTo({ x: 15, y: 0, z: 0 }) < 1e-5);
  assert.ok(camera.position.distanceTo({ x: 55, y: 30, z: 0 }) < 1e-5);
  rig.follow({ x: 85, z: 0 }, { x: 5, z: 0 }, 60, ground);
  assert.ok(controls.target.distanceTo({ x: 5, y: 0, z: -10 }) < 1e-5);
  assert.ok(Math.abs(controls.getDistance() - 50) < 1e-5);
  rig.reset();
  tick(5);
  assert.ok(controls.target.distanceTo({ x: 5, y: 0, z: 0 }) < 1e-5);
  assert.ok(camera.position.distanceTo({ x: 5, y: 60, z: 80 }) < 1e-5);
});
