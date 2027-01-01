import * as T from "three";
import L from "leaflet";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import {
  project,
  worldOrigin,
  geographicPoint,
} from "../../packages/world-sdk/coordinates.ts";
import type { viewer } from "../../packages/world-sdk/render.ts";
import type { XY, Trip } from "../../packages/city-engine/network.ts";
import { flightCamera } from "../../packages/city-engine/flight-camera.ts";
import { routeTrack } from "../../packages/city-engine/track.ts";
import type { Scenario } from "../../packages/city-engine/scenarios.ts";

type World = ReturnType<typeof viewer>;
const colours = ["#1663db", "#da4a0a"];
const geo = ({ x, z }: XY) => geographicPoint(worldOrigin, x, z);

export function labMap(world: World, container: HTMLElement) {
  const drone = flightCamera(world.camera, world.controls);
  const overlay = new T.Group();
  world.scene.add(overlay);
  let map: L.Map | undefined;
  let choose: ((point: L.LatLng) => void) | undefined;
  function onPick(fn: (point: L.LatLng) => void) {
    choose = fn;
  }
  const layers = L.layerGroup();
  const movers: ((minutes: number, follow: number, height: number) => void)[] =
    [];
  function seek(minutes: number, follow = -1, height = 80) {
    movers.forEach((move) => move(minutes, follow, height));
    world.invalidate();
  }
  function clear() {
    drone.reset();
    movers.length = 0;
    layers.clearLayers();
    container.hidden = true;
    for (const obj of overlay.children) {
      if (obj instanceof Line2) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
      if (obj instanceof T.Sprite) {
        obj.material.map?.dispose();
        obj.material.dispose();
      }
    }
    overlay.clear();
    world.invalidate();
  }
  function draw(
    s: Scenario,
    trips: (Trip | null)[],
    flat: boolean,
    fit: boolean,
    visible: boolean[],
    paths: () => XY[][],
  ) {
    clear();
    const a = project(s.from),
      b = project(s.to);
    const points = [a, b, ...trips.flatMap((t) => t?.points ?? [])];
    const region = world.region;
    const in3d = region && points.every((p) => region.contains(p.x, p.z));
    const twoD = flat || !in3d;
    if (twoD) {
      container.hidden = false;
      if (!map) {
        map = L.map(container, { zoomControl: false });
        // Draw the local graph beneath the online tiles so missing tiles still show roads.
        map.createPane("localRoads").style.zIndex = "190";
        const renderer = L.canvas({ pane: "localRoads" });
        L.polyline(
          paths().map((path) => path.map(geo)),
          {
            pane: "localRoads",
            renderer,
            interactive: false,
            color: "#96aaa2",
            weight: 1.6,
          },
        ).addTo(map);
        map.on("click", (e) => choose?.(e.latlng.wrap()));
        L.control.zoom({ position: "topright" }).addTo(map);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        }).addTo(map);
        layers.addTo(map);
      }
      map.invalidateSize();
    }
    function stroke(path: XY[], color: string, width: number, dashed = false) {
      if (path.length < 2) return;
      if (twoD) {
        L.polyline(path.map(geo), {
          color,
          weight: width,
          dashArray: dashed ? "4 6" : undefined,
          interactive: false,
        }).addTo(layers);
        return;
      }
      const geometry = new LineGeometry();
      geometry.setPositions(
        path.flatMap(({ x, z }) => [x, region!.height(x, z) + 3, z]),
      );
      const material = new LineMaterial({
        color,
        linewidth: width,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        dashed,
        dashSize: 22,
        gapSize: 12,
      });
      const line = new Line2(geometry, material);
      if (dashed) line.computeLineDistances();
      line.renderOrder = 100 + overlay.children.length;
      overlay.add(line);
    }
    for (const [i, trip] of trips.entries()) {
      if (!trip || !visible[i]) continue;
      const path = trip.points;
      const width = i === 0 && trips[1] ? 9 : 5;
      stroke(path, colours[i], width);
      stroke([a, path[0]], colours[i], 3, true);
      stroke([path[path.length - 1], b], colours[i], 3, true);
      const track = routeTrack(a, trip, b);
      const update = makeMarker(a, "", colours[i]);
      movers.push((minutes, follow, height) => {
        const { marker, eye, focus } = track(minutes, height);
        update(marker);
        if (twoD || follow !== i || !region) return;
        const floor = region.height(marker.x, marker.z);
        const ground = (p: XY) =>
          region.contains(p.x, p.z) ? region.height(p.x, p.z) : floor;
        drone.follow(
          eye,
          focus,
          Math.max(floor, ground(eye)) + height - ground(focus),
          ground,
        );
      });
    }
    if (!trips.some(Boolean)) stroke([a, b], "#63666c", 3, true);
    function makeMarker(p: XY, label: string, colour: string) {
      if (!label && twoD) {
        const pin = L.circleMarker(geo(p), {
          radius: 8,
          color: "white",
          weight: 3,
          fillColor: colour,
          fillOpacity: 1,
          interactive: false,
        }).addTo(layers);
        return (at: XY) => pin.setLatLng(geo(at));
      }
      if (twoD) {
        L.marker(geo(p), {
          icon: L.divIcon({
            html: label,
            className: "labPin",
            iconSize: [28, 28],
          }),
        }).addTo(layers);
        return () => {};
      }
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 96;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = colour;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(48, 48, 43, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "white";
      ctx.font = "bold 48px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(label, 48, 65);
      const sprite = new T.Sprite(
        new T.SpriteMaterial({
          map: new T.CanvasTexture(canvas),
          depthTest: false,
          depthWrite: false,
          sizeAttenuation: false,
        }),
      );
      const place = (at: XY) =>
        sprite.position.set(at.x, region!.height(at.x, at.z) + 5, at.z);
      place(p);
      sprite.scale.setScalar(label ? 0.038 : 0.023);
      sprite.renderOrder = label ? 200 : 190;
      overlay.add(sprite);
      return place;
    }
    makeMarker(a, "A", "#103b34");
    makeMarker(b, "B", "#103b34");
    const narrow = innerWidth < 760;
    if (twoD && map && fit) {
      map.fitBounds(L.latLngBounds(points.map(geo)), {
        paddingTopLeft: [narrow ? 30 : 375, 85],
        paddingBottomRight: [35, narrow ? innerHeight * 0.48 : 55],
        maxZoom: 17,
        animate: false,
      });
    } else if (!twoD && fit) {
      const box = new T.Box3().setFromPoints(
        points.map((p) => new T.Vector3(p.x, region!.height(p.x, p.z), p.z)),
      );
      const c = box.getCenter(new T.Vector3()),
        size = box.getSize(new T.Vector3());
      const distance =
        Math.max(
          230,
          size.x /
            Math.max(0.2, (innerWidth - (narrow ? 60 : 430)) / innerHeight),
          size.z / (narrow ? 0.39 : 0.75),
        ) * 1.28;
      if (!narrow) c.x -= (distance * 0.89 * 174) / innerHeight;
      else c.z += distance * 0.22;
      world.controls.target.copy(c);
      world.camera.position
        .copy(c)
        .add(new T.Vector3(0, distance, distance * 0.32));
      world.controls.update();
    }
    world.invalidate();
    return !!in3d;
  }
  return { clear, draw, seek, onPick, recenter: drone.reset };
}
