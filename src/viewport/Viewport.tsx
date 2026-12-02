import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows } from '@react-three/drei';
import {
  dragAnimalHandle,
  getAnimalJointObject,
  getAnimalJointScreenPoints,
  getAnimalVersion,
  toggleAnimalPin,
  useAnimalPins,
} from '../character/AnimalFigure';
import { CharacterFigure } from '../character/CharacterFigure';
import { getJointObject, getJointScreenPoints, getSkeletonVersion } from '../character/Mannequin';
import { computeExportCropRect, hasAnyTransparentPixel, rgbaPixelsToPngBlob } from '../export/quickPng';
import { HIT_RADIUS, createGestureArbiter, type HitTarget, type PointerSample } from '../input/gestureArbiter';
import { useCanvasInput, type IntentHandlers } from '../input/useCanvasInput';
import { needsComposer } from '../look/presets';
import { guardContextLoss, retireRestoredRenderer, watchContextLoss } from '../platform/contextLoss';
import {
  CONTACT_SHADOW_MIN_FRAMES,
  CONTACT_SHADOW_RESOLUTION,
  QUALITY,
  createMotionGate,
  detectDevice,
  isMobileUA,
  pickQuality,
  readRendererName,
  useQuality,
} from '../platform/quality';
import {
  isEffectivelyHidden,
  isEffectivelyLocked,
  setObjectTransform,
  worldMatrix,
  worldPosition,
} from '../doc/objectOps';
import type { AutoRigMarkerId, CameraState, SceneDoc, Vec3 } from '../doc/types';
import { isAnimal, isCharacter } from '../doc/types';
import { aimLightFromHit, updateLight } from '../lighting/lightOps';
import {
  AUTO_RIG_MARKER_META,
  AUTO_RIG_MIRRORED_STEPS,
  AUTO_RIG_STEPS,
  raycastMeshMidpoint,
  resolveMirroredMarkerPlacement,
} from '../rig/autoRig';
import type { HumanBone } from '../rig/humanBones';
import { getAnimalIkConfig } from '../rig/animalIk';
import { getActiveWeightPaintSession } from '../rig/weightPaintSession';
import { useScene } from '../store/sceneStore';
import { attachPropAction, beginLightDragInteraction, endLightDragInteraction } from '../ui/actions';
import { notify } from '../ui/notify';
import { useUi } from '../ui/uiStore';
import { createCameraRig, type CameraRig, type RigCamera } from './cameraRig';
import { computeViewfinderRect, focalLengthToFovDeg } from './cameraMath';
import { EnvironmentBackdrop } from './EnvironmentBackdrop';
import { renderSceneExport } from './exportRenderer';
import { AnimalHandles } from './AnimalHandles';
import { DRAG_GATE_PX, gizmoRingDistance, hitGizmo } from './gizmoMath';
import { HdriEnvironment } from './HdriEnvironment';
import { beginIkHandleDrag, getActivePoleScreenPoint, getIkHandleScreenPoints, ikUi } from './ikDrag';
import { JointHandles } from './JointHandles';
import {
  LookComposer,
  ToneMappingSync,
  computeLookPipelineState,
  renderDirectLookFrame,
  type LookRenderHook,
} from './LookComposer';
import { LookMaterialCache } from './lookMaterials';
import { pickAnimalJoint, pickIkHandle, pickJoint, pickPoleHandle, resolveHit, TIE_PX, type IkHitInfo } from './pickJoint';
import { RotateGizmo, beginGizmoDrag, computeGizmoLayout, gizmoUi, type GizmoDrag } from './RotateGizmo';
import {
  PropGizmo,
  beginPropGizmoDrag,
  computePropGizmoLayout,
  hitPropGizmo,
  propGizmoUi,
  type PropGizmoDrag,
} from './PropGizmo';
import { SceneLights } from './SceneLights';
import {
  SceneObjects,
  getAllSceneBounds,
  getObjectBounds,
  getObjectWorldCenter,
  getSceneObjectsVersion,
  raycastPickableObject,
} from './SceneObjects';
import { ShotCameraHelper } from './ShotCameraHelper';
import { raycastFocusDistance, raycastSceneSurface } from './surfaceRaycast';
import { AutoRigMarkerOverlay, AutoRigPreviewMesh, pickAutoRigMarkerAt } from './AutoRigOverlay';
import { ViewfinderOverlay, pulseFocusReticle } from './ViewfinderOverlay';
import { WeightPaintOverlay, weightPaintCursor } from './WeightPaintOverlay';
import { emitViewportContextMenu, emitViewportMotion, onViewportMotion, runViewportFrame, setViewportBridge } from './viewportBridge';

/** Stage bounding sphere margin for GroundShadows. */
const CHARACTER_RADIUS = 1.45;
const SHADOW_MARGIN = 0.25;
/** Soft, blurred edges (VSM filters and blurs the map) instead of PCF's per-pixel-noisy taps. */
const SHADOW_TYPE = 'variance';

type Size = { width: number; height: number };
type JointTarget = Extract<HitTarget, { kind: 'joint' }>;
type AnyJointTarget = Extract<HitTarget, { kind: 'joint' | 'animalJoint' }>;
type IkTarget = Extract<HitTarget, { kind: 'ikHandle' }>;
type PoleTarget = Extract<HitTarget, { kind: 'poleHandle' }>;

const tmpRaycaster = new THREE.Raycaster();
const tmpNdc = new THREE.Vector2();
const tmpObjMat = new THREE.Matrix4();
const tmpHit = new THREE.Vector3();
const tmpDelta = new THREE.Vector3();
const tmpViewVec = new THREE.Vector3();

/**
 * The joint under (x, y), across visible, unlocked characters (and the active animal). The figure
 * you are working on wins when its joint is within TIE_PX of the nearest one, so two figures
 * standing together never steal each other's taps.
 */
function pickJointNear(
  camera: THREE.Camera,
  size: Size,
  x: number,
  y: number,
  type: PointerSample['type'],
): { target: AnyJointTarget; d: number } | null {
  const { doc, selection, activeObjectId } = useScene.getState();
  const activeId = selection?.objectId ?? activeObjectId ?? doc.order[0];
  let best: { target: AnyJointTarget; d: number } | null = null;
  let bestActive: { target: AnyJointTarget; d: number } | null = null;
  for (const objectId of doc.order) {
    if (isEffectivelyHidden(doc, objectId) || isEffectivelyLocked(doc, objectId)) continue;
    const obj = doc.objects[objectId];
    if (!obj) continue;
    if (obj.kind === 'character') {
      const points = getJointScreenPoints(objectId, camera, size);
      const selBone = selection?.objectId === objectId ? (selection.bone as HumanBone) : null;
      const bone = pickJoint(points, x, y, HIT_RADIUS[type], selBone);
      if (!bone) continue;
      const p = points.find((q) => q.bone === bone)!;
      const d = Math.hypot(p.x - x, p.y - y);
      const cand = { target: { kind: 'joint' as const, bone, objectId }, d };
      if (!best || d < best.d) best = cand;
      if (objectId === activeId && (!bestActive || d < bestActive.d)) bestActive = cand;
    } else if (obj.kind === 'animal' && objectId === activeId) {
      const points = getAnimalJointScreenPoints(objectId, camera, size);
      const bone = pickAnimalJoint(points, x, y, HIT_RADIUS[type]);
      if (!bone) continue;
      const p = points.find((q) => q.bone === bone)!;
      const d = Math.hypot(p.x - x, p.y - y);
      const cand = { target: { kind: 'animalJoint' as const, bone, objectId }, d };
      if (!best || d < best.d) best = cand;
      if (!bestActive || d < bestActive.d) bestActive = cand;
    }
  }
  if (bestActive && (!best || best.d - bestActive.d <= TIE_PX)) return bestActive;
  return best;
}

/** Touch radius (px) for hands while a prop is waiting to be attached: bigger than a normal joint tap. */
export const ATTACH_HAND_RADIUS = 34;

/**
 * The joint a tap at (x, y) attaches the waiting prop to, across EVERY visible, unlocked character
 * (not just the selected one). Hands are checked first with both a generous circle radius and the
 * `L Hand` / `R Hand` pill rect; any other shown joint is the fallback.
 */
