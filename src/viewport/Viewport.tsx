import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Grid } from '@react-three/drei';
import { Mannequin, getCharacterBounds, getJointScreenPoints, getSkeletonVersion } from '../character/Mannequin';
import { HIT_RADIUS, createGestureArbiter, type HitTarget, type PointerSample } from '../input/gestureArbiter';
import { useCanvasInput, type IntentHandlers } from '../input/useCanvasInput';
import { guardContextLoss, retireRestoredRenderer, watchContextLoss } from '../platform/contextLoss';
import {
  CONTACT_SHADOW_MIN_FRAMES,
  CONTACT_SHADOW_RESOLUTION,
  QUALITY,
  createMotionGate,
  detectDevice,
  pickQuality,
  readRendererName,
  useQuality,
} from '../platform/quality';
import { useScene } from '../store/sceneStore';
import type { CameraState } from '../doc/types';
import { characterIn } from '../doc/types';
import { createCameraRig, type CameraRig } from './cameraRig';
import { gizmoRingDistance, hitGizmo } from './gizmoMath';
import { beginIkHandleDrag, getActivePoleScreenPoint, getIkHandleScreenPoints, ikUi } from './ikDrag';
import { JointHandles } from './JointHandles';
import { pickIkHandle, pickJoint, pickPoleHandle, resolveHit, TIE_PX, type IkHitInfo } from './pickJoint';
import { RotateGizmo, beginGizmoDrag, computeGizmoLayout, gizmoUi, type GizmoDrag } from './RotateGizmo';
import { emitViewportContextMenu, emitViewportMotion, onViewportMotion, runViewportFrame, setViewportBridge } from './viewportBridge';

/** Soft, blurred edges (VSM filters and blurs the map) instead of PCF's per-pixel-noisy taps. */
const SHADOW_TYPE = 'variance';
const SHADOW_RADIUS = 12;
const SHADOW_BLUR_SAMPLES = 16;

type Size = { width: number; height: number };
type JointTarget = Extract<HitTarget, { kind: 'joint' }>;
type IkTarget = Extract<HitTarget, { kind: 'ikHandle' }>;
type PoleTarget = Extract<HitTarget, { kind: 'poleHandle' }>;

/**
 * The joint under (x, y), across characters. The figure you are working on wins when its joint is
 * within TIE_PX of the nearest one, so two figures standing together never steal each other's taps.
 */
function pickJointNear(
  camera: THREE.Camera,
  size: Size,
  x: number,
  y: number,
  type: PointerSample['type'],
): { target: JointTarget; d: number } | null {
  const { doc, selection, activeObjectId } = useScene.getState();
  const activeId = selection?.objectId ?? activeObjectId ?? doc.order[0];
  let best: { target: JointTarget; d: number } | null = null;
  let bestActive: { target: JointTarget; d: number } | null = null;
  for (const objectId of doc.order) {
    const points = getJointScreenPoints(objectId, camera, size);
    const bone = pickJoint(points, x, y, HIT_RADIUS[type], selection?.objectId === objectId ? selection.bone : null);
    if (!bone) continue;
    const p = points.find((q) => q.bone === bone)!;
    const d = Math.hypot(p.x - x, p.y - y);
    const cand = { target: { kind: 'joint' as const, bone, objectId }, d };
    if (!best || d < best.d) best = cand;
    if (objectId === activeId && (!bestActive || d < bestActive.d)) bestActive = cand;
  }
  if (bestActive && (!best || best.d - bestActive.d <= TIE_PX)) return bestActive;
  return best;
}

