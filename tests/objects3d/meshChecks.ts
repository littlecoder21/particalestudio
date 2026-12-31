/** Checks a built mesh (x,y,z,nx,ny,nz per vertex) the way a renderer cares about it. */
export interface MeshReport {
  triangles: number;
  finite: boolean;
  /** largest distance of a normal's length from 1 */
  normalError: number;
  /** edges that do not have a matching edge going the other way: holes, cracks or faces turned over */
  openEdges: number;
  /** edges used an odd number of times: the surface is really torn there */
  holes: number;
  /** positive when the faces point outwards */
  volume: number;
  size: [number, number, number];
}

export function inspect(out: ArrayLike<number>, stride = 6): MeshReport {
  /* vertices closer than 0.00002 are one vertex (grid cells of 0.001, neighbours searched) */
  const cells = new Map<string, number[]>();
  const points: number[][] = [];
  const id = (i: number): number => {
    const p = [out[i]!, out[i + 1]!, out[i + 2]!];
    const [x, y, z] = p.map((v) => Math.floor(v * 1000)) as [number, number, number];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const n of cells.get(`${x + dx},${y + dy},${z + dz}`) ?? []) {
        const q = points[n]!;
        if (Math.abs(q[0]! - p[0]!) < 2e-5 && Math.abs(q[1]! - p[1]!) < 2e-5 && Math.abs(q[2]! - p[2]!) < 2e-5) return n;
      }
    }
    const n = points.push(p) - 1;
    const key = `${x},${y},${z}`;
    const cell = cells.get(key);
    if (cell) cell.push(n);
    else cells.set(key, [n]);
    return n;
  };
  let finite = true, normalError = 0, volume = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const edges = new Map<string, number>(), uses = new Map<string, number>();
  for (let t = 0; t + stride * 3 <= out.length; t += stride * 3) {
    const v: number[][] = [], n: number[] = [];
    for (let k = 0; k < 3; k++) {
      const i = t + k * stride;
      for (let m = 0; m < stride; m++) if (!Number.isFinite(out[i + m])) finite = false;
      normalError = Math.max(normalError, Math.abs(Math.hypot(out[i + 3]!, out[i + 4]!, out[i + 5]!) - 1));
      const p = [out[i]!, out[i + 1]!, out[i + 2]!];
      p.forEach((x, m) => {
        lo[m] = Math.min(lo[m]!, x);
        hi[m] = Math.max(hi[m]!, x);
      });
      v.push(p);
      n.push(id(i));
    }
    const [a, b, c] = v as [number[], number[], number[]];
    volume += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
    for (let k = 0; k < 3; k++) {
      const from = n[k]!, to = n[(k + 1) % 3]!;
      if (from === to) continue;
      const key = from < to ? `${from}-${to}` : `${to}-${from}`;
      edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1));
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  let openEdges = 0;
  for (const balance of edges.values()) openEdges += Math.abs(balance);
  let holes = 0;
  for (const n of uses.values()) holes += n % 2;
  return { triangles: out.length / (stride * 3), finite, normalError, openEdges, holes, volume, size: [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!] };
}