function pickAttachTarget(
  camera: THREE.Camera,
  size: Size,
  x: number,
  y: number,
  type: PointerSample['type'],
): { objectId: string; bone: HumanBone } | null {
  const doc = useScene.getState().doc;
  let bestHand: { objectId: string; bone: HumanBone; d: number } | null = null;
  let bestOther: { objectId: string; bone: HumanBone; d: number } | null = null;
  for (const objectId of doc.order) {
    if (isEffectivelyHidden(doc, objectId) || isEffectivelyLocked(doc, objectId)) continue;
    if (doc.objects[objectId]?.kind !== 'character') continue;
    const points = getJointScreenPoints(objectId, camera, size);
    for (const p of points) {
      if (!(p.depth > 0)) continue;
      if (p.bone === 'leftHand' || p.bone === 'rightHand') {
        const dx = x - p.x;
        const dy = y - p.y;
        const d = Math.hypot(dx, dy);
        const hitCircle = d <= ATTACH_HAND_RADIUS;
        const hitPill = dx >= 14 && dx <= 90 && Math.abs(dy) <= 18;
        if (hitCircle || hitPill) {
          const score = hitCircle ? d : Math.hypot(dx - 52, dy);
          if (!bestHand || score < bestHand.d) {
            bestHand = { objectId, bone: p.bone, d: score };
          }
        }
      }
    }
    const other = pickJoint(points, x, y, HIT_RADIUS[type], null);
    if (other && other !== 'leftHand' && other !== 'rightHand') {
      const p = points.find((q) => q.bone === other)!;
      const d = Math.hypot(p.x - x, p.y - y);
      if (!bestOther || d < bestOther.d) bestOther = { objectId, bone: other, d };
    }
  }
  const pick = bestHand ?? bestOther;
  return pick ? { objectId: pick.objectId, bone: pick.bone } : null;
}

function pickJointAt(camera: THREE.Camera, size: Size, x: number, y: number, type: PointerSample['type']): JointTarget | null {
  const hit = pickJointNear(camera, size, x, y, type);
  return hit?.target.kind === 'joint' ? hit.target : null;
}

type AnimalIkTarget = Extract<HitTarget, { kind: 'animalIk' }>;

/** The active animal's IK handle (hips root, paws, wing tips, head, chest, tail tip) under (x, y). */
function pickAnimalIkNear(
  camera: THREE.Camera,
  size: Size,
  x: number,
  y: number,
  type: PointerSample['type'],
): { target: AnimalIkTarget; d: number } | null {
  const { doc, selection, activeObjectId } = useScene.getState();
  const activeId = selection?.objectId ?? activeObjectId ?? doc.order[0];
  if (!activeId || isEffectivelyHidden(doc, activeId) || isEffectivelyLocked(doc, activeId)) return null;
  const obj = doc.objects[activeId];
  if (!obj || !isAnimal(obj)) return null;
  const config = getAnimalIkConfig(obj.species);
  const handleSet = new Set<string>([config.root, ...Object.keys(config.limbs), ...Object.keys(config.aims)]);
  // Aim handles are keyed by name but act on their `handle` bone (e.g. tailTip → tail4).
  for (const aim of Object.values(config.aims)) handleSet.add(aim.handle);
  const points = getAnimalJointScreenPoints(activeId, camera, size).filter((p) => handleSet.has(p.bone));
  const bone = pickAnimalJoint(points, x, y, HIT_RADIUS[type]);
  if (!bone) return null;
  const p = points.find((q) => q.bone === bone)!;
  return { target: { kind: 'animalIk', bone, objectId: activeId }, d: Math.hypot(p.x - x, p.y - y) };
}

/** Maps an IK handle bone (e.g. the tail's last bone) to the key `dragAnimalHandle` solves with. */
function animalDragKey(species: Parameters<typeof getAnimalIkConfig>[0], bone: string): string {
  const config = getAnimalIkConfig(species);
  if (bone === config.root || config.limbs[bone] || config.aims[bone]) return bone;
  for (const [key, aim] of Object.entries(config.aims)) if (aim.handle === bone) return key;
  return bone;
}

function pickIkNear(
  camera: THREE.Camera,
  size: Size,
  x: number,
  y: number,
  type: PointerSample['type'],
): IkHitInfo {
  const { doc, selection, activeObjectId } = useScene.getState();
  const activeId = selection?.objectId ?? activeObjectId ?? doc.order[0];
  const radius = HIT_RADIUS[type];
  let bestHandle: { target: IkTarget; d: number } | null = null;
  let bestPole: { target: PoleTarget; d: number } | null = null;

  for (const objectId of doc.order) {
    if (isEffectivelyHidden(doc, objectId) || isEffectivelyLocked(doc, objectId)) continue;
    if (doc.objects[objectId]?.kind !== 'character') continue;
    // IK effector badges are only drawn (and only pickable) for the figure you are working on.
    if (objectId === activeId) {
      const ikPts = getIkHandleScreenPoints(objectId, camera, size);
      const h = pickIkHandle(ikPts, x, y, radius);
      if (h && (!bestHandle || h.d < bestHandle.d)) {
        bestHandle = { target: { kind: 'ikHandle', effector: h.effector, objectId }, d: h.d };
      }
    }
    const polePt = getActivePoleScreenPoint(objectId, selection, camera, size);
    const pole = pickPoleHandle(polePt, x, y, radius);
    if (pole && (!bestPole || pole.d < bestPole.d)) {
      bestPole = { target: { kind: 'poleHandle', limb: pole.limb, objectId }, d: pole.d };
    }
  }

  return {
    handle: bestHandle?.target ?? null,
    handlePx: bestHandle?.d,
    pole: bestPole?.target ?? null,
    polePx: bestPole?.d,
  };
}

function resolveDragLightId(doc: SceneDoc): string | null {
  const { lights } = doc.lighting;
  const selectedId = useUi.getState().selectedLightId;
  if (selectedId && lights.some((l) => l.id === selectedId)) return selectedId;
  return lights.find((l) => l.enabled)?.id ?? lights[0]?.id ?? null;
}

function getStageCenter(doc: SceneDoc): Vec3 {
  const pts: Vec3[] = [];
  for (const id of doc.order) {
    const o = doc.objects[id];
    if (!o || o.kind === 'group' || isEffectivelyHidden(doc, id) || (o.kind === 'prop' && o.attachment)) continue;
    pts.push(worldPosition(doc, id) ?? [0, 0, 0]);
  }
  if (pts.length === 0) return [0, 1, 0];
  const cx = (Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2;
  const cz = (Math.min(...pts.map((p) => p[2])) + Math.max(...pts.map((p) => p[2]))) / 2;
  return [cx, 1, cz];
}

function getAutoRigPreviewMeshes(scene: THREE.Scene): { root: THREE.Object3D; meshes: THREE.Mesh[] } | null {
  let root: THREE.Object3D | null = null;
  scene.traverse((obj) => {
    if (!root && obj.userData?.autoRigPreviewRoot) {
      root = obj;
    }
  });
  if (!root) return null;
  const meshes: THREE.Mesh[] = [];
  (root as THREE.Object3D).traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
  });
  return { root, meshes };
}

function advanceAutoRigStep(justPlacedId: AutoRigMarkerId): void {
  const ui = useUi.getState();
  const autoRigUi = ui.autoRigUi;
  if (!autoRigUi) return;
  const steps = autoRigUi.mirrorX ? AUTO_RIG_MIRRORED_STEPS : AUTO_RIG_STEPS;
  if (justPlacedId !== autoRigUi.activeMarker) return;
  const curIdx = steps.indexOf(autoRigUi.activeMarker);
  const startIdx = curIdx >= 0 ? curIdx : autoRigUi.stepIndex;
  for (let offset = 1; offset <= steps.length; offset++) {
    const nextIdx = (startIdx + offset) % steps.length;
    const candidate = steps[nextIdx]!;
    if (!autoRigUi.placed[candidate]) {
      ui.updateAutoRigUi({ stepIndex: nextIdx, activeMarker: candidate });
      return;
    }
  }
  const nextIdx = Math.min(startIdx + 1, steps.length - 1);
  ui.updateAutoRigUi({ stepIndex: nextIdx, activeMarker: steps[nextIdx]! });
}

