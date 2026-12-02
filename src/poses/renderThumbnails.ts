import * as THREE from 'three';
import { createStore, get as idbGet, set as idbSet } from 'idb-keyval';
import { applyBody, type RigManifest } from '../character/applyBody';
import { createMannequinInstance, loadMannequinGltf, loadRigManifest, type MannequinInstance } from '../character/mannequinAsset';
import { DEFAULT_BODY, RELAXED_POSE } from '../doc/defaults';
import type { Quat, Vec3 } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';

export const POSE_THUMB_WIDTH = 160;
export const POSE_THUMB_HEIGHT = 200;
export const HAND_THUMB_SIZE = 144;

const IDLE_DISPOSE_MS = 5000;
const THUMB_VERSION = 'v1';

const RIGHT_HAND_BONES: readonly HumanBone[] = [
  'rightHand',
  'rightThumbMetacarpal',
  'rightThumbProximal',
  'rightThumbDistal',
  'rightIndexProximal',
  'rightIndexIntermediate',
  'rightIndexDistal',
  'rightMiddleProximal',
  'rightMiddleIntermediate',
  'rightMiddleDistal',
  'rightRingProximal',
  'rightRingIntermediate',
  'rightRingDistal',
  'rightLittleProximal',
  'rightLittleIntermediate',
  'rightLittleDistal',
];

const MAX_MEMORY_CACHE_ENTRIES = 200;

const memoryCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string | null>>();

function cacheMemory(key: string, dataUrl: string): void {
  while (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
  memoryCache.set(key, dataUrl);
}

let thumbStore: ReturnType<typeof createStore> | null = null;
function getThumbStore() {
  if (thumbStore) return thumbStore;
  if (typeof indexedDB === 'undefined') return null;
  try {
    thumbStore = createStore('ripplepose:thumbs:v1', 'thumbnails');
    return thumbStore;
  } catch {
    return null;
  }
}

async function readIdb(key: string): Promise<string | null> {
  const store = getThumbStore();
  if (!store) return null;
  try {
    const val = await idbGet<string>(key, store);
    return typeof val === 'string' ? val : null;
  } catch {
    return null;
  }
}

async function writeIdb(key: string, dataUrl: string): Promise<void> {
  const store = getThumbStore();
  if (!store) return;
  try {
    await idbSet(key, dataUrl, store);
  } catch {
    // Ignore quota or private-browsing errors
  }
}

interface RendererContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  inst: MannequinInstance;
  manifest: RigManifest;
}

let ctx: RendererContext | null = null;
let ctxFailed = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function clearIdleTimer(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function scheduleIdleDispose(): void {
  clearIdleTimer();
  idleTimer = setTimeout(() => {
    disposeThumbnailRenderer();
  }, IDLE_DISPOSE_MS);
}

/** Disposes the shared offscreen WebGLRenderer and cloned mannequin if active. */
export function disposeThumbnailRenderer(): void {
  clearIdleTimer();
  if (!ctx) return;
  const local = ctx;
  ctx = null;
  try {
    local.inst.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const material = mesh.material;
      if (Array.isArray(material)) {
        for (const m of material) m.dispose();
      } else {
        material?.dispose();
      }
    });
    local.inst.skeleton.dispose();
    // Force the context to be released immediately; iPad Safari caps live WebGL contexts
    // (about 8) and idle thumbnail cycles would otherwise exhaust it.
    try {
      local.renderer.forceContextLoss();
    } catch {
      // Ignore — some engines reject an already-lost context
    }
    local.renderer.dispose();
  } catch {
    // Ignore cleanup errors
  }
}

async function ensureContext(): Promise<RendererContext | null> {
  if (ctx) return ctx;
  if (ctxFailed || typeof document === 'undefined') return null;

  try {
    const [gltf, manifest] = await Promise.all([loadMannequinGltf(), loadRigManifest()]);
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, POSE_THUMB_WIDTH / POSE_THUMB_HEIGHT, 0.03, 30);

    const ambient = new THREE.AmbientLight(0xd8e0ec, 0.35);
    scene.add(ambient);

    // High-contrast 3-point rim-lit studio rig (positions updated per shot relative to camera)
    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.3);
    const rimLight = new THREE.DirectionalLight(0xeaf4ff, 3.5);
    const fillLight = new THREE.DirectionalLight(0xb8c8e0, 0.7);
    scene.add(keyLight, keyLight.target, rimLight, rimLight.target, fillLight, fillLight.target);

    const inst = createMannequinInstance(gltf.scene, manifest);
    (inst.mesh.material as THREE.MeshStandardMaterial).dispose();
    inst.mesh.material = new THREE.MeshStandardMaterial({
      color: '#68707d',
      roughness: 0.78,
      metalness: 0.04,
    });
    inst.mesh.castShadow = false;
    inst.mesh.receiveShadow = false;
    scene.add(inst.root);

    ctx = { renderer, scene, camera, keyLight, rimLight, fillLight, inst, manifest };
    return ctx;
  } catch {
    ctxFailed = true;
    return null;
  }
}

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _v = new THREE.Vector3();

