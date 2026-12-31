import { MathUtils, Spherical, Vector3, type PerspectiveCamera } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

type Gesture = Event & { scale: number; rotation?: number };

export function trackpadControls(
  canvas: HTMLCanvasElement,
  camera: PerspectiveCamera,
  controls: OrbitControls,
) {
  const mode = document.querySelector<HTMLSelectElement>("#inputMode")!;
  const hint = document.querySelector<HTMLElement>("#inputHint")!;
  const key = "buildng:inputMode";
  const saved = localStorage.getItem(key);
  mode.value =
    saved === "mouse" || saved === "trackpad"
      ? saved
      : navigator.platform.startsWith("Mac")
        ? "trackpad"
        : "mouse";
  function describe() {
    hint.textContent =
      mode.value === "trackpad"
        ? "Two fingers to pan · Pinch to zoom · Option + swipe to orbit · Double-click to inspect"
        : "Drag to orbit · Right-drag to pan · Scroll to zoom · Double-click to inspect";
  }
  describe();
  mode.onchange = () => {
    describe();
    localStorage.setItem(key, mode.value);
  };

  // Accumulate high-frequency trackpad events into one camera update per frame.
  let panX = 0,
    panY = 0,
    yaw = 0,
    pitch = 0,
    zoom = 1;
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const height = Math.max(canvas.clientHeight, 1);
      const offset = camera.position.clone().sub(controls.target);
      const polar = new Spherical().setFromVector3(offset);
      const metres =
        (2 * polar.radius * Math.tan(MathUtils.degToRad(camera.fov / 2))) /
        height;
      const right = new Vector3().setFromMatrixColumn(camera.matrix, 0);
      const forward = new Vector3().crossVectors(camera.up, right);
      controls.target
        .addScaledVector(right, panX * metres)
        .addScaledVector(forward, panY * metres);
      polar.theta += yaw;
      polar.phi = MathUtils.clamp(
        polar.phi + pitch,
        controls.minPolarAngle,
        controls.maxPolarAngle,
      );
      polar.radius = MathUtils.clamp(
        polar.radius * zoom,
        controls.minDistance,
        controls.maxDistance,
      );
      camera.position.copy(controls.target).add(offset.setFromSpherical(polar));
      panX = panY = yaw = pitch = 0;
      zoom = 1;
      controls.update();
    });
  }

  // OrbitControls handles mouse wheels, pointer drags and touchscreen input.
  // Capture trackpad events first to avoid applying wheel zoom as well as pan.
  let gesture: { scale: number; rotation: number } | undefined;
  const capture = { capture: true, passive: false };
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (
        mode.value !== "trackpad" ||
        !controls.enabled ||
        event.deltaMode !== 0
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (gesture) return;
      if (event.ctrlKey || event.metaKey) {
        // Chromium and Firefox report pinch as a control-wheel event.
        zoom *= Math.exp(MathUtils.clamp(event.deltaY * 0.01, -1, 1));
      } else if (event.altKey) {
        const angle = Math.PI / Math.max(canvas.clientHeight, 1);
        yaw += event.deltaX * angle;
        pitch += event.deltaY * angle;
      } else {
        panX += event.deltaX;
        panY += event.deltaY;
      }
      schedule();
    },
    capture,
  );

  // Safari sends cumulative scale and rotation from the start of a gesture.
  canvas.addEventListener(
    "gesturestart",
    (event) => {
      if (mode.value !== "trackpad" || !controls.enabled) return;
      event.preventDefault();
      gesture = { scale: 1, rotation: 0 };
    },
    capture,
  );
  canvas.addEventListener(
    "gesturechange",
    (event) => {
      if (!gesture) return;
      event.preventDefault();
      const { scale, rotation = 0 } = event as Gesture;
      if (!(scale > 0)) return;
      zoom *= gesture.scale / scale;
      yaw += MathUtils.degToRad(rotation - gesture.rotation);
      gesture = { scale, rotation };
      schedule();
    },
    capture,
  );
  canvas.addEventListener(
    "gestureend",
    (event) => {
      if (gesture) event.preventDefault();
      gesture = undefined;
    },
    capture,
  );
}