/** What a pointer at (x, y) would act on, in resolveHit's single hit order (taps and drags alike). */
function hitTestAt(
  camera: THREE.Camera,
  size: Size,
  scene: THREE.Scene,
  x: number,
  y: number,
  type: PointerSample['type'],
): HitTarget | null {
  const { doc, selection, poseMode } = useScene.getState();
  const ui = useUi.getState();
  const canvasTool = ui.canvasTool;
  if (canvasTool === 'dragLight') {
    const lightId = resolveDragLightId(doc);
    return lightId ? { kind: 'dragLight', lightId } : null;
  }
  if (canvasTool === 'tapFocus') {
    return null;
  }
  if (canvasTool === 'autorig-markers') {
    const autoRigUi = ui.autoRigUi;
    if (!autoRigUi || autoRigUi.building) return null;
    const markerId = pickAutoRigMarkerAt(x, y, camera, size, autoRigUi.markers);
    if (markerId) return { kind: 'autoRigMarker', markerId };
    if (size.width > 0 && size.height > 0) {
      const preview = getAutoRigPreviewMeshes(scene);
      if (preview && preview.meshes.length > 0) {
        camera.updateMatrixWorld();
        tmpNdc.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1);
        tmpRaycaster.setFromCamera(tmpNdc, camera);
        if (tmpRaycaster.intersectObjects(preview.meshes, false).length > 0) {
          return { kind: 'autoRigMarker', markerId: autoRigUi.activeMarker };
        }
      }
    }
    return null;
  }
  if (canvasTool === 'weight-paint') {
    const weightPaintUi = ui.weightPaintUi;
    const session = getActiveWeightPaintSession();
    if (!session || !weightPaintUi) return null;
    const allowPaint = type === 'pen' || type === 'mouse' || Boolean(weightPaintUi.fingerPaint);
    if (!allowPaint) return null;
    if (size.width <= 0 || size.height <= 0) return null;
    camera.updateMatrixWorld();
    tmpNdc.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1);
    tmpRaycaster.setFromCamera(tmpNdc, camera);
    if (tmpRaycaster.intersectObject(session.skinnedMesh, false).length > 0) {
      return { kind: 'weightPaint', objectId: session.objectId };
    }
    return null;
  }

  if (ui.attachingPropId) {
    const pick = pickAttachTarget(camera, size, x, y, type);
    return pick ? { kind: 'joint', objectId: pick.objectId, bone: pick.bone } : null;
  }

  const layout = computeGizmoLayout(camera, size);
  const gizmo = layout ? hitGizmo(layout, x, y) : null;
  const propLayout = computePropGizmoLayout(camera, size);
  const propHit = propLayout ? hitPropGizmo(propLayout, x, y) : null;
  if (propHit) return { kind: 'propGizmo', handle: propHit };
  const joint = pickJointNear(camera, size, x, y, type);
  const ik = poseMode === 'ik' ? pickIkNear(camera, size, x, y, type) : undefined;
  const near =
    layout && gizmo && gizmo !== 'free'
      ? { ringPx: gizmoRingDistance(layout, x, y, gizmo), jointPx: joint?.d ?? Infinity }
      : joint
        ? { ringPx: Infinity, jointPx: joint.d }
        : undefined;

  // Drag IK on the active animal: its handle dots win like a human's effector badges do, except a
  // different joint that is strictly nearer the pointer, or a gizmo ring nearer than the handle.
  const animalIk = poseMode === 'ik' && !ui.attachingPropId ? pickAnimalIkNear(camera, size, x, y, type) : null;
  if (animalIk) {
    const isSelectedHandle =
      selection?.objectId === animalIk.target.objectId && selection.bone === animalIk.target.bone;
    const jointBeats =
      joint?.target.kind === 'animalJoint' &&
      joint.target.bone !== animalIk.target.bone &&
      joint.d < animalIk.d;
    if (isSelectedHandle && !jointBeats) return animalIk.target;
    const ringPx = near?.ringPx ?? Infinity;
    if (gizmo && gizmo !== 'free' && animalIk.d >= ringPx) {
      if (joint && jointBeats && joint.d < ringPx) return joint.target;
      return { kind: 'gizmo', axis: gizmo };
    }
    if (jointBeats && joint) return joint.target;
    return animalIk.target;
  }

  const handleHit = resolveHit(gizmo, joint?.target ?? null, selection, near, ik);
  if (handleHit) return handleHit;

  if (size.width <= 0 || size.height <= 0) return null;
  const ndcX = (x / size.width) * 2 - 1;
  const ndcY = -(y / size.height) * 2 + 1;
  const hitObjectId = raycastPickableObject(ndcX, ndcY, camera, doc);
  const objectHit = hitObjectId ? ({ kind: 'object', objectId: hitObjectId } as const) : null;
  return resolveHit(gizmo, null, selection, near, ik, objectHit);
}

function intersectGroundPlane(
  px: number,
  py: number,
  plane: THREE.Plane,
  camera: THREE.Camera,
  size: Size,
  out: THREE.Vector3,
): boolean {
  if (size.width <= 0 || size.height <= 0) return false;
  camera.updateMatrixWorld();
  tmpNdc.set((px / size.width) * 2 - 1, -(py / size.height) * 2 + 1);
  tmpRaycaster.setFromCamera(tmpNdc, camera);
  return tmpRaycaster.ray.intersectPlane(plane, out) !== null;
}

function sameCamera(
  a: Pick<CameraState, 'position' | 'target' | 'focalLengthMm' | 'orthoHeight'>,
  b: Pick<CameraState, 'position' | 'target' | 'focalLengthMm' | 'orthoHeight'>,
  eps = 1e-5,
) {
  const close = (u: readonly number[], v: readonly number[]) => u.every((x, i) => Math.abs(x - v[i]!) < eps);
  return (
    close(a.position, b.position) &&
    close(a.target, b.target) &&
    Math.abs(a.focalLengthMm - b.focalLengthMm) < eps &&
    Math.abs(a.orthoHeight - b.orthoHeight) < eps
  );
}

type ActiveDrag =
  | { kind: 'gizmo'; drag: GizmoDrag }
  | { kind: 'propGizmo'; drag: PropGizmoDrag }
  | { kind: 'ik'; move(px: [number, number]): void; label: string }
  | { kind: 'object'; move(x: number, y: number): void; label: string }
  | { kind: 'dragLight'; lightId: string }
  | { kind: 'autoRigMarker'; markerId: AutoRigMarkerId; wasPlaced: boolean }
  | { kind: 'weightPaint'; objectId: string };

function createOrthoCamera(): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -50, 200);
  // Prevent R3F's updateCamera() from overwriting left/right/top/bottom to ±size/2 on DPR or resize changes.
  (cam as THREE.OrthographicCamera & { manual?: boolean }).manual = true;
  return cam;
}