function updateStudioLights(c: RendererContext, target: THREE.Vector3): void {
  _camDir.subVectors(c.camera.position, target).normalize();
  _right.crossVectors(c.camera.up, _camDir).normalize();
  _up.crossVectors(_camDir, _right).normalize();

  c.keyLight.target.position.copy(target);
  c.keyLight.position
    .copy(target)
    .addScaledVector(_right, 2.6)
    .addScaledVector(_up, 3.0)
    .addScaledVector(_camDir, 3.4);

  c.rimLight.target.position.copy(target);
  c.rimLight.position
    .copy(target)
    .addScaledVector(_right, -2.4)
    .addScaledVector(_up, 2.2)
    .addScaledVector(_camDir, -3.6);

  c.fillLight.target.position.copy(target);
  c.fillLight.position
    .copy(target)
    .addScaledVector(_right, -3.2)
    .addScaledVector(_up, 0.4)
    .addScaledVector(_camDir, 2.4);

  c.keyLight.target.updateMatrixWorld();
  c.rimLight.target.updateMatrixWorld();
  c.fillLight.target.updateMatrixWorld();
}

function fitCameraToBox(
  camera: THREE.PerspectiveCamera,
  box: THREE.Box3,
  viewDir: THREE.Vector3,
  upVec: THREE.Vector3,
  aspect: number,
  fillRatio = 0.84,
): THREE.Vector3 {
  box.getCenter(_center);
  box.getSize(_size);

  const dir = viewDir.clone().normalize();
  camera.aspect = aspect;
  camera.up.copy(upVec).normalize();

  // Distance so bounding sphere/extents fit both vertical and horizontal FOV cleanly
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);

  const right = new THREE.Vector3().crossVectors(camera.up, dir).normalize();
  const camUp = new THREE.Vector3().crossVectors(dir, right).normalize();

  const projW =
    Math.abs(right.x) * _size.x + Math.abs(right.y) * _size.y + Math.abs(right.z) * _size.z;
  const projH =
    Math.abs(camUp.x) * _size.x + Math.abs(camUp.y) * _size.y + Math.abs(camUp.z) * _size.z;
  const projD =
    Math.abs(dir.x) * _size.x + Math.abs(dir.y) * _size.y + Math.abs(dir.z) * _size.z;

  const distH = (projH * 0.5) / (Math.tan(vFov / 2) * fillRatio);
  const distW = (projW * 0.5) / (Math.tan(hFov / 2) * fillRatio);
  const dist = Math.max(distH, distW, 0.12) + projD * 0.45;

  camera.position.copy(_center).addScaledVector(dir, dist);
  camera.lookAt(_center);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return _center.clone();
}

function mirrorLeftHandToRight(pose: Partial<Record<HumanBone, Quat>>): Partial<Record<HumanBone, Quat>> {
  const out: Partial<Record<HumanBone, Quat>> = {};
  let hasRight = false;
  for (const key of Object.keys(pose) as HumanBone[]) {
    if (key.startsWith('right')) {
      hasRight = true;
      break;
    }
  }
  if (hasRight) {
    for (const key of Object.keys(pose) as HumanBone[]) {
      if (key.startsWith('right')) out[key] = pose[key];
    }
    return out;
  }
  for (const [key, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
    if (!q || !key.startsWith('left')) continue;
    const rightKey = (`right${key.slice(4)}`) as HumanBone;
    out[rightKey] = [q[0], -q[1], -q[2], q[3]];
  }
  return out;
}

function renderPoseSync(
  c: RendererContext,
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset?: Vec3,
): string {
  applyBody(c.inst.skeleton, c.inst.bind, c.manifest, DEFAULT_BODY, pose, rootOffset);
  c.inst.root.updateMatrixWorld(true);
  c.inst.mesh.computeBoundingBox();

  if (c.inst.mesh.boundingBox) {
    _box.copy(c.inst.mesh.boundingBox).applyMatrix4(c.inst.mesh.matrixWorld);
  } else {
    _box.setFromObject(c.inst.root);
  }

  // 3/4 studio angle: ~15° azimuth, ~10° elevation
  const az = THREE.MathUtils.degToRad(15);
  const el = THREE.MathUtils.degToRad(10);
  const viewDir = new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el),
  );

  const target = fitCameraToBox(
    c.camera,
    _box,
    viewDir,
    new THREE.Vector3(0, 1, 0),
    POSE_THUMB_WIDTH / POSE_THUMB_HEIGHT,
    0.84,
  );
  updateStudioLights(c, target);

  c.renderer.setSize(POSE_THUMB_WIDTH, POSE_THUMB_HEIGHT, false);
  c.renderer.render(c.scene, c.camera);
  return c.renderer.domElement.toDataURL('image/png');
}