function pickJointAt(camera: THREE.Camera, size: Size, x: number, y: number, type: PointerSample['type']): JointTarget | null {
  return pickJointNear(camera, size, x, y, type)?.target ?? null;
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

/** What a pointer at (x, y) would act on, in resolveHit's single hit order (taps and drags alike). */
function hitTestAt(camera: THREE.Camera, size: Size, x: number, y: number, type: PointerSample['type']): HitTarget | null {
  const { selection, poseMode } = useScene.getState();
  const layout = computeGizmoLayout(camera, size);
  const gizmo = layout ? hitGizmo(layout, x, y) : null;
  const joint = pickJointNear(camera, size, x, y, type);
  if (poseMode === 'ik') {
    const ik = pickIkNear(camera, size, x, y, type);
    const near =
      layout && gizmo && gizmo !== 'free'
        ? { ringPx: gizmoRingDistance(layout, x, y, gizmo), jointPx: joint?.d ?? Infinity }
        : joint
          ? { ringPx: Infinity, jointPx: joint.d }
          : undefined;
    return resolveHit(gizmo, joint?.target ?? null, selection, near, ik);
  }
  const near =
    layout && gizmo && gizmo !== 'free' && joint ? { ringPx: gizmoRingDistance(layout, x, y, gizmo), jointPx: joint.d } : undefined;
  return resolveHit(gizmo, joint?.target ?? null, selection, near);
}

function sameCamera(a: CameraState, b: CameraState, eps = 1e-5) {
  const close = (u: readonly number[], v: readonly number[]) => u.every((x, i) => Math.abs(x - v[i]!) < eps);
  return close(a.position, b.position) && close(a.target, b.target) && Math.abs(a.fovDeg - b.fovDeg) < eps;
}

type ActiveDrag =
  | { kind: 'gizmo'; drag: GizmoDrag }
  | { kind: 'ik'; move(px: [number, number]): void; label: string };

/** Owns the camera rig, the gesture arbiter and the canvas input wiring. */
function Controller() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const canvas = useThree((s) => s.gl.domElement);
  const get = useThree((s) => s.get);
  const [rig, setRig] = useState<CameraRig | null>(null);
  /** The doc camera this rig last wrote or applied; anything else came from outside (load, reset). */
  const synced = useRef<CameraState | null>(null);
  /** The handle drag in progress (gizmo or IK/pole target). */
  const drag = useRef<ActiveDrag | null>(null);

  useLayoutEffect(() => {
    const r = createCameraRig(camera, () => get().size);
    const cam = useScene.getState().doc.camera;
    r.setState(cam);
    synced.current = cam;
    setRig(r);
    return () => {
      r.dispose();
      setRig((cur) => (cur === r ? null : cur));
    };
  }, [camera, get]);

  // The canvas going away (context-loss remount, unmount) must not leave a drag's edit open.
  useEffect(
    () => () => {
      if (!drag.current) return;
      drag.current = null;
      gizmoUi.active = null;
      ikUi.active = null;
      useScene.getState().cancelEdit();
    },
    [],
  );

  const docCamera = useScene((s) => s.doc.camera);
  useEffect(() => {
    if (rig && docCamera !== synced.current) {
      rig.setState(docCamera);
      synced.current = docCamera;
    }
  }, [rig, docCamera]);

  useFrame((state, delta) => {
    rig?.update(delta);
    runViewportFrame(state.camera, state.size);
  });

  // Pure state machine: safe to build during render.
  const arbiter = useMemo(
    () => createGestureArbiter((x, y, type) => hitTestAt(get().camera, get().size, x, y, type)),
    [get],
  );

  /** Persist the settled view (no history entry) if it changed. */
  const saveCamera = useCallback(() => {
    if (!rig) return;
    const next = rig.getState();
    if (synced.current && sameCamera(next, synced.current)) return;
    useScene.getState().setCamera(next);
    synced.current = useScene.getState().doc.camera;
  }, [rig]);

  const endDrag = () => {
    drag.current = null;
    gizmoUi.active = null;
    ikUi.active = null;
  };
  const startDrag: IntentHandlers['handleDragStart'] = (i) => {
    emitViewportMotion(true);
    const s = useScene.getState();
    if (i.target.kind === 'joint') {
      // Grabbing a joint selects it (and brings up its gizmo); it doesn't rotate anything itself.
      s.select({ objectId: i.target.objectId, bone: i.target.bone });
      return;
    }
    if (i.target.kind === 'ikHandle' || i.target.kind === 'poleHandle') {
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
      // Same hit order as drags: a tap on a ring (or the selected joint's disc) keeps the
      // selection, a joint/ikHandle selects it, empty space clears it.
      const { camera, size } = get();
      const hit = hitTestAt(camera, size, i.x, i.y, i.type);
      if (hit?.kind === 'joint') useScene.getState().select({ objectId: hit.objectId, bone: hit.bone });
      else if (hit?.kind === 'ikHandle') useScene.getState().select({ objectId: hit.objectId, bone: hit.effector });
      else if (!hit) useScene.getState().select(null);
    },
    handleDragStart: startDrag,
    handleDrag: (i) => {
      const d = drag.current;
      if (!d) return;
      if (d.kind === 'ik') {
        d.move([i.x, i.y]);
        emitViewportMotion(true);
        return;
      }
      const q = d.drag.update(i.x, i.y);
      // No patch until the joint has actually turned.
      if (!q) return;
      useScene.getState().edit((doc) => {
        const o = characterIn(doc, d.drag.objectId);
        if (o) o.pose[d.drag.bone] = q;
      });
    },
    handleDragEnd: () => {
      const d = drag.current;
      if (!d) return;
      endDrag();
      const label = d.kind === 'ik' ? d.label : `Rotate ${d.drag.bone}`;
      useScene.getState().commitEdit(label);
    },
    handleDragCancel: () => {
      if (!drag.current) return;
      endDrag();
      useScene.getState().cancelEdit();
    },
    undo: () => useScene.getState().undo(),
    redo: () => useScene.getState().redo(),
    // The UI resolves the joint and opens the menu (AppShell).
    contextMenu: (i) => emitViewportContextMenu({ x: i.x, y: i.y, type: i.type }),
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
      const hit = hitTestAt(get().camera, get().size, x, y, pType);
      gizmoUi.hover = hit?.kind === 'gizmo' ? hit.axis : null;
      ikUi.hover = hit?.kind === 'ikHandle' || hit?.kind === 'poleHandle' ? hit : null;
    };
    const onLeave = () => {
      gizmoUi.hover = null;
      ikUi.hover = null;
    };
    canvas.addEventListener('pointermove', onHover);
    canvas.addEventListener('pointerleave', onLeave);
    return () => {
      canvas.removeEventListener('pointermove', onHover);
      canvas.removeEventListener('pointerleave', onLeave);
      gizmoUi.hover = null;
      ikUi.hover = null;
    };
  }, [canvas, get]);

  useEffect(() => {
    setViewportBridge({
      getCamera: () => get().camera,
      getSize: () => get().size,
      getRect: () => canvas.getBoundingClientRect(),
      pickJointAt: (x, y, type) => pickJointAt(get().camera, get().size, x, y, type),
      // Frames the selected joint's character, or the first character.
      frame: () => {
        if (!rig) return false;
        const { selection, activeObjectId, doc } = useScene.getState();
        const id = selection?.objectId ?? activeObjectId ?? doc.order[0];
        const box = new THREE.Box3();
        if (!id || !getCharacterBounds(id, box)) return false;
        rig.frame(box);
        // Save once the transition target is set; frame() works on end values.
        saveCamera();
        return true;
      },
      frameAll: () => {
        if (!rig) return false;
        const { doc } = useScene.getState();
        const box = new THREE.Box3();
        let any = false;
        for (const id of doc.order) {
          if (doc.objects[id]?.kind !== 'character') continue;
          const b = new THREE.Box3();
          if (!getCharacterBounds(id, b)) continue;
          box.union(b);
          any = true;
        }
        if (!any) return false;
        rig.frame(box);
        saveCamera();
        return true;
      },
      getRendererInfo: () => {
        const { render, memory, programs } = get().gl.info;
        return { geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0, calls: render.calls };
      },
      countPaintedPixels: () => {
        const { gl, scene, camera } = get();
        // Draw and read in one task: the drawing buffer is only guaranteed until the frame is presented.
        gl.render(scene, camera);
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
        gl.render(scene, camera);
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
    });
    return () => setViewportBridge(null);
  }, [get, canvas, rig, saveCamera]);

  return null;
}

