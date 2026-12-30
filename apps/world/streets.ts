export type Streets = Record<string, number[][]>;
export type PointXZ = { x: number; z: number };

export function nearestPoint(edges: number[][], target: PointXZ) {
  let best = { x: 0, z: 0, distance: Infinity };
  for (const [ax, az, bx, bz] of edges) {
    const dx = bx - ax,
      dz = bz - az;
    const t = Math.min(
      1,
      Math.max(
        0,
        ((target.x - ax) * dx + (target.z - az) * dz) /
          (dx * dx + dz * dz || 1),
      ),
    );
    const x = ax + dx * t,
      z = az + dz * t;
    const distance = Math.hypot(x - target.x, z - target.z);
    if (distance < best.distance) best = { x, z, distance };
  }
  return best;
}

// Centre on an actual segment even for curved or divided roads.
export function streetCentre(edges: number[][]) {
  let x = 0,
    z = 0,
    length = 0;
  for (const [ax, az, bx, bz] of edges) {
    const d = Math.hypot(bx - ax, bz - az);
    x += ((ax + bx) * d) / 2;
    z += ((az + bz) * d) / 2;
    length += d;
  }
  return nearestPoint(edges, { x: x / length, z: z / length });
}

export function junctions(streets: Streets) {
  const nodes = new Map<string, PointXZ & { names: string[] }>();
  for (const [name, edges] of Object.entries(streets)) {
    for (const edge of edges) {
      for (const i of [0, 2]) {
        const x = edge[i],
          z = edge[i + 1],
          key = x + "," + z;
        const node = nodes.get(key) ?? { x, z, names: [] as string[] };
        if (!node.names.includes(name)) node.names.push(name);
        nodes.set(key, node);
      }
    }
  }
  return [...nodes.values()].filter((node) => node.names.length > 1);
}
