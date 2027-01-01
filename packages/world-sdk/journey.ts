import * as T from "three";
import { geographicPoint } from "./coordinates.ts";
import type { Point } from "./places.ts";

export type TravelMode = "walk" | "drive" | "drone";

export type TravelProfile = {
  mode: TravelMode;
  label: string;
  speedMps: number;
  sprintMultiplier: number;
  eyeHeight: number;
  lockToGround: boolean;
  verticalSpeedMps: number;
  turnRateRad: number;
};

export const TRAVEL_PROFILES: Record<TravelMode, TravelProfile> = {
  walk: {
    mode: "walk",
    label: "Walk",
    speedMps: 4.5,
    sprintMultiplier: 2.2,
    eyeHeight: 2.2,
    lockToGround: true,
    verticalSpeedMps: 4,
    turnRateRad: 1.5,
  },
  drive: {
    mode: "drive",
    label: "Drive",
    speedMps: 14,
    sprintMultiplier: 2.4,
    eyeHeight: 3.5,
    lockToGround: true,
    verticalSpeedMps: 8,
    turnRateRad: 1.4,
  },
  drone: {
    mode: "drone",
    label: "Drone",
    speedMps: 36,
    sprintMultiplier: 2.6,
    eyeHeight: 12,
    lockToGround: false,
    verticalSpeedMps: 22,
    turnRateRad: 1.6,
  },
};

export type ControlInput = {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  turnLeft: boolean;
  turnRight: boolean;
  up: boolean;
  down: boolean;
  sprint: boolean;
};

export function emptyInput(): ControlInput {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    turnLeft: false,
    turnRight: false,
    up: false,
    down: false,
    sprint: false,
  };
}

export type JourneySample = {
  t: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  lat: number;
  lng: number;
  speedMps: number;
  headingDeg: number;
};

export type JourneyRecording = {
  version: "1.0";
  engine: "buildng-os-engine";
  title: string;
  mode: TravelMode;
  origin: Point;
  startedAt: string;
  durationSeconds: number;
  distanceMetres: number;
  samples: JourneySample[];
};

// Apply one frame of manual game-style camera movement (WASD / arrows / Q-E / Shift).
// Returns horizontal speed in metres/second and whether the camera moved.
export function stepManualCamera(
  position: T.Vector3,
  target: T.Vector3,
  input: ControlInput,
  mode: TravelMode,
  dtSeconds: number,
  groundHeight: (x: number, z: number) => number,
) {
  const dt = Math.min(0.1, Math.max(0, dtSeconds));
  const profile = TRAVEL_PROFILES[mode];
  const offset = target.clone().sub(position);
  const flatForward = new T.Vector3(offset.x, 0, offset.z);
  if (flatForward.lengthSq() < 1e-6) flatForward.set(0, 0, -1);
  else flatForward.normalize();

  let moved = false;

  // Yaw turning around the camera eye (game-style left/right look)
  const turnAxis = (input.turnLeft ? 1 : 0) - (input.turnRight ? 1 : 0);
  if (turnAxis !== 0) {
    const yaw = turnAxis * profile.turnRateRad * dt;
    offset.applyAxisAngle(new T.Vector3(0, 1, 0), yaw);
    target.copy(position).add(offset);
    flatForward.set(offset.x, 0, offset.z).normalize();
    moved = true;
  }

  const right = new T.Vector3(-flatForward.z, 0, flatForward.x);
  const moveDir = new T.Vector3();
  if (input.forward) moveDir.add(flatForward);
  if (input.backward) moveDir.sub(flatForward);
  if (input.right) moveDir.add(right);
  if (input.left) moveDir.sub(right);

  let horizSpeed = 0;
  if (moveDir.lengthSq() > 0) {
    moveDir.normalize();
    horizSpeed =
      profile.speedMps * (input.sprint ? profile.sprintMultiplier : 1);
    const delta = moveDir.multiplyScalar(horizSpeed * dt);
    position.add(delta);
    target.add(delta);
    moved = true;
  }

  const vertAxis = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  if (vertAxis !== 0 && !profile.lockToGround) {
    const dy =
      vertAxis *
      profile.verticalSpeedMps *
      (input.sprint ? 1.8 : 1) *
      dt;
    position.y += dy;
    target.y += dy;
    moved = true;
  }

  // Keep camera cleanly above terrain (locked in walk/drive, clamped in drone)
  const floor = groundHeight(position.x, position.z);
  const minY = floor + (profile.lockToGround ? profile.eyeHeight : 3.5);
  if (profile.lockToGround) {
    const desiredY = floor + profile.eyeHeight;
    const shift = desiredY - position.y;
    if (Math.abs(shift) > 1e-4) {
      position.y = desiredY;
      target.y += shift;
      moved = true;
    }
  } else if (position.y < minY) {
    const shift = minY - position.y;
    position.y = minY;
    target.y += shift;
    moved = true;
  }

  return { moved, speedMps: horizSpeed };
}

