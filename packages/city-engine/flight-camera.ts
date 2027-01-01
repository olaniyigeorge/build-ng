import { MathUtils, Spherical, Vector3, type PerspectiveCamera } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { XY } from "./network.ts";

// Keep manual framing relative to the drone heading, even around a bend.
// OrbitControls and the trackpad both publish changes through the same event.
export function flightCamera(
  camera: PerspectiveCamera,
  controls: OrbitControls,
) {
  const up = new Vector3(0, 1, 0),
    pan = new Vector3(),
    focus = new Vector3();
  const base = new Spherical(),
    view = new Spherical(),
    offset = new Vector3();
  let yaw = 0,
    pitch = 0,
    zoom = 1,
    active = false;
  function reset() {
    active = false;
    yaw = pitch = 0;
    zoom = 1;
    pan.set(0, 0, 0);
  }
  controls.addEventListener("change", () => {
    if (!active) return;
    pan.copy(controls.target).sub(focus).applyAxisAngle(up, -base.theta);
    pan.y = 0;
    view.setFromVector3(offset.copy(camera.position).sub(controls.target));
    yaw = view.theta - base.theta;
    pitch = view.phi - base.phi;
    zoom = view.radius / base.radius;
  });
  function follow(
    eye: XY,
    target: XY,
    height: number,
    ground: (p: XY) => number,
  ) {
    active = false;
    focus.set(target.x, ground(target), target.z);
    base.setFromVector3(offset.set(eye.x - focus.x, height, eye.z - focus.z));
    controls.target
      .copy(focus)
      .add(offset.copy(pan).applyAxisAngle(up, base.theta));
    controls.target.y = ground(controls.target);
    view.set(
      MathUtils.clamp(
        base.radius * zoom,
        controls.minDistance,
        controls.maxDistance,
      ),
      MathUtils.clamp(
        base.phi + pitch,
        controls.minPolarAngle,
        controls.maxPolarAngle,
      ),
      base.theta + yaw,
    );
    camera.position.copy(controls.target).add(offset.setFromSpherical(view));
    camera.position.y = Math.max(
      camera.position.y,
      ground(camera.position) + 1,
    );
    controls.update();
    active = true;
  }
  return { reset, follow };
}
