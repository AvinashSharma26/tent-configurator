import type { SectionDefinition, Vec2 } from '../types';
import { affineFromTriangles, convexHull, invertAffine, type Affine } from './affine';

/**
 * A SurfaceMap links the product's printable sections to the model's UV atlas.
 *
 * Each section has an upright local frame measured in UV units
 * (0..width × 0..height). `toAtlas` maps that frame into atlas UV space, which
 * is exactly the texture space the 3D material samples. Rendering a layer
 * through `toAtlas` is what keeps 2D editing and 3D preview in sync.
 */
export interface SurfaceSection {
  id: string;
  def: SectionDefinition;
  /** All atlas-UV triangles of this section, flattened [u0,v0,u1,v1,u2,v2,…]. */
  triangles: Float32Array;
  /** Outline of the main island in atlas UV (for guides & hit testing). */
  hull: Vec2[];
  width: number;
  height: number;
  /** Section outline in local units. */
  localOutline: Vec2[];
  toAtlas: Affine;
  fromAtlas: Affine;
}

export interface SurfaceMap {
  sections: Record<string, SurfaceSection>;
  order: string[];
}

export interface MeshData {
  positions: ArrayLike<number>;
  uvs: ArrayLike<number>;
  indices: ArrayLike<number> | null;
}

export type SurfaceMapper = (mesh: MeshData, sections: SectionDefinition[]) => SurfaceMap;

/* ------------------------------------------------------------------ */

interface Island {
  tris: number[]; // triangle start offsets into the index list
  verts: number[];
  normal: [number, number, number];
  centroid: [number, number, number];
}

function findIslands(mesh: MeshData): { islands: Island[]; idx: (i: number) => number } {
  const vertexCount = mesh.positions.length / 3;
  const indexCount = mesh.indices ? mesh.indices.length : vertexCount;
  const idx = mesh.indices ? (i: number) => mesh.indices![i] : (i: number) => i;
  const parent = new Int32Array(vertexCount).map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  for (let t = 0; t < indexCount; t += 3) {
    union(idx(t), idx(t + 1));
    union(idx(t + 1), idx(t + 2));
  }

  const P = mesh.positions;
  const byRoot = new Map<number, Island>();
  for (let t = 0; t < indexCount; t += 3) {
    const root = find(idx(t));
    let island = byRoot.get(root);
    if (!island) {
      island = { tris: [], verts: [], normal: [0, 0, 0], centroid: [0, 0, 0] };
      byRoot.set(root, island);
    }
    island.tris.push(t);
    const [i0, i1, i2] = [idx(t), idx(t + 1), idx(t + 2)];
    const e1 = [P[i1 * 3] - P[i0 * 3], P[i1 * 3 + 1] - P[i0 * 3 + 1], P[i1 * 3 + 2] - P[i0 * 3 + 2]];
    const e2 = [P[i2 * 3] - P[i0 * 3], P[i2 * 3 + 1] - P[i0 * 3 + 1], P[i2 * 3 + 2] - P[i0 * 3 + 2]];
    island.normal[0] += e1[1] * e2[2] - e1[2] * e2[1];
    island.normal[1] += e1[2] * e2[0] - e1[0] * e2[2];
    island.normal[2] += e1[0] * e2[1] - e1[1] * e2[0];
  }
  const seen = new Uint8Array(vertexCount);
  for (let t = 0; t < indexCount; t++) {
    const v = idx(t);
    if (seen[v]) continue;
    seen[v] = 1;
    const island = byRoot.get(find(v))!;
    island.verts.push(v);
    island.centroid[0] += P[v * 3];
    island.centroid[1] += P[v * 3 + 1];
    island.centroid[2] += P[v * 3 + 2];
  }
  const islands = [...byRoot.values()];
  for (const isl of islands) {
    isl.centroid = isl.centroid.map((c) => c / isl.verts.length) as Island['centroid'];
    const len = Math.hypot(...isl.normal) || 1;
    isl.normal = isl.normal.map((n) => n / len) as Island['normal'];
  }
  islands.sort((a, b) => b.tris.length - a.tris.length);
  return { islands, idx };
}

/** Horizontal direction that reads as "right" when facing each side from outside. */
const RIGHT_DIR: Record<string, [number, number]> = {
  front: [1, 0],
  back: [-1, 0],
  right: [0, -1],
  left: [0, 1],
};

function sideOf(c: [number, number, number]): string {
  return Math.abs(c[0]) > Math.abs(c[2]) ? (c[0] > 0 ? 'right' : 'left') : c[2] > 0 ? 'front' : 'back';
}