export function headingDegrees(position: T.Vector3, target: T.Vector3) {
  const dx = target.x - position.x;
  const dz = target.z - position.z;
  return (Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360) % 360);
}

export function createJourneyRecorder(
  title: string,
  mode: TravelMode,
  origin: Point,
  minSampleIntervalSec = 0.08,
) {
  const samples: JourneySample[] = [];
  const startedAt = new Date().toISOString();
  let distanceMetres = 0;

  function capture(
    elapsedSec: number,
    position: T.Vector3,
    target: T.Vector3,
    force = false,
  ) {
    const prev = samples[samples.length - 1];
    if (!force && prev && elapsedSec - prev.t < minSampleIntervalSec) {
      return prev;
    }
    let speedMps = 0;
    if (prev) {
      const d = Math.hypot(position.x - prev.x, position.z - prev.z);
      distanceMetres += d;
      const dt = Math.max(0.001, elapsedSec - prev.t);
      speedMps = d / dt;
    }
    const geo = geographicPoint(origin, position.x, position.z);
    const sample: JourneySample = {
      t: Math.round(elapsedSec * 1000) / 1000,
      x: Math.round(position.x * 100) / 100,
      y: Math.round(position.y * 100) / 100,
      z: Math.round(position.z * 100) / 100,
      tx: Math.round(target.x * 100) / 100,
      ty: Math.round(target.y * 100) / 100,
      tz: Math.round(target.z * 100) / 100,
      lat: Number(geo.lat.toFixed(6)),
      lng: Number(geo.lng.toFixed(6)),
      speedMps: Math.round(speedMps * 100) / 100,
      headingDeg: headingDegrees(position, target),
    };
    samples.push(sample);
    return sample;
  }

  function finish(): JourneyRecording {
    const durationSeconds = samples.length
      ? samples[samples.length - 1].t
      : 0;
    return {
      version: "1.0",
      engine: "buildng-os-engine",
      title,
      mode,
      origin,
      startedAt,
      durationSeconds: Math.round(durationSeconds * 100) / 100,
      distanceMetres: Math.round(distanceMetres * 10) / 10,
      samples,
    };
  }

  return {
    capture,
    finish,
    distance: () => distanceMetres,
    count: () => samples.length,
    points: () => samples.map((s) => ({ x: s.x, z: s.z })),
  };
}

// Pure deterministic pose interpolation for replaying a recorded manual journey
// at any timestamp, speed (0.25x - 4x), or backwards scrub position.
export function sampleJourney(
  recording: JourneyRecording,
  timeSeconds: number,
) {
  const { samples } = recording;
  if (!samples.length) return null;
  if (samples.length === 1 || timeSeconds <= samples[0].t) {
    const s = samples[0];
    return {
      position: new T.Vector3(s.x, s.y, s.z),
      target: new T.Vector3(s.tx, s.ty, s.tz),
      speedMps: s.speedMps,
      headingDeg: s.headingDeg,
      t: s.t,
    };
  }
  const last = samples[samples.length - 1];
  if (timeSeconds >= last.t) {
    return {
      position: new T.Vector3(last.x, last.y, last.z),
      target: new T.Vector3(last.tx, last.ty, last.tz),
      speedMps: last.speedMps,
      headingDeg: last.headingDeg,
      t: last.t,
    };
  }
  let lo = 0,
    hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= timeSeconds) lo = mid;
    else hi = mid;
  }
  const a = samples[lo],
    b = samples[hi];
  const span = Math.max(1e-6, b.t - a.t);
  const f = (timeSeconds - a.t) / span;
  const lerp = (u: number, v: number) => u + (v - u) * f;
  return {
    position: new T.Vector3(lerp(a.x, b.x), lerp(a.y, b.y), lerp(a.z, b.z)),
    target: new T.Vector3(lerp(a.tx, b.tx), lerp(a.ty, b.ty), lerp(a.tz, b.tz)),
    speedMps: lerp(a.speedMps, b.speedMps),
    headingDeg: Math.round(lerp(a.headingDeg, b.headingDeg)),
    t: timeSeconds,
  };
}

export function validateJourney(value: unknown): JourneyRecording {
  if (!value || typeof value !== "object")
    throw Error("Journey must be a JSON object.");
  const j = value as Partial<JourneyRecording>;
  if (j.version !== "1.0" || j.engine !== "buildng-os-engine")
    throw Error('Expected version "1.0" and engine "buildng-os-engine".');
  if (!["walk", "drive", "drone"].includes(j.mode ?? ""))
    throw Error("Invalid journey travel mode.");
  if (!Array.isArray(j.samples) || !j.samples.length)
    throw Error("Journey must contain at least one camera sample.");
  return j as JourneyRecording;
}
