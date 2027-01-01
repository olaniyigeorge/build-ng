import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  pickGround,
  streetPose,
  cameraFlight,
} from "../packages/world-sdk/inspect.ts";

const slope = (x, z) => 0.25 * x - 0.1 * z + 30;
const anywhere = () => true;
test("a canvas double-click uses the terrain beneath the pointer, including canvas offsets", () => {
  const camera = new T.PerspectiveCamera(48, 1.5, 0.12, 2000);
  camera.position.set(-100, 150, 220);
  const expected = new T.Vector3(25, 12, 12);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const screen = expected.clone().project(camera);
  const canvas = {
    getBoundingClientRect: () => ({
      left: 15,
      top: 20,
      width: 900,
      height: 600,
    }),
  };
  const mouse = {
    clientX: 15 + 450 * (1 + screen.x),
    clientY: 20 + 300 * (1 - screen.y),
  };
  const terrain = new T.Mesh(
    new T.PlaneGeometry(800, 800).rotateX(-Math.PI / 2),
  );
  terrain.position.y = 12;
  terrain.updateMatrixWorld();
  assert.ok(
    pickGround(camera, canvas, mouse, [terrain]).distanceTo(expected) < 1e-6,
  );
  terrain.name = "Terrain";
  const local = terrain.clone();
  local.name = "Scene ground";
  local.position.y = 8;
  local.updateMatrixWorld();
  const picked = pickGround(
    camera,
    canvas,
    mouse,
    [terrain, local],
    () => true,
  );
  assert.ok(Math.abs(picked.y - 8) < 1e-6);
  assert.equal(pickGround(camera, canvas, mouse, []), undefined);
});

test("the animated street camera lands 3.5 m above a sloping site while retaining its heading", () => {
  const { window } = new JSDOM("<canvas></canvas>");
  const camera = new T.PerspectiveCamera(48, 1.5, 0.12, 60000);
  camera.position.set(0, 1200, 200);
  const controls = new OrbitControls(
    camera,
    window.document.querySelector("canvas"),
  );
  controls.maxPolarAngle = Math.PI * 0.492;
  controls.minDistance = 2;
  const point = new T.Vector3(91, 432, -300);
  const pose = streetPose(point, 1.1, slope, [], anywhere);
  const flight = cameraFlight(camera, controls, pose, 200, 750);
  assert.equal(flight(500), true);
  assert.ok(camera.position.y > pose.position.y);
  assert.equal(flight(950), false);
  assert.ok(
    camera.position.distanceTo(new T.Vector3(91, slope(91, -300) + 3.5, -300)) <
      1e-6,
  );
  assert.ok(Math.abs(controls.getAzimuthalAngle() - 1.1) < 1e-6);
  const next = streetPose(new T.Vector3(-5, 0, 60), 0, slope, [], anywhere);
  assert.equal(cameraFlight(camera, controls, next, 1200, 0)(1200), false);
  assert.ok(camera.position.distanceTo(next.position) < 1e-6);
  controls.dispose();
  window.close();
});

test("a building footprint moves the eye to open ground facing the building", () => {
  const mesh = new T.Mesh(new T.BoxGeometry(8, 20, 10));
  mesh.position.set(34, 10, 60);
  const point = new T.Vector3(34, 0, 60);
  const pose = streetPose(point, 0, slope, [mesh], anywhere);
  const { x, y, z } = pose.position;
  assert.ok(Math.abs(x - 34) > 4 || Math.abs(z - 60) > 5);
  assert.equal(y, slope(x, z) + 3.5);
  assert.ok(
    pose.target
      .clone()
      .sub(pose.position)
      .setY(0)
      .normalize()
      .dot(point.clone().sub(pose.position).setY(0).normalize()) > 0.999,
  );
  assert.equal(
    streetPose(point, 0, slope, [mesh], () => false),
    undefined,
  );
});

test("Take Me To lands six metres above the local terrain", () => {
  const point = new T.Vector3(1, 200, 42);
  const pose = streetPose(point, 0, slope, [], anywhere, 6);
  assert.equal(pose.position.y, slope(1, 42) + 6);
  assert.equal(
    streetPose(point, 0, slope, [], anywhere).position.y,
    slope(1, 42) + 3.5,
  );
});

test("search can reach open ground outside a large mall with safe wall clearance", () => {
  const mesh = new T.Mesh(new T.BoxGeometry(130, 16, 100));
  const point = new T.Vector3();
  const pose = streetPose(point, 0, slope, [mesh], anywhere, 6, 180);
  const { x, y, z } = pose.position;
  // Must clear the 130x100 mall footprint by at least 6 m so it never clips into a wall.
  assert.ok(Math.abs(x) >= 71 || Math.abs(z) >= 56);
  assert.equal(y, slope(x, z) + 6);
});

test("search snaps to the closest open road facing a large mall instead of a wall or notch", () => {
  const mall = new T.Mesh(new T.BoxGeometry(130, 16, 100));
  // Open road running along z = 72 (22 m south of the mall wall at z = 50).
  const road = new T.Mesh(
    new T.PlaneGeometry(160, 14).rotateX(-Math.PI / 2).translate(0, 0, 72),
  );
  const point = new T.Vector3(0, 0, 0);
  const pose = streetPose(point, 1.2, slope, [mall], anywhere, 6, 180, [road]);
  assert.ok(pose, "expected a valid road landing pose");
  assert.ok(
    pose.position.z >= 65 && pose.position.z <= 80,
    "expected camera to land on the closest open road",
  );
  // Camera must look back toward the mall center, not into empty space.
  const lookDir = pose.target.clone().sub(pose.position).setY(0).normalize();
  const toMall = point.clone().sub(pose.position).setY(0).normalize();
  assert.ok(lookDir.dot(toMall) > 0.99);
});