function renderHandSync(
  c: RendererContext,
  handPose: Partial<Record<HumanBone, Quat>>,
): string {
  const rightHandPose = mirrorLeftHandToRight(handPose);
  const mergedPose: Partial<Record<HumanBone, Quat>> = {
    ...RELAXED_POSE,
    ...rightHandPose,
  };
  applyBody(c.inst.skeleton, c.inst.bind, c.manifest, DEFAULT_BODY, mergedPose);
  c.inst.root.updateMatrixWorld(true);

  _box.makeEmpty();
  for (const boneName of RIGHT_HAND_BONES) {
    const b = c.inst.boneByHuman.get(boneName);
    if (!b) continue;
    b.getWorldPosition(_v);
    _box.expandByPoint(_v);
  }
  if (_box.isEmpty()) {
    _box.set(new THREE.Vector3(-0.1, 0.7, -0.1), new THREE.Vector3(0.1, 0.9, 0.1));
  } else {
    _box.expandByScalar(0.024);
  }

  const handBone = c.inst.boneByHuman.get('rightHand');
  const middleBone = c.inst.boneByHuman.get('rightMiddleProximal');
  let viewDir = new THREE.Vector3(0.55, 0.25, 0.8);
  let upVec = new THREE.Vector3(0, 1, 0);

  if (handBone) {
    handBone.updateWorldMatrix(true, false);
    const handRot = new THREE.Matrix4().extractRotation(handBone.matrixWorld);
    // In rightHand's rest frame, palm faces roughly +X/+Z and fingers extend along +Y
    viewDir = new THREE.Vector3(0.75, 0.22, 0.62).applyMatrix4(handRot).normalize();
    if (middleBone) {
      const handPos = new THREE.Vector3();
      const midPos = new THREE.Vector3();
      handBone.getWorldPosition(handPos);
      middleBone.getWorldPosition(midPos);
      const fingerAxis = midPos.sub(handPos);
      if (fingerAxis.lengthSq() > 1e-6) {
        upVec = fingerAxis.normalize();
      }
    }
  }

  const target = fitCameraToBox(c.camera, _box, viewDir, upVec, 1, 0.8);
  updateStudioLights(c, target);

  c.renderer.setSize(HAND_THUMB_SIZE, HAND_THUMB_SIZE, false);
  c.renderer.render(c.scene, c.camera);
  return c.renderer.domElement.toDataURL('image/png');
}

type QueueJob = {
  cacheKey: string;
  run: (c: RendererContext) => string;
  resolve: (val: string | null) => void;
};

const queue: QueueJob[] = [];
let draining = false;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

async function drainQueue(): Promise<void> {
  if (draining) return;
  draining = true;
  clearIdleTimer();

  try {
    while (queue.length > 0) {
      const job = queue.shift()!;
      const c = await ensureContext();
      if (!c) {
        job.resolve(null);
        continue;
      }
      try {
        const dataUrl = job.run(c);
        cacheMemory(job.cacheKey, dataUrl);
        void writeIdb(job.cacheKey, dataUrl);
        job.resolve(dataUrl);
      } catch {
        job.resolve(null);
      }
      if (queue.length > 0) {
        await nextFrame();
      }
    }
  } finally {
    draining = false;
    if (ctx) scheduleIdleDispose();
  }
}

function enqueueRender(cacheKey: string, run: (c: RendererContext) => string): Promise<string | null> {
  const mem = memoryCache.get(cacheKey);
  if (mem) return Promise.resolve(mem);

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const p = (async () => {
    const cached = await readIdb(cacheKey);
    if (cached) {
      cacheMemory(cacheKey, cached);
      return cached;
    }

    return new Promise<string | null>((resolve) => {
      queue.push({ cacheKey, run, resolve });
      void drainQueue();
    });
  })().finally(() => {
    inFlight.delete(cacheKey);
  });

  inFlight.set(cacheKey, p);
  return p;
}

/** Synchronous memory-cache lookup for a previously rendered pose or hand thumbnail. */
export function getCachedThumbnail(cacheKey: string): string | null {
  return memoryCache.get(cacheKey) ?? null;
}

/**
 * Lazily renders (or retrieves from memory/IndexedDB cache) a rim-lit 3D cutout PNG data URL
 * for a full-body pose preset (`160×200`). Returns `null` if WebGL is unavailable.
 */
export function requestPoseThumbnail(
  poseId: string,
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset?: Vec3,
): Promise<string | null> {
  const key = `pose:${THUMB_VERSION}:${poseId}`;
  return enqueueRender(key, (c) => renderPoseSync(c, pose, rootOffset));
}

/**
 * Lazily renders (or retrieves from memory/IndexedDB cache) a rim-lit 3D cutout PNG data URL
 * for a hand preset (`144×144`), framed tightly on the right hand. Returns `null` if WebGL is unavailable.
 */
export function requestHandThumbnail(
  handPresetId: string,
  handPose: Partial<Record<HumanBone, Quat>>,
): Promise<string | null> {
  const key = `hand:${THUMB_VERSION}:${handPresetId}`;
  return enqueueRender(key, (c) => renderHandSync(c, handPose));
}