/** Owns the camera rig, the gesture arbiter and the canvas input wiring. */
function Controller({ lookRenderHookRef }: { lookRenderHookRef: MutableRefObject<LookRenderHook | null> }) {
  const canvas = useThree((s) => s.gl.domElement);
  const size = useThree((s) => s.size);
  const get = useThree((s) => s.get);
  const set = useThree((s) => s.set);
  const perspCamRef = useRef<THREE.PerspectiveCamera | null>(null);
  const orthoCamRef = useRef<THREE.OrthographicCamera | null>(null);
  const [rig, setRig] = useState<CameraRig | null>(null);
  /** The doc camera this rig last wrote or applied; anything else came from outside (load, reset). */
  const synced = useRef<CameraState | null>(null);
  /** The handle drag in progress (gizmo or IK/pole target). */
  const drag = useRef<ActiveDrag | null>(null);
  const pendingLightAimRef = useRef<{ lightId: string; x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const currentCam = get().camera;
    if (!perspCamRef.current && (currentCam as THREE.PerspectiveCamera).isPerspectiveCamera) {
      perspCamRef.current = currentCam as THREE.PerspectiveCamera;
    }
    const cam = useScene.getState().doc.camera;
    let startCam: RigCamera = perspCamRef.current ?? (currentCam as THREE.PerspectiveCamera);
    if (cam.projection === 'orthographic') {
      if (!orthoCamRef.current) {
        orthoCamRef.current = createOrthoCamera();
      }
      startCam = orthoCamRef.current;
      set({ camera: startCam });
    }
    const r = createCameraRig(startCam, () => get().size);
    r.setViewportSize(get().size.width, get().size.height);
    r.setState(cam);
    synced.current = cam;
    setRig(r);
    return () => {
      r.dispose();
      setRig((cur) => (cur === r ? null : cur));
    };
  }, [get, set]);

  // The canvas going away (context-loss remount, unmount) must not leave a drag's edit open.
  useEffect(
    () => () => {
      if (!drag.current) return;
      const wasDragLight = drag.current.kind === 'dragLight';
      drag.current = null;
      pendingLightAimRef.current = null;
      gizmoUi.active = null;
      ikUi.active = null;
      propGizmoUi.active = null;
      if (wasDragLight) endLightDragInteraction();
      useScene.getState().cancelEdit();
    },
    [],
  );

  useEffect(() => {
    rig?.setViewportSize(size.width, size.height);
  }, [rig, size.width, size.height]);

  const docCamera = useScene((s) => s.doc.camera);
  const cameraMode = useUi((s) => s.cameraMode);

  useEffect(() => {
    rig?.setFocalLength(docCamera.focalLengthMm);
  }, [rig, docCamera.focalLengthMm]);

  useEffect(() => {
    if (!rig) return;
    if (rig.getProjection() === docCamera.projection) return;
    let nextCam: RigCamera;
    if (docCamera.projection === 'orthographic') {
      if (!orthoCamRef.current) {
        orthoCamRef.current = createOrthoCamera();
      }
      nextCam = orthoCamRef.current;
    } else {
      nextCam = perspCamRef.current!;
    }
    set({ camera: nextCam });
    rig.setProjection(docCamera.projection, nextCam, {
      orthoHeight: cameraMode === 'free' ? undefined : docCamera.orthoHeight,
      focalLengthMm: docCamera.focalLengthMm,
    });
    if (useUi.getState().cameraMode === 'shot') {
      synced.current = docCamera;
    }
  }, [rig, docCamera.projection, docCamera.orthoHeight, docCamera.focalLengthMm, docCamera, set]);

  useEffect(() => {
    if (!rig || cameraMode !== 'shot') return;
    if (rig.getProjection() === 'orthographic' && Math.abs(rig.getOrthoHeight() - docCamera.orthoHeight) > 1e-4) {
      rig.setOrthoHeight(docCamera.orthoHeight);
    }
  }, [rig, cameraMode, docCamera.orthoHeight]);

  const prevCameraMode = useRef(cameraMode);
  useEffect(() => {
    if (!rig) return;
    const prev = prevCameraMode.current;
    prevCameraMode.current = cameraMode;
    if (prev === cameraMode) return;

    const cam = useScene.getState().doc.camera;
    if (cameraMode === 'free') {
      let free = useUi.getState().freeCamera;
      if (!free) {
        free = {
          position: [...cam.position],
          target: [...cam.target],
          orthoHeight: cam.orthoHeight,
        };
        useUi.getState().setFreeCamera(free);
      }
      rig.setState({
        position: free.position,
        target: free.target,
        orthoHeight: free.orthoHeight,
        focalLengthMm: cam.focalLengthMm,
      });
    } else {
      rig.setState(cam);
      synced.current = cam;
    }
  }, [rig, cameraMode]);

  useEffect(() => {
    if (!rig || cameraMode !== 'shot') return;
    if (docCamera !== synced.current) {
      if (!sameCamera(rig.getState(), docCamera)) {
        rig.setState(docCamera);
      }
      synced.current = docCamera;
    }
  }, [rig, docCamera, cameraMode]);

  useFrame((state, delta) => {
    if (pendingLightAimRef.current) {
      const pending = pendingLightAimRef.current;
      pendingLightAimRef.current = null;
      aimLightAt(pending.lightId, pending.x, pending.y);
    }
    rig?.update(delta);
    runViewportFrame(state.camera, state.size);
  });

  // Pure state machine: safe to build during render.
  const arbiter = useMemo(
    () => createGestureArbiter((x, y, type) => hitTestAt(get().camera, get().size, get().scene, x, y, type)),
    [get],
  );

  /** Persist the settled view (no history entry) if it changed. */
  const saveCamera = useCallback(() => {
    if (!rig) return;
    const next = rig.getState();
    if (useUi.getState().cameraMode === 'free') {
      useUi.getState().setFreeCamera({
        position: next.position,
        target: next.target,
        orthoHeight: next.orthoHeight,
      });
      return;
    }
    if (synced.current && sameCamera(next, synced.current)) return;
    useScene.getState().setCamera(next);
    synced.current = useScene.getState().doc.camera;
  }, [rig]);

  const aimLightAt = useCallback(
    (lightId: string, x: number, y: number) => {
      const { camera, size: curSize, scene } = get();
      if (curSize.width <= 0 || curSize.height <= 0) return;
      const ndcX = (x / curSize.width) * 2 - 1;
      const ndcY = -(y / curSize.height) * 2 + 1;
      const doc = useScene.getState().doc;
      const light = doc.lighting.lights.find((l) => l.id === lightId);
      if (!light) return;
      const hit = raycastSceneSurface(ndcX, ndcY, camera, scene, getStageCenter(doc), 1.1);
      if (!hit) return;
      const camPos: Vec3 = [camera.position.x, camera.position.y, camera.position.z];
      const { azimuthDeg, elevationDeg } = aimLightFromHit(light, hit.point, hit.normal, camPos);
      useScene.getState().edit((d) => {
        updateLight(d, lightId, { azimuthDeg, elevationDeg });
      });
    },
    [get],
  );

  const placeAutoRigMarkerAt = useCallback(
    (markerId: AutoRigMarkerId, x: number, y: number) => {
      const ui = useUi.getState();
      const autoRigUi = ui.autoRigUi;
      if (!autoRigUi) return;
      const { camera, size: curSize, scene } = get();
      if (curSize.width <= 0 || curSize.height <= 0) return;

      camera.updateMatrixWorld();
      tmpNdc.set((x / curSize.width) * 2 - 1, -(y / curSize.height) * 2 + 1);
      tmpRaycaster.setFromCamera(tmpNdc, camera);

      const preview = getAutoRigPreviewMeshes(scene);
      let hitPos: Vec3 | null = null;
      if (preview && preview.meshes.length > 0) {
        preview.root.updateWorldMatrix(true, true);
        const rootWorldInv = tmpObjMat.copy(preview.root.matrixWorld).invert();
        hitPos = raycastMeshMidpoint(
          tmpRaycaster,
          preview.meshes,
          rootWorldInv,
          AUTO_RIG_MARKER_META[markerId].thicknessCap,
        );
      }

      if (!hitPos) {
        const cur = autoRigUi.markers[markerId];
        const curVec = new THREE.Vector3(cur[0], cur[1], cur[2]);
        if (preview) curVec.applyMatrix4(preview.root.matrixWorld);
        const camDir = new THREE.Vector3();
        camera.getWorldDirection(camDir);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, curVec);
        const planeHit = new THREE.Vector3();
        if (tmpRaycaster.ray.intersectPlane(plane, planeHit)) {
          if (preview) {
            const rootWorldInv = tmpObjMat.copy(preview.root.matrixWorld).invert();
            planeHit.applyMatrix4(rootWorldInv);
          }
          hitPos = [planeHit.x, planeHit.y, planeHit.z];
        }
      }

      if (!hitPos) return;
      const nextMarkers = resolveMirroredMarkerPlacement(
        markerId,
        hitPos,
        autoRigUi.mirrorX,
        autoRigUi.markers,
      );
      const nextPlaced = { ...autoRigUi.placed, [markerId]: true };
      const mirrorId = AUTO_RIG_MARKER_META[markerId].mirror;
      if (autoRigUi.mirrorX && mirrorId) {
        nextPlaced[mirrorId] = true;
      }
      ui.updateAutoRigUi({
        markers: nextMarkers,
        placed: nextPlaced,
        activeMarker: markerId,
      });
    },
    [get],
  );

  const dabWeightPaintAt = useCallback(
    (x: number, y: number, pressure: number, pointerType: string) => {
      const session = getActiveWeightPaintSession();
      if (!session) return;
      const { camera, size: curSize } = get();
      if (curSize.width <= 0 || curSize.height <= 0) return;
      camera.updateMatrixWorld();
      tmpNdc.set((x / curSize.width) * 2 - 1, -(y / curSize.height) * 2 + 1);
      tmpRaycaster.setFromCamera(tmpNdc, camera);
      const hits = tmpRaycaster.intersectObject(session.skinnedMesh, false);
      if (hits.length === 0) {
        weightPaintCursor.visible = false;
        return;
      }
      const hit = hits[0]!;
      tmpViewVec.copy(hit.point).applyMatrix4(camera.matrixWorldInverse);
      weightPaintCursor.visible = true;
      weightPaintCursor.screenX = x;
      weightPaintCursor.screenY = y;
      weightPaintCursor.depth = -tmpViewVec.z;
      session.dab(hit.point, hit.faceIndex ?? undefined, pressure, pointerType);
    },
    [get],
  );

  const endDrag = () => {
    drag.current = null;
    gizmoUi.active = null;
    ikUi.active = null;
    propGizmoUi.active = null;
  };
  const startDrag: IntentHandlers['handleDragStart'] = (i) => {
    emitViewportMotion(true);
    const s = useScene.getState();
    if (i.target.kind === 'joint' || i.target.kind === 'animalJoint') {
      if (useUi.getState().attachingPropId) return;
      // Grabbing a joint selects it (and brings up its gizmo); it doesn't rotate anything itself.
      s.select({ objectId: i.target.objectId, bone: i.target.bone });
      return;
    }
    if (i.target.kind === 'animalIk') {
      const { objectId, bone } = i.target;
      const animal = s.doc.objects[objectId];
      if (!animal || !isAnimal(animal) || isEffectivelyLocked(s.doc, objectId)) return;
      s.select({ objectId, bone });
      const joint = getAnimalJointObject(objectId, bone);
      if (!joint) return;
      const { camera, size } = get();
      if (size.width <= 0 || size.height <= 0) return;
      const species = animal.species;
      const config = getAnimalIkConfig(species);
      const dragKey = animalDragKey(species, bone);
      const isFloorEffector = config.floorEffectors.includes(bone);

      camera.updateMatrixWorld();
      const startWorld = joint.getWorldPosition(new THREE.Vector3());
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        camera.getWorldDirection(new THREE.Vector3()),
        startWorld,
      );
      const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const startHit = new THREE.Vector3();
      if (!intersectGroundPlane(i.x, i.y, plane, camera, size, startHit)) return;
      const curHit = new THREE.Vector3();
      const floorHit = new THREE.Vector3();
      const target = new THREE.Vector3();
      const startPx: [number, number] = [i.x, i.y];
      let open = false;

      drag.current = {
        kind: 'ik',
        label: `Move ${bone}`,
        move: ([px, py]) => {
          if (!open) {
            if (Math.hypot(px - startPx[0], py - startPx[1]) <= DRAG_GATE_PX) return;
            open = true;
          }
          const cur = get();
          if (!intersectGroundPlane(px, py, plane, cur.camera, cur.size, curHit)) return;
          target.copy(startWorld).add(curHit).sub(startHit);
          const posing = useScene.getState().doc.posing;
          // A paw dragged below the floor slides along it instead: the pointer ray meets y = 0 exactly
          // where the camera-plane target crosses it, so the hand-over is seamless.
          if (isFloorEffector && posing.groundContact && target.y < 0) {
            if (intersectGroundPlane(px, py, floorPlane, cur.camera, cur.size, floorHit)) {
              target.copy(floorHit);
            }
          }
          dragAnimalHandle(objectId, dragKey, [target.x, target.y, target.z], {
            groundContact: posing.groundContact,
            jointLimits: posing.jointLimits,
          });
          // A pinned paw follows the drag: its lock moves to where it was dropped.
          if (useAnimalPins.getState().pins[objectId]?.[bone]) {
            const live = getAnimalJointObject(objectId, bone);
            if (live) {
              const p = live.getWorldPosition(tmpHit);
              useAnimalPins.getState().pin(objectId, bone, [p.x, p.y, p.z]);
            }
          }
        },
      };
      // An empty transaction records nothing, so a zero-movement drag leaves no history.
      s.beginEdit();
      return;
    }
    if (i.target.kind === 'object') {
      const obj = s.doc.objects[i.target.objectId];
      s.select(null);
      s.setActiveObject(i.target.objectId);
      if (!obj || isEffectivelyLocked(s.doc, obj.id)) return;
      if (obj.kind === 'prop' && obj.attachment) return;
      const wm = worldMatrix(s.doc, obj.id, tmpObjMat);
      if (!wm) return;
      const startY = wm.elements[13]!;
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -startY);
      const startHit = new THREE.Vector3();
      if (!intersectGroundPlane(i.x, i.y, plane, get().camera, get().size, startHit)) return;
      const startLocalPos: Vec3 = [obj.position[0], obj.position[1], obj.position[2]];
      let invParentLinear: THREE.Matrix3 | null = null;
      if (obj.parentId) {
        const pm = worldMatrix(s.doc, obj.parentId, new THREE.Matrix4());
        if (pm) invParentLinear = new THREE.Matrix3().setFromMatrix4(pm.invert());
      }
      const objId = obj.id;
      const label = `Move ${obj.name}`;
      drag.current = {
        kind: 'object',
        label,
        move: (cx, cy) => {
          if (!intersectGroundPlane(cx, cy, plane, get().camera, get().size, tmpHit)) return;
          tmpDelta.copy(tmpHit).sub(startHit);
          if (invParentLinear) tmpDelta.applyMatrix3(invParentLinear);
          const nextPos: Vec3 = [
            Number((startLocalPos[0] + tmpDelta.x).toFixed(4)),
            Number((startLocalPos[1] + tmpDelta.y).toFixed(4)),
            Number((startLocalPos[2] + tmpDelta.z).toFixed(4)),
          ];
          useScene.getState().edit((d) => {
            setObjectTransform(d, objId, { position: nextPos });
          });
        },
      };
      s.beginEdit();
      return;
    }
    if (i.target.kind === 'ikHandle' || i.target.kind === 'poleHandle') {
      if (useUi.getState().attachingPropId && i.target.kind === 'ikHandle') {
        return;
      }
      if (i.target.kind === 'ikHandle') {
        s.select({ objectId: i.target.objectId, bone: i.target.effector });
      }
      const ik = beginIkHandleDrag(i.target.objectId, i.target, [i.x, i.y], get().camera, get().size);
      if (!ik) return;
      drag.current = { kind: 'ik', ...ik };
      ikUi.active = i.target;
      s.beginEdit();
      return;
    }
    if (i.target.kind === 'dragLight') {
      drag.current = { kind: 'dragLight', lightId: i.target.lightId };
      pendingLightAimRef.current = null;
      beginLightDragInteraction();
      s.beginEdit();
      aimLightAt(i.target.lightId, i.x, i.y);
      return;
    }
    if (i.target.kind === 'autoRigMarker') {
      const markerId = i.target.markerId as AutoRigMarkerId;
      const wasPlaced = Boolean(useUi.getState().autoRigUi?.placed[markerId]);
      drag.current = { kind: 'autoRigMarker', markerId, wasPlaced };
      placeAutoRigMarkerAt(markerId, i.x, i.y);
      return;
    }
    if (i.target.kind === 'weightPaint') {
      const session = getActiveWeightPaintSession();
      if (!session) return;
      drag.current = { kind: 'weightPaint', objectId: i.target.objectId };
      session.beginStroke();
      dabWeightPaintAt(i.x, i.y, i.pressure ?? 0.65, i.pointerType ?? 'mouse');
      const snap = session.getSnapshot();
      useUi.getState().updateWeightPaintUi({
        canUndo: snap.canUndo,
        canRedo: snap.canRedo,
      });
      return;
    }
    if (i.target.kind === 'propGizmo') {
      const d = beginPropGizmoDrag(i.target.handle, i.x, i.y, get().camera, get().size);
      if (!d) return;
      drag.current = { kind: 'propGizmo', drag: d };
      propGizmoUi.active = i.target.handle;
      // An empty transaction records nothing, so a zero-movement drag leaves no history.
      s.beginEdit();
      return;
    }
    const d = beginGizmoDrag(i.target.axis, i.x, i.y, get().camera, get().size);
    if (!d) return;
    drag.current = { kind: 'gizmo', drag: d };
    gizmoUi.active = d.axis;
    // An empty transaction records nothing, so a zero-movement drag leaves no history.
    s.beginEdit();
  };

  const handlers: IntentHandlers = {
    orbit: (i) => {
      emitViewportMotion(true);
      rig?.orbit(i.dx, i.dy);
    },
    panZoom: (i) => {
      emitViewportMotion(true);
      rig?.panZoom(i.dx, i.dy, i.scale);
    },
    wheelZoom: (i) => {
      emitViewportMotion(true);
      rig?.wheelZoom(i.delta);
    },
    tap: (i) => {
      const { camera, size, scene } = get();
      const ui = useUi.getState();
      if (ui.canvasTool === 'tapFocus') {
        if (size.width <= 0 || size.height <= 0) return;
        const ndcX = (i.x / size.width) * 2 - 1;
        const ndcY = -(i.y / size.height) * 2 + 1;
        const activeTarget = rig ? rig.getState().target : useScene.getState().doc.camera.target;
        const res = raycastFocusDistance(ndcX, ndcY, camera, scene, activeTarget);
        const dist = Math.round(res.distance * 100) / 100;
        useScene.getState().edit((d) => {
          d.camera.dof.focusDistance = dist;
          d.camera.dof.enabled = true;
        });
        pulseFocusReticle(i.x, i.y);
        notify(`Focused at ${res.distance.toFixed(1)} m`);
        ui.setCanvasTool('pose');
        return;
      }

      if (ui.canvasTool === 'autorig-markers') {
        if (i.type === 'touch') {
          const hit = hitTestAt(camera, size, scene, i.x, i.y, i.type);
          if (hit?.kind === 'autoRigMarker') {
            const markerId = hit.markerId as AutoRigMarkerId;
            const wasPlaced = Boolean(useUi.getState().autoRigUi?.placed[markerId]);
            placeAutoRigMarkerAt(markerId, i.x, i.y);
            if (!wasPlaced) advanceAutoRigStep(markerId);
          }
        }
        return;
      }
      if (ui.canvasTool === 'weight-paint') {
        return;
      }

      // Same hit order as drags: a tap on a ring (or the selected joint's disc) keeps the
      // selection, a joint/ikHandle selects it (or completes attach-to-joint mode), empty space clears it.
      // Attach mode: ANY visible figure's hand wins first (generous radius), then any other joint,
      // before the prop gizmo, prop selection or orbit get a say.
      const attachingPropId = ui.attachingPropId;
      if (attachingPropId) {
        const pick = pickAttachTarget(camera, size, i.x, i.y, i.type);
        if (pick && attachPropAction(attachingPropId, pick.objectId, pick.bone, { snapToGrip: true })) {
          return;
        }
      }
      const hit = hitTestAt(camera, size, scene, i.x, i.y, i.type);
      if (hit?.kind === 'dragLight') {
        aimLightAt(hit.lightId, i.x, i.y);
        return;
      }
      if (attachingPropId && (hit?.kind === 'joint' || hit?.kind === 'ikHandle')) {
        const targetBone = hit.kind === 'joint' ? hit.bone : hit.effector;
        if (
          isCharacter(useScene.getState().doc.objects[hit.objectId]) &&
          attachPropAction(attachingPropId, hit.objectId, targetBone as HumanBone, { snapToGrip: true })
        ) {
          return;
        }
      }
      if (hit?.kind === 'joint' || hit?.kind === 'animalJoint' || hit?.kind === 'animalIk') {
        useScene.getState().select({ objectId: hit.objectId, bone: hit.bone });
      } else if (hit?.kind === 'ikHandle') {
        useScene.getState().select({ objectId: hit.objectId, bone: hit.effector });
      } else if (hit?.kind === 'object') {
        useScene.getState().select(null);
        useScene.getState().setActiveObject(hit.objectId);
      } else if (!hit) {
        useScene.getState().select(null);
      }
    },
    handleDragStart: startDrag,
    handleDrag: (i) => {
      const d = drag.current;
      if (!d) return;
      if (d.kind === 'dragLight') {
        pendingLightAimRef.current = { lightId: d.lightId, x: i.x, y: i.y };
        emitViewportMotion(true);
        return;
      }
      if (d.kind === 'autoRigMarker') {
        placeAutoRigMarkerAt(d.markerId, i.x, i.y);
        emitViewportMotion(true);
        return;
      }
      if (d.kind === 'weightPaint') {
        dabWeightPaintAt(i.x, i.y, i.pressure ?? 0.65, i.pointerType ?? 'mouse');
        emitViewportMotion(true);
        return;
      }
      if (d.kind === 'object') {
        d.move(i.x, i.y);
        emitViewportMotion(true);
        return;
      }
      if (d.kind === 'ik') {
        d.move([i.x, i.y]);
        emitViewportMotion(true);
        return;
      }
      if (d.kind === 'propGizmo') {
        const patch = d.drag.update(i.x, i.y);
        if (!patch) return;
        useScene.getState().edit((doc) => {
          setObjectTransform(doc, d.drag.objectId, patch);
        });
        emitViewportMotion(true);
        return;
      }
      const q = d.drag.update(i.x, i.y);
      // No patch until the joint has actually turned.
      if (!q) return;
      useScene.getState().edit((doc) => {
        const o = doc.objects[d.drag.objectId];
        if (o?.kind === 'character') o.pose[d.drag.bone as HumanBone] = q;
        else if (o?.kind === 'animal') o.pose[d.drag.bone] = q;
      });
    },
    handleDragEnd: () => {
      const d = drag.current;
      if (!d) return;
      endDrag();
      if (d.kind === 'dragLight') {
        if (pendingLightAimRef.current) {
          const pending = pendingLightAimRef.current;
          pendingLightAimRef.current = null;
          aimLightAt(pending.lightId, pending.x, pending.y);
        }
        endLightDragInteraction();
      }
      if (d.kind === 'autoRigMarker') {
        if (!d.wasPlaced) {
          advanceAutoRigStep(d.markerId);
        }
        return;
      }
      if (d.kind === 'weightPaint') {
        const session = getActiveWeightPaintSession();
        if (session) {
          session.endStroke();
          const snap = session.getSnapshot();
          useUi.getState().updateWeightPaintUi({
            canUndo: snap.canUndo,
            canRedo: snap.canRedo,
          });
        }
        weightPaintCursor.visible = false;
        return;
      }
      const label =
        d.kind === 'ik' || d.kind === 'object'
          ? d.label
          : d.kind === 'propGizmo'
            ? d.drag.handle.startsWith('rot-')
              ? 'Rotate prop'
              : 'Move prop'
            : d.kind === 'dragLight'
              ? 'Drag to light'
              : `Rotate ${d.drag.bone}`;
      useScene.getState().commitEdit(label);
    },
    handleDragCancel: () => {
      const d = drag.current;
      if (!d) return;
      endDrag();
      if (d.kind === 'dragLight') {
        pendingLightAimRef.current = null;
        endLightDragInteraction();
      }
      if (d.kind === 'autoRigMarker') return;
      if (d.kind === 'weightPaint') {
        const session = getActiveWeightPaintSession();
        if (session) {
          session.endStroke();
          const snap = session.getSnapshot();
          useUi.getState().updateWeightPaintUi({
            canUndo: snap.canUndo,
            canRedo: snap.canRedo,
          });
        }
        weightPaintCursor.visible = false;
        return;
      }
      useScene.getState().cancelEdit();
    },
    undo: () => {
      if (useUi.getState().canvasTool === 'weight-paint') {
        const session = getActiveWeightPaintSession();
        if (session) {
          session.undo();
          const snap = session.getSnapshot();
          useUi.getState().updateWeightPaintUi({
            canUndo: snap.canUndo,
            canRedo: snap.canRedo,
          });
          return;
        }
      }
      useScene.getState().undo();
    },
    redo: () => {
      if (useUi.getState().canvasTool === 'weight-paint') {
        const session = getActiveWeightPaintSession();
        if (session) {
          session.redo();
          const snap = session.getSnapshot();
          useUi.getState().updateWeightPaintUi({
            canUndo: snap.canUndo,
            canRedo: snap.canRedo,
          });
          return;
        }
      }
      useScene.getState().redo();
    },
    // The UI resolves the joint and opens the menu (AppShell).
    contextMenu: (i) => {
      // Long-press / right-click on an animal paw, foot or hoof pins or unpins it (no menu there).
      const { camera, size, scene } = get();
      const hit = hitTestAt(camera, size, scene, i.x, i.y, i.type);
      if (hit?.kind === 'animalIk' || hit?.kind === 'animalJoint') {
        const animal = useScene.getState().doc.objects[hit.objectId];
        if (animal && isAnimal(animal) && getAnimalIkConfig(animal.species).pinEffectors.includes(hit.bone)) {
          useScene.getState().select({ objectId: hit.objectId, bone: hit.bone });
          toggleAnimalPin(hit.objectId, hit.bone);
          const pinned = Boolean(useAnimalPins.getState().pins[hit.objectId]?.[hit.bone]);
          notify(pinned ? `Pinned ${hit.bone}` : `Unpinned ${hit.bone}`);
          return;
        }
      }
      emitViewportContextMenu({ x: i.x, y: i.y, type: i.type });
    },
    gestureEnd: () => {
      saveCamera();
      emitViewportMotion(false);
    },
  };
  useCanvasInput(canvas, arbiter, handlers);

  // Hover highlight for pointers that hover (Apple Pencil hover, mouse): no button down.
  useEffect(() => {
    const onHover = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (e.buttons !== 0) return;
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const pType = e.pointerType === 'pen' ? 'pen' : 'mouse';
      const { camera, size, scene } = get();
      if (useUi.getState().canvasTool === 'weight-paint') {
        gizmoUi.hover = null;
        ikUi.hover = null;
        propGizmoUi.hover = null;
        const session = getActiveWeightPaintSession();
        if (session && size.width > 0 && size.height > 0) {
          camera.updateMatrixWorld();
          tmpNdc.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1);
          tmpRaycaster.setFromCamera(tmpNdc, camera);
          const hits = tmpRaycaster.intersectObject(session.skinnedMesh, false);
          if (hits.length > 0) {
            tmpViewVec.copy(hits[0]!.point).applyMatrix4(camera.matrixWorldInverse);
            weightPaintCursor.visible = true;
            weightPaintCursor.screenX = x;
            weightPaintCursor.screenY = y;
            weightPaintCursor.depth = -tmpViewVec.z;
          } else {
            weightPaintCursor.visible = false;
          }
        } else {
          weightPaintCursor.visible = false;
        }
        return;
      }
      weightPaintCursor.visible = false;
      const hit = hitTestAt(camera, size, scene, x, y, pType);
      gizmoUi.hover = hit?.kind === 'gizmo' ? hit.axis : null;
      ikUi.hover = hit?.kind === 'ikHandle' || hit?.kind === 'poleHandle' ? hit : null;
      propGizmoUi.hover = hit?.kind === 'propGizmo' ? hit.handle : null;
    };
    const onLeave = () => {
      gizmoUi.hover = null;
      ikUi.hover = null;
      propGizmoUi.hover = null;
      weightPaintCursor.visible = false;
    };
    canvas.addEventListener('pointermove', onHover);
    canvas.addEventListener('pointerleave', onLeave);
    return () => {
      canvas.removeEventListener('pointermove', onHover);
      canvas.removeEventListener('pointerleave', onLeave);
      gizmoUi.hover = null;
      ikUi.hover = null;
      propGizmoUi.hover = null;
      weightPaintCursor.visible = false;
    };
  }, [canvas, get]);

  useEffect(() => {
    setViewportBridge({
      getCamera: () => get().camera,
      getSize: () => get().size,
      getRect: () => canvas.getBoundingClientRect(),
      getViewfinderRect: () => computeViewfinderRect(get().size, useScene.getState().doc.camera.frame),
      pickJointAt: (x, y, type) => pickJointAt(get().camera, get().size, x, y, type),
      // Frames the selected joint's object, or the active object.
      frame: () => {
        if (!rig) return false;
        const { selection, activeObjectId, doc } = useScene.getState();
        const id = selection?.objectId ?? activeObjectId ?? doc.order[0];
        if (!id) return false;
        const box = new THREE.Box3();
        if (!getObjectBounds(doc, id, box)) return false;
        rig.frame(box);
        // Save once the transition target is set; frame() works on end values.
        saveCamera();
        return true;
      },
      frameAll: () => {
        if (!rig) return false;
        const { doc } = useScene.getState();
        const box = getAllSceneBounds(doc);
        if (!box) return false;
        rig.frame(box);
        saveCamera();
        return true;
      },
      getObjectScreenPoint: (objectId) => {
        const center = getObjectWorldCenter(objectId);
        if (!center) return null;
        const { camera, size } = get();
        if (size.width <= 0 || size.height <= 0) return null;
        camera.updateMatrixWorld();
        tmpViewVec.copy(center).applyMatrix4(camera.matrixWorldInverse);
        if (!(-tmpViewVec.z > 0)) return null;
        center.project(camera);
        return {
          x: ((center.x + 1) / 2) * size.width,
          y: ((1 - center.y) / 2) * size.height,
        };
      },
      getBoneWorldMatrix: (objectId, bone) => {
        const joint = getJointObject(objectId, bone);
        if (!joint) return null;
        joint.updateWorldMatrix(true, false);
        return joint.matrixWorld.clone();
      },
      getRendererInfo: () => {
        const { render, memory, programs } = get().gl.info;
        return { geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0, calls: render.calls };
      },
      countPaintedPixels: () => {
        const { gl, scene, camera } = get();
        // Draw and read in one task: the drawing buffer is only guaranteed until the frame is presented.
        if (lookRenderHookRef.current) {
          lookRenderHookRef.current();
        } else {
          gl.render(scene, camera);
        }
        const ctx = gl.getContext();
        const w = ctx.drawingBufferWidth;
        const h = ctx.drawingBufferHeight;
        const px = new Uint8Array(w * h * 4);
        ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
        let n = 0;
        for (let i = 4; i < px.length; i += 4) {
          if (Math.abs(px[i]! - px[0]!) + Math.abs(px[i + 1]! - px[1]!) + Math.abs(px[i + 2]! - px[2]!) > 12) n++;
        }
        return n;
      },
      captureThumbnail: (width = 160, height = 200) => {
        if (width <= 0 || height <= 0) return null;
        const { gl, scene, camera } = get();
        if (gl.getContext().isContextLost()) return null;
        if (lookRenderHookRef.current) {
          lookRenderHookRef.current();
        } else {
          gl.render(scene, camera);
        }
        const src = gl.domElement;
        const srcW = src.width;
        const srcH = src.height;
        if (srcW <= 0 || srcH <= 0) return null;

        const dstAspect = width / height;
        const srcAspect = srcW / srcH;
        let sx = 0;
        let sy = 0;
        let cropW = srcW;
        let cropH = srcH;
        if (srcAspect > dstAspect) {
          cropW = srcH * dstAspect;
          sx = (srcW - cropW) / 2;
        } else {
          cropH = srcW / dstAspect;
          sy = (srcH - cropH) / 2;
        }

        const thumb = document.createElement('canvas');
        thumb.width = width;
        thumb.height = height;
        const ctx = thumb.getContext('2d');
        if (!ctx) {
          thumb.width = 0;
          thumb.height = 0;
          return null;
        }
        try {
          ctx.drawImage(src, sx, sy, cropW, cropH, 0, 0, width, height);
          let url = thumb.toDataURL('image/webp', 0.82);
          if (!url.startsWith('data:image/webp')) {
            url = thumb.toDataURL('image/png');
          }
          return url;
        } catch {
          return null;
        } finally {
          thumb.width = 0;
          thumb.height = 0;
        }
      },
      getLookPipelineState: () => {
        const doc = useScene.getState().doc;
        const level = useQuality.getState().level;
        return computeLookPipelineState(doc.look, doc.camera.dof, doc.camera.projection, level);
      },
      capturePng: async (opts) => {
        const { gl, scene, camera, size: curSize } = get();
        if (gl.getContext().isContextLost()) return null;
        if (curSize.width <= 0 || curSize.height <= 0) return null;

        const doc = useScene.getState().doc;
        const exportDpr = Math.min(window.devicePixelRatio || 1, 2);
        let bufW = Math.max(1, Math.round(curSize.width * exportDpr));
        let bufH = Math.max(1, Math.round(curSize.height * exportDpr));
        const mobile =
          typeof navigator !== 'undefined' &&
          isMobileUA(navigator.userAgent ?? '', navigator.maxTouchPoints ?? 0);
        if (mobile) {
          const maxSide = Math.max(bufW, bufH);
          if (maxSide > 2048) {
            const scale = 2048 / maxSide;
            bufW = Math.max(1, Math.round(bufW * scale));
            bufH = Math.max(1, Math.round(bufH * scale));
          }
        }

        const vf = computeViewfinderRect(curSize, doc.camera.frame);
        const crop = computeExportCropRect(
          { width: bufW, height: bufH },
          { width: curSize.width, height: curSize.height },
          vf,
        );

        const exportRT = new THREE.WebGLRenderTarget(bufW, bufH, {
          type: THREE.UnsignedByteType,
          format: THREE.RGBAFormat,
        });
        const pixels = new Uint8Array(crop.width * crop.height * 4);
        let tempCache: LookMaterialCache | null = null;

        try {
          const transparent = Boolean(opts?.transparent);
          if (lookRenderHookRef.current) {
            lookRenderHookRef.current({ targetRT: exportRT, hideHelpers: true, transparent });
          } else {
            tempCache = new LookMaterialCache();
            renderDirectLookFrame(gl, scene, camera, doc.look, tempCache, {
              targetRT: exportRT,
              hideHelpers: true,
              transparent,
            });
          }
          gl.readRenderTargetPixels(exportRT, crop.x, crop.y, crop.width, crop.height, pixels);
        } finally {
          tempCache?.dispose();
          exportRT.dispose();
        }

        const blob = await rgbaPixelsToPngBlob(pixels, crop.width, crop.height);
        return {
          blob,
          width: crop.width,
          height: crop.height,
          hasTransparentPixels: hasAnyTransparentPixel(pixels),
        };
      },
      runExport: (options, callbacks) => {
        const { gl, scene, size: curSize } = get();
        return renderSceneExport({
          gl,
          scene,
          doc: useScene.getState().doc,
          level: useQuality.getState().level,
          viewportCss: { width: curSize.width, height: curSize.height },
          options,
          callbacks,
        });
      },
    });
    return () => setViewportBridge(null);
  }, [get, canvas, rig, saveCamera, lookRenderHookRef]);

  return null;
}

