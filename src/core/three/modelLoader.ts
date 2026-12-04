import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelBinding, ProductDefinition } from '../types';
import { SURFACE_MAPPERS, type MeshData, type SurfaceMap } from '../geometry/surfaceMap';

export interface LoadedModel {
  url: string;
  /** Normalised container: real-world size, centred, standing on y = 0. */
  root: THREE.Group;
  printable: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  surface: SurfaceMap;
}

const loader = new GLTFLoader();
const cache = new Map<string, Promise<LoadedModel>>();

function readAttribute(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array {
  const out = new Float32Array(attr.count * attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    const o = i * attr.itemSize;
    out[o] = attr.getX(i);
    if (attr.itemSize > 1) out[o + 1] = attr.getY(i);
    if (attr.itemSize > 2) out[o + 2] = attr.getZ(i);
  }
  return out;
}

function extractMeshData(mesh: THREE.Mesh): MeshData {
  const g = mesh.geometry;
  const uv = g.getAttribute('uv');
  if (!uv) throw new Error('Printable mesh has no UVs');
  return {
    positions: readAttribute(g.getAttribute('position')),
    uvs: readAttribute(uv),
    indices: g.index ? g.index.array : null,
  };
}

async function load(
  binding: ModelBinding,
  product: ProductDefinition,
  onProgress?: (p: number) => void,
): Promise<LoadedModel> {
  const gltf = await loader.loadAsync(binding.url, (e) => {
    if (e.total) onProgress?.(e.loaded / e.total);
  });
  const model = gltf.scene;

  let printable: LoadedModel['printable'] | null = null;
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.name === binding.printableMaterial) printable = mesh as unknown as LoadedModel['printable'];
  });
  if (!printable) throw new Error(`Material "${binding.printableMaterial}" not found in ${binding.url}`);
  const printableMesh = printable as LoadedModel['printable'];

  const mapper = SURFACE_MAPPERS[product.surfaceMapper];
  if (!mapper) throw new Error(`Unknown surface mapper "${product.surfaceMapper}"`);
  const surface = mapper(extractMeshData(printableMesh), product.sections);

  // Normalise to real-world footprint so sizes compare correctly.
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  model.scale.setScalar(binding.footprintMeters / Math.max(size.x, size.z));
  box.setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -box.min.y, -center.z);

  const root = new THREE.Group();
  root.name = `model:${binding.url}`;
  root.add(model);
  return { url: binding.url, root, printable: printableMesh, surface };
}

/** Loads (and caches) a product model together with its printable surface map. */
export function loadModel(
  binding: ModelBinding,
  product: ProductDefinition,
  onProgress?: (p: number) => void,
): Promise<LoadedModel> {
  let p = cache.get(binding.url);
  if (!p) {
    p = load(binding, product, onProgress);
    p.catch(() => cache.delete(binding.url));
    cache.set(binding.url, p);
  }
  return p;
}
