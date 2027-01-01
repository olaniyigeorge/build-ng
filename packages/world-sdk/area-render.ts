import { draper } from "./drape.ts";
import { relief } from "./terrain.ts";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { type Area, type XY } from "./area.ts";

const palette = {
  ground: 0xe3d6b7,
  land: 0xd8c8a6,
  green: 0x91bb69,
  water: 0x65b6d5,
  paving: 0xd2cfc4,
  road: 0x535962,
  footpath: 0xb59d7a,
  rail: 0x373a41,
  stream: 0x55a6cf,
  wall: 0xa98669,
  power: 0x49515b,
  tree: 0x398352,
  light: 0xffb429,
  poi: 0x00807b,
  building: 0xf8e6c6,
};

export function areaGroup(area: Area, height = relief(area)) {
  const root = new T.Group();
  const drape = draper(area, height);
  const batches = new Map<number, T.BufferGeometry[]>();
  function add(color: number, g: T.BufferGeometry) {
    if (!batches.has(color)) batches.set(color, []);
    batches.get(color)!.push(g.index ? g.toNonIndexed() : g);
  }
  for (const obj of area.objects) {
    const color = palette[obj.kind];
    if (obj.type === "surface") {
      const points = (ring: XY[]) => ring.map(([x, z]) => new T.Vector2(x, -z));
      const shape = new T.Shape(points(obj.rings[0]));
      shape.holes = obj.rings.slice(1).map((r) => new T.Path(points(r)));
      if (obj.kind !== "building") {
        const level = { water: 0.08, green: 0.04, land: 0.02, paving: 0.06 }[
          obj.kind
        ];
        const triangles = new T.ShapeGeometry(shape);
        const pos = triangles.attributes.position,
          idx = triangles.index!;
        for (let i = 0; i < idx.count; i += 3) {
          drape.polygon(
            [0, 1, 2].map((n) => {
              const j = idx.getX(i + n);
              return [pos.getX(j), -pos.getY(j)];
            }),
            level,
            color,
          );
        }
        continue;
      }
      // A horizontal roof and a buried foundation keep walls vertical.
      const levels = obj.rings.flat().map(([x, z]) => height(x, z));
      const base = Math.min(...levels) - 0.5;
      const top = Math.max(...levels) + obj.height;
      add(
        color,
        new T.ExtrudeGeometry(shape, { depth: top - base, bevelEnabled: false })
          .rotateX(-Math.PI / 2)
          .translate(0, base, 0),
      );
      add(
        0xb16a50,
        new T.ShapeGeometry(shape)
          .rotateX(-Math.PI / 2)
          .translate(0, top + 0.015, 0),
      );
    } else if (obj.type === "path") {
      const h = obj.kind === "wall" ? 1.8 : 0.08;
      const level = {
        road: 0.16,
        footpath: 0.1,
        stream: 0.09,
        rail: 0.2,
        wall: 0,
        power: 6,
      }[obj.kind];
      for (let i = 1; i < obj.points.length; i++) {
        const [x, z] = obj.points[i - 1],
          [u, v] = obj.points[i];
        const d = Math.hypot(u - x, v - z);
        if (d < 0.001) continue;
        const dx = (((v - z) / d) * obj.width) / 2,
          dz = ((-(u - x) / d) * obj.width) / 2;
        if (obj.kind === "wall" || obj.kind === "power") {
          const wall = new T.BoxGeometry(
            obj.width,
            h,
            d,
            1,
            1,
            Math.ceil(d / 3),
          )
            .rotateY(Math.atan2(u - x, v - z))
            .translate((x + u) / 2, level + h / 2, (z + v) / 2);
          const p = wall.attributes.position;
          for (let k = 0; k < p.count; k++)
            p.setY(k, p.getY(k) + height(p.getX(k), p.getZ(k)));
          wall.computeVertexNormals();
          add(color, wall);
          continue;
        }
        drape.polygon(
          [
            [x + dx, z + dz],
            [u + dx, v + dz],
            [u - dx, v - dz],
            [x - dx, z - dz],
          ],
          level,
          color,
        );
        if (i > 1)
          drape.polygon(
            Array.from({ length: 12 }, (_, k) => [
              x + (Math.cos((k * Math.PI) / 6) * obj.width) / 2,
              z + (Math.sin((k * Math.PI) / 6) * obj.width) / 2,
            ]),
            level,
            color,
          );
      }
    } else {
      const [x, z] = obj.at;
      const h = obj.kind === "light" ? 5 : 3;
      add(
        0x544938,
        new T.BoxGeometry(0.22, h, 0.22).translate(x, height(x, z) + h / 2, z),
      );
      add(
        color,
        new T.DodecahedronGeometry(obj.kind === "tree" ? 1.8 : 0.6).translate(
          x,
          height(x, z) + h,
          z,
        ),
      );
    }
  }
  drape.finish(root, palette.ground);
  for (const [color, geometries] of batches) {
    const geometry = mergeGeometries(geometries);
    const mesh = new T.Mesh(
      geometry,
      new T.MeshLambertMaterial({
        color,
        side: T.DoubleSide,
        flatShading: true,
      }),
    );
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.area = true;
    mesh.userData.building = color === palette.building;
    mesh.userData.roof = color === 0xb16a50 || color === palette.wall;
    root.add(mesh);
  }
  return root;
}