/** Bounding sphere of every character's reach, from the doc's placements (not the live pose, so it never jitters). */
function useStageSphere(): { center: [number, number, number]; radius: number } {
  const key = useScene((s) =>
    s.doc.order
      .filter((id) => {
        const o = s.doc.objects[id];
        return o && o.kind !== 'group' && !isEffectivelyHidden(s.doc, id) && !(o.kind === 'prop' && o.attachment);
      })
      .map((id) => (worldPosition(s.doc, id) ?? [0, 0, 0]).join(','))
      .join('|'),
  );
  return useMemo(() => {
    const pts = key
      .split('|')
      .filter(Boolean)
      .map((p) => p.split(',').map(Number) as [number, number, number]);
    if (pts.length === 0) pts.push([0, 0, 0]);
    const c = [0, 1, 0] as [number, number, number];
    c[0] = (Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2;
    c[2] = (Math.min(...pts.map((p) => p[2])) + Math.max(...pts.map((p) => p[2]))) / 2;
    const reach = Math.max(...pts.map((p) => Math.hypot(p[0] - c[0], p[2] - c[2])));
    return { center: c, radius: reach + CHARACTER_RADIUS + SHADOW_MARGIN };
  }, [key]);
}

/**
 * Both shadows are redrawn only after the pose or body has changed (the scene's skeleton version
 * moves), at most every few frames; the camera never invalidates them. The key light's map is
 * refreshed through `shadowMap.needsUpdate`; the contact shadow through a re-render of this
 * component (drei counts frames from each render).
 */
function GroundShadows() {
  const level = useQuality((s) => s.level);
  const gl = useThree((st) => st.gl);
  // One patch under every figure, not a fixed 5 m square at the origin.
  const { center, radius } = useStageSphere();
  const scale = Math.min(16, Math.max(5, radius * 2));
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);
  const [, setTick] = useState(0);
  const frame = useRef(0);
  const last = useRef(0);
  const seen = useRef(-1);
  const dirty = useRef(false);

  useFrame(() => {
    frame.current++;
    const v = getSkeletonVersion() + getAnimalVersion() + getSceneObjectsVersion();
    if (v !== seen.current) {
      seen.current = v;
      dirty.current = true;
    }
    if (dirty.current && frame.current - last.current >= CONTACT_SHADOW_MIN_FRAMES[level]) {
      dirty.current = false;
      last.current = frame.current;
      gl.shadowMap.needsUpdate = true;
      setTick((t) => t + 1);
    }
  });

  return (
    <group userData={{ lookRole: 'helper' }}>
      <ContactShadows
        key={`${level}:${scale}:${center[0]}:${center[2]}`}
        position={[center[0], 0.001, center[2]]}
        scale={scale}
        opacity={0.55}
        blur={2.4}
        far={1.6}
        frames={1}
        resolution={CONTACT_SHADOW_RESOLUTION[level]}
      />
    </group>
  );
}