/** The canvas clear colour follows the `--canvas` theme token (dark default, light via data-theme). */
function CanvasBackground() {
  const [color, setColor] = useState(readCanvasToken);
  useEffect(() => {
    const mo = new MutationObserver(() => setColor(readCanvasToken()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);
  return <color attach="background" args={[color]} />;
}

function readCanvasToken(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim() || '#1e1f23';
}

/** Where the key light sits relative to the point it looks at (unit direction x distance). */
const KEY_DIR = new THREE.Vector3(2.5, 5, 3).normalize();
const KEY_DISTANCE = 10;
/** A character fits in a sphere of this radius around its (x, 1, z); the margin keeps penumbra and reach inside the shadow frustum. */
const CHARACTER_RADIUS = 1.45;
const SHADOW_MARGIN = 0.25;

/** Bounding sphere of every character's reach, from the doc's placements (not the live pose, so it never jitters). */
function useStageSphere(): { center: [number, number, number]; radius: number } {
  const key = useScene((s) => s.doc.order.map((id) => (s.doc.objects[id]?.position ?? [0, 0, 0]).join(',')).join('|'));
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

function Lights() {
  const size = QUALITY[useQuality((s) => s.level)].shadowMap;
  const { center, radius } = useStageSphere();
  const light = useRef<THREE.DirectionalLight>(null);
  const gl = useThree((st) => st.gl);
  const target = useMemo(() => new THREE.Object3D(), []);

  // The key light follows the characters and its shadow frustum hugs them: the same texels cover
  // less ground, so edges stay crisp and fewer stray caster samples reach the figure's own skin.
  useLayoutEffect(() => {
    const l = light.current;
    if (!l) return;
    target.position.set(...center);
    target.updateMatrixWorld();
    l.position.copy(KEY_DIR).multiplyScalar(KEY_DISTANCE).add(target.position);
    const cam = l.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = KEY_DISTANCE - radius;
    cam.far = KEY_DISTANCE + radius;
    cam.updateProjectionMatrix();
    gl.shadowMap.needsUpdate = true;
  }, [center, radius, target, gl]);

  // three sizes the shadow map once; a new size needs the old target dropped so it is rebuilt.
  useLayoutEffect(() => {
    const sh = light.current?.shadow;
    if (!sh) return;
    sh.mapSize.set(size, size);
    sh.map?.dispose();
    sh.map = null;
    sh.mapPass?.dispose();
    sh.mapPass = null;
    gl.shadowMap.needsUpdate = true;
  }, [size, gl]);

  return (
    <>
      <hemisphereLight args={['#dfe6f0', '#3b352e', 1.4]} />
      <directionalLight
        ref={light}
        target={target}
        intensity={2.4}
        castShadow
        shadow-mapSize={[size, size]}
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
        shadow-radius={SHADOW_RADIUS}
        shadow-blurSamples={SHADOW_BLUR_SAMPLES}
      />
      <primitive object={target} />
      <directionalLight position={[-3, 2.5, -2]} intensity={0.5} />
    </>
  );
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
    const v = getSkeletonVersion();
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
  );
}

function Ground() {
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial transparent opacity={0.28} />
      </mesh>
      <Grid
        position={[0, 0.0005, 0]}
        infiniteGrid
        cellSize={0.25}
        cellThickness={0.6}
        cellColor="#3a3f47"
        sectionSize={1}
        sectionThickness={1}
        sectionColor="#4d5560"
        fadeDistance={22}
        fadeStrength={1.5}
      />
      <GroundShadows />
    </>
  );
}

/** Picks the render level once the real GL limits and renderer are known; a level the user chose is left alone. */
function QualityProbe() {
  const gl = useThree((s) => s.gl);
  const max = gl.capabilities.maxTextureSize;
  useEffect(() => {
    useQuality.getState().load();
    useQuality.getState().setAuto(pickQuality(detectDevice(max, readRendererName(gl.getContext()))));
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
  // Only characters mount a mannequin; props and animals get their own renderers later.
  const ids = useScene((s) =>
    s.doc.order.filter((id) => s.doc.objects[id]?.kind === 'character').length > 0
      ? s.doc.order.filter((id) => s.doc.objects[id]?.kind === 'character').join('|')
      : '',
  );
  const list = ids ? ids.split('|') : [];
  return (
    <>
      {list.map((id) => (
        <CharacterBoundary key={id}>
          <Suspense fallback={null}>
            <Mannequin objectId={id} />
          </Suspense>
        </CharacterBoundary>
      ))}
    </>
  );
}

type ViewStatus = 'ok' | 'restoring' | 'stuck';

/** The 3D viewport: lit stage, characters and the touch-first camera. */
export function Viewport() {
  const fov = useScene.getState().doc.camera.fovDeg;
  const level = useQuality((s) => s.level);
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
        <CanvasBackground />
        <Lights />
        <Ground />
        <Characters />
        <Controller />
        <QualityProbe />
        <DprGovernor />
        <ContextWatcher onLost={onLost} onRestored={onRestored} onStuck={onStuck} />
      </Canvas>
      <svg className="pose-overlay" aria-hidden="true">
        <JointHandles />
        <RotateGizmo />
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
