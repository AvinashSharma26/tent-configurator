import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { ProductDefinition, Vec2 } from '../types';
import type { LoadedModel } from './modelLoader';

export interface CameraView {
  name: string;
  azimuth: number; // degrees, 0 = front (+Z)
  elevation: number; // degrees
}

/**
 * Framework-agnostic three.js scene. React only mounts it and forwards state.
 * Renders on demand (only when something changed) to keep idle CPU/GPU at ~0.
 */
export class SceneController {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.05, 100);
  private readonly controls: OrbitControls;
  private readonly resizeObserver: ResizeObserver;
  private model: LoadedModel | null = null;
  private texture: THREE.CanvasTexture | null = null;
  private dirty = true;
  private pointerDown: { x: number; y: number } | null = null;

  /** Called with the atlas UV when the user clicks the printable surface. */
  onPick: ((uv: Vec2 | null) => void) | null = null;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = 'viewer3d-canvas';
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(3, 6, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -3;
    sun.shadow.camera.right = sun.shadow.camera.top = 3;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xd8d2c8, 0.5));

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(6, 64),
      new THREE.ShadowMaterial({ opacity: 0.18 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.52;
    this.controls.enablePan = false;
    this.controls.addEventListener('change', () => this.invalidate());

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.renderer.setAnimationLoop(this.tick);
  }

  private tick = () => {
    this.controls.update();
    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
    }
  };

  invalidate() {
    this.dirty = true;
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  setModel(model: LoadedModel) {
    if (this.model === model) return;
    const first = !this.model;
    if (this.model) this.scene.remove(this.model.root);
    this.model = model;
    this.scene.add(model.root);
    if (this.texture) this.applyTexture(this.texture);
    this.frame(first);
    this.invalidate();
  }

  /** Uses the shared design canvas as the print texture. */
  setDesignCanvas(canvas: HTMLCanvasElement) {
    if (this.texture?.image === canvas) return;
    this.texture?.dispose();
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = false; // glTF UV convention
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.texture = tex;
    this.applyTexture(tex);
  }

  private applyTexture(tex: THREE.Texture) {
    if (!this.model) return;
    const mat = this.model.printable.material;
    if (mat.map !== tex) {
      if (mat.map && mat.map !== this.texture) mat.map.dispose();
      mat.map = tex;
      mat.color.set('#ffffff');
      mat.vertexColors = false;
      mat.needsUpdate = true;
    }
    this.invalidate();
  }

  /** Call after the design canvas was redrawn. */
  textureUpdated() {
    if (this.texture) this.texture.needsUpdate = true;
    this.invalidate();
  }

  /** Applies declarative option-driven visual rules (hide frame, light-up frame…). */
  applyVisualRules(product: ProductDefinition, options: Record<string, string>) {
    if (!this.model) return;
    const meshes: THREE.Mesh[] = [];
    this.model.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const matches = (o: THREE.Object3D, prefixes: string[]) => {
      for (let n: THREE.Object3D | null = o; n; n = n.parent) {
        if (prefixes.some((p) => n!.name.toLowerCase().startsWith(p.toLowerCase()))) return true;
      }
      return false;
    };
    for (const m of meshes) {
      m.visible = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.emissive) {
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 1;
      }
    }
    for (const rule of product.visualRules) {
      if (options[rule.optionId] !== rule.valueId) continue;
      for (const m of meshes) {
        if (!matches(m, rule.objects)) continue;
        if (rule.effect.type === 'hide') m.visible = false;
        else {
          const mat = m.material as THREE.MeshStandardMaterial;
          mat.emissive.set(rule.effect.color);
          mat.emissiveIntensity = rule.effect.intensity;
        }
      }
    }
    this.invalidate();
  }

  /** Tints the untextured underside of the canopy. */
  setInnerColor(hex: string) {
    if (!this.model) return;
    this.model.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat.name === 'Inner_fabric') mat.color.set(hex).multiplyScalar(0.85);
    });
    this.invalidate();
  }

  private frame(resetAngle: boolean) {
    if (!this.model) return;
    const box = new THREE.Box3().setFromObject(this.model.root);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    this.controls.target.set(0, box.max.y * 0.55, 0);
    const dist = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2))) * 1.05;
    this.controls.minDistance = dist * 0.45;
    this.controls.maxDistance = dist * 2.5;
    if (resetAngle) this.setView({ name: 'default', azimuth: 32, elevation: 18 }, dist);
    else {
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      this.camera.position.copy(this.controls.target).addScaledVector(dir, dist);
    }
    this.controls.update();
  }

  private setView(view: CameraView, distance?: number) {
    const dist = distance ?? this.camera.position.distanceTo(this.controls.target);
    const az = THREE.MathUtils.degToRad(view.azimuth);
    const el = THREE.MathUtils.degToRad(view.elevation);
    this.camera.position.set(
      this.controls.target.x + dist * Math.cos(el) * Math.sin(az),
      this.controls.target.y + dist * Math.sin(el),
      this.controls.target.z + dist * Math.cos(el) * Math.cos(az),
    );
    this.camera.lookAt(this.controls.target);
  }

  resetView() {
    this.frame(true);
    this.invalidate();
  }

  /** Renders still images from fixed angles (for the PDF / cart thumbnails). */
  capture(views: CameraView[], width = 900, height = 700): string[] {
    const prevPos = this.camera.position.clone();
    const prevAspect = this.camera.aspect;
    const prevSize = this.renderer.getSize(new THREE.Vector2());
    const prevRatio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const shots = views.map((v) => {
      this.setView(v);
      this.renderer.setClearColor(0xf3f1ee, 1);
      this.renderer.render(this.scene, this.camera);
      return this.renderer.domElement.toDataURL('image/jpeg', 0.9);
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(prevRatio);
    this.renderer.setSize(prevSize.x, prevSize.y, false);
    this.camera.aspect = prevAspect;
    this.camera.position.copy(prevPos);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.controls.target);
    this.invalidate();
    return shots;
  }

  private handlePointerDown = (e: PointerEvent) => {
    this.pointerDown = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent) => {
    const start = this.pointerDown;
    this.pointerDown = null;
    if (!start || !this.onPick || !this.model) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return; // it was an orbit drag
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObject(this.model.printable, false)[0];
    this.onPick(hit?.uv ? [hit.uv.x, hit.uv.y] : null);
  };

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.texture?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