/** Picks the render level once the real GL limits and renderer are known; a level the user chose is left alone. */
function QualityProbe() {
  const gl = useThree((s) => s.gl);
  const max = gl.capabilities.maxTextureSize;
  useEffect(() => {
    useQuality.getState().load();
    const rendererName = readRendererName(gl.getContext());
    useQuality.getState().setAuto(pickQuality(detectDevice(max, rendererName)), rendererName ?? null);
  }, [gl, max]);
  return null;
}

/** Drops the pixel ratio to the level's lower bound while the view moves; restores it once settled. */
function DprGovernor() {
  const setDpr = useThree((s) => s.setDpr);
  const level = useQuality((s) => s.level);
  useEffect(() => {
    const [lo, hi] = QUALITY[level].dpr;
    const gate = createMotionGate((moving) => setDpr(moving ? lo : [lo, hi]));
    const off = onViewportMotion((moving) => (moving ? gate.start() : gate.stop()));
    return () => {
      off();
      gate.dispose();
    };
  }, [level, setDpr]);
  return null;
}

/**
 * Reports this canvas' WebGL context loss and restore. On restore the old renderer is retired
 * (its context lost again) before `onRestored` replaces the canvas, so the unmount's disposals
 * never delete pre-loss GL objects on the restored context.
 */