/**
 * Mapper for pyramid-roof canopies: 4 roof triangles + 4 valance strips.
 * Sections are discovered from UV islands, so new tent sizes work by just
 * dropping in a model with the same construction.
 */
export const pyramidCanopyMapper: SurfaceMapper = (mesh, defs) => {
  const { islands, idx } = findIslands(mesh);
  const P = mesh.positions;
  const UV = mesh.uvs;
  const uvOf = (v: number): Vec2 => [UV[v * 2], UV[v * 2 + 1]];
  const largest = islands[0]?.tris.length ?? 0;

  const main = new Map<string, Island>();
  const extras: Island[] = [];
  for (const isl of islands) {
    if (isl.tris.length < largest * 0.25) {
      extras.push(isl);
      continue;
    }
    const kind = Math.abs(isl.normal[1]) < 0.35 ? 'valance' : 'roof';
    const id = `${kind}_${sideOf(isl.centroid)}`;
    if (main.has(id)) extras.push(isl);
    else main.set(id, isl);
  }

  // Small islands (hems, bindings) inherit the colour of the closest panel.
  const assigned = new Map<string, Island[]>();
  for (const isl of extras) {
    let best = '';
    let bestD = Infinity;
    for (const [id, m] of main) {
      const d = Math.hypot(...m.centroid.map((c, i) => c - isl.centroid[i]));
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    if (best) assigned.set(best, [...(assigned.get(best) ?? []), isl]);
  }

  const sections: Record<string, SurfaceSection> = {};
  for (const def of defs) {
    const isl = main.get(def.id);
    if (!isl) throw new Error(`Section "${def.id}" not found in model`);
    const side = def.id.split('_')[1];
    const [rx, rz] = RIGHT_DIR[side];
    const s = (v: number) => P[v * 3] * rx + P[v * 3 + 2] * rz;
    const y = (v: number) => P[v * 3 + 1];
    const pick = (score: (v: number) => number) => isl.verts.reduce((m, v) => (score(v) > score(m) ? v : m));

    let localPts: [Vec2, Vec2, Vec2];
    let atlasPts: [Vec2, Vec2, Vec2];
    let width: number;
    let height: number;
    let localOutline: Vec2[];
    if (def.shape === 'triangle') {
      const apex = uvOf(pick(y));
      const bl = uvOf(pick((v) => -s(v) - y(v) * 0.01));
      const br = uvOf(pick((v) => s(v) - y(v) * 0.01));
      width = Math.hypot(br[0] - bl[0], br[1] - bl[1]);
      // distance from apex to base line
      height = Math.abs((br[0] - bl[0]) * (bl[1] - apex[1]) - (bl[0] - apex[0]) * (br[1] - bl[1])) / width;
      localPts = [[width / 2, 0], [0, height], [width, height]];
      atlasPts = [apex, bl, br];
      localOutline = localPts;
    } else {
      const tl = uvOf(pick((v) => -s(v) + y(v)));
      const tr = uvOf(pick((v) => s(v) + y(v)));
      const bl = uvOf(pick((v) => -s(v) - y(v)));
      width = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]);
      height = Math.hypot(bl[0] - tl[0], bl[1] - tl[1]);
      localPts = [[0, 0], [width, 0], [0, height]];
      atlasPts = [tl, tr, bl];
      localOutline = [[0, 0], [width, 0], [width, height], [0, height]];
    }
    const toAtlas = affineFromTriangles(localPts, atlasPts);

    const all = [isl, ...(assigned.get(def.id) ?? [])];
    const triCount = all.reduce((n, i) => n + i.tris.length, 0);
    const triangles = new Float32Array(triCount * 6);
    let o = 0;
    for (const part of all) {
      for (const t of part.tris) {
        for (let k = 0; k < 3; k++) {
          const v = idx(t + k);
          triangles[o++] = UV[v * 2];
          triangles[o++] = UV[v * 2 + 1];
        }
      }
    }

    sections[def.id] = {
      id: def.id,
      def,
      triangles,
      hull: convexHull(isl.verts.map(uvOf)),
      width,
      height,
      localOutline,
      toAtlas,
      fromAtlas: invertAffine(toAtlas),
    };
  }
  return { sections, order: defs.map((d) => d.id) };
};

export const SURFACE_MAPPERS: Record<string, SurfaceMapper> = {
  'pyramid-canopy': pyramidCanopyMapper,
};
