import * as T from "three";
import { footprint, type Height } from "./terrain.ts";
import type { Layout } from "./places.ts";
import type { XY } from "./area.ts";

// Clip a convex polygon against one half-plane. Splitting at the terrain
// triangle edges keeps roads and surface overlays flush even on steep grades.
function cut(points: XY[], a: number, b: number, c: number) {
  const result: XY[] = [];
  let previous = points.at(-1);
  if (!previous) return result;
  let last = a * previous[0] + b * previous[1] + c;
  for (const p of points) {
    const distance = a * p[0] + b * p[1] + c;
    if (last * distance < 0) {
      const t = last / (last - distance);
      result.push([
        previous[0] + t * (p[0] - previous[0]),
        previous[1] + t * (p[1] - previous[1]),
      ]);
    }
    if (distance >= 0) result.push(p);
    previous = p;
    last = distance;
  }
  return result;
}

export function draper(layout: Layout, height: Height) {
  const { width, depth } = footprint(layout);
  const nx = (layout.terrain?.columns ?? 2) - 1,
    nz = (layout.terrain?.rows ?? 2) - 1;
  const dx = width / nx,
    dz = depth / nz;
  const batches = new Map<number, number[]>();
  function polygon(points: XY[], y: number, color: number) {
    let vertices = batches.get(color);
    if (!vertices) {
      vertices = [];
      batches.set(color, vertices);
    }
    const grid = points.map(
      ([x, z]): XY => [(x + width / 2) / dx, (z + depth / 2) / dz],
    );
    const row = Math.max(0, Math.floor(Math.min(...grid.map((p) => p[1]))));
    const bottom = Math.min(nz, Math.ceil(Math.max(...grid.map((p) => p[1]))));
    for (let j = row; j < bottom; j++) {
      const strip = cut(cut(grid, 0, 1, -j), 0, -1, j + 1);
      const col = Math.max(0, Math.floor(Math.min(...strip.map((p) => p[0]))));
      const end = Math.min(nx, Math.ceil(Math.max(...strip.map((p) => p[0]))));
      for (let i = col; i < end; i++) {
        const square = cut(cut(strip, 1, 0, -i), -1, 0, i + 1);
        for (const side of [-1, 1]) {
          const piece = cut(square, side, side, -side * (i + j + 1));
          for (let k = 2; k < piece.length; k++) {
            for (const [u, v] of [piece[0], piece[k - 1], piece[k]]) {
              const x = u * dx - width / 2,
                z = v * dz - depth / 2;
              vertices.push(x, height(x, z) + y, z);
            }
          }
        }
      }
    }
  }
  function finish(group: T.Group, groundColor: number) {
    const geo = new T.PlaneGeometry(width, depth, nx, nz).rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
    function add(geometry: T.BufferGeometry, color: number, ground = false) {
      geometry.computeVertexNormals();
      const mesh = new T.Mesh(
        geometry,
        new T.MeshLambertMaterial({ color, side: T.DoubleSide }),
      );
      mesh.receiveShadow = true;
      mesh.userData.area = true;
      mesh.userData.ground = ground;
      group.add(mesh);
    }
    add(geo, groundColor, true);
    for (const [color, vertices] of batches) {
      if (vertices.length)
        add(
          new T.BufferGeometry().setAttribute(
            "position",
            new T.Float32BufferAttribute(vertices, 3),
          ),
          color,
        );
    }
  }
  return { polygon, finish };
}