function ContextWatcher(props: { onLost: () => void; onRestored: () => void; onStuck: () => void }) {
  const gl = useThree((s) => s.gl);
  const handlers = useRef(props);
  handlers.current = props;
  useEffect(
    () =>
      watchContextLoss(
        gl.domElement,
        () => handlers.current.onLost(),
        () => {
          retireRestoredRenderer(gl);
          handlers.current.onRestored();
        },
        () => handlers.current.onStuck(),
      ),
    [gl],
  );
  return null;
}

/** R3F's renderer, with forceContextLoss safe on a context that is already lost (see ContextWatcher). */
function createRenderer(defaults: THREE.WebGLRendererParameters): THREE.WebGLRenderer {
  return guardContextLoss(new THREE.WebGLRenderer({ ...defaults, antialias: true, powerPreference: 'high-performance' }));
}

/**
 * Keeps a failed mannequin load from taking the whole canvas (and app) down. The failure has
 * already been logged and toasted by the loader (mannequinAsset); this just renders nothing.
 */
class CharacterBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Characters() {
  const autoRigActive = useUi((s) => s.autoRigUi !== null);
  // Only visible characters mount a figure; props and animals mount via SceneObjects.
  const ids = useScene((s) =>
    s.doc.order
      .filter((id) => s.doc.objects[id]?.kind === 'character' && !isEffectivelyHidden(s.doc, id))
      .join('|'),
  );
  if (autoRigActive) return null;
  const list = ids ? ids.split('|') : [];
  return (
    <>
      {list.map((id) => (
        <CharacterBoundary key={id}>
          <Suspense fallback={null}>
            <CharacterFigure objectId={id} />
          </Suspense>
        </CharacterBoundary>
      ))}
    </>
  );
}

type ViewStatus = 'ok' | 'restoring' | 'stuck';

/** The 3D viewport: lit stage, characters and the touch-first camera. */
export function Viewport() {
  const fov = focalLengthToFovDeg(useScene.getState().doc.camera.focalLengthMm);
  const level = useQuality((s) => s.level);
  const look = useScene((s) => s.doc.look);
  const dof = useScene((s) => s.doc.camera.dof);
  const projection = useScene((s) => s.doc.camera.projection);
  const cameraMode = useUi((s) => s.cameraMode);
  const canvasTool = useUi((s) => s.canvasTool);
  const autoRigActive = useUi((s) => s.autoRigUi !== null);
  // IK handle dots only exist while the active object is an unlocked animal.
  const animalHandlesActive = useScene((s) => {
    const id = s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0];
    const o = id ? s.doc.objects[id] : undefined;
    return !!id && !!o && isAnimal(o) && !isEffectivelyLocked(s.doc, id);
  });
  const composerActive = needsComposer(look, dof, projection, level);
  const lookRenderHookRef = useRef<LookRenderHook | null>(null);
  const registerLookHook = useCallback((hook: LookRenderHook | null) => {
    lookRenderHookRef.current = hook;
  }, []);
  const [status, setStatus] = useState<ViewStatus>('ok');
  // A new key builds a new canvas, renderer and GL context; the scene rebuilds from the doc.
  const [canvasKey, setCanvasKey] = useState(0);
  const onLost = useCallback(() => setStatus('restoring'), []);
  const onStuck = useCallback(() => setStatus('stuck'), []);
  const onRestored = useCallback(() => {
    setCanvasKey((k) => k + 1);
    setStatus('ok');
  }, []);

  return (
    <div
      data-testid="viewport"
      className="viewport"
      role="application"
      aria-label="3D view — drag to orbit, pinch to zoom, tap a joint to select it"
    >
      <Canvas
        key={canvasKey}
        gl={createRenderer}
        dpr={QUALITY[level].dpr}
        shadows={SHADOW_TYPE}
        camera={{ fov, near: 0.05, far: 200 }}
      >
        <HdriEnvironment />
        <SceneLights />
        <EnvironmentBackdrop />
        <GroundShadows />
        <Characters />
        {autoRigActive && <AutoRigPreviewMesh />}
        <SceneObjects />
        {cameraMode === 'free' && <ShotCameraHelper />}
        <Controller lookRenderHookRef={lookRenderHookRef} />
        <ToneMappingSync />
        {composerActive && <LookComposer onRegisterRenderHook={registerLookHook} />}
        <QualityProbe />
        <DprGovernor />
        <ContextWatcher onLost={onLost} onRestored={onRestored} onStuck={onStuck} />
      </Canvas>
      <ViewfinderOverlay />
      <svg className="pose-overlay" aria-hidden="true">
        {canvasTool !== 'autorig-markers' && canvasTool !== 'weight-paint' && (
          <>
            <JointHandles />
            {animalHandlesActive && <AnimalHandles />}
            <RotateGizmo />
            <PropGizmo />
          </>
        )}
        <AutoRigMarkerOverlay />
        <WeightPaintOverlay />
      </svg>
      {status === 'restoring' && (
        <div role="status" className="view-overlay">
          <span>Restoring view…</span>
        </div>
      )}
      {status === 'stuck' && (
        <div role="alert" className="view-overlay view-overlay-stuck">
          <span>Reload to restore the 3D view</span>
          <button type="button" className="view-reload" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      )}
    </div>
  );
}
