import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Grid } from '@react-three/drei';
import { Mannequin, getCharacterBounds, getJointScreenPoints } from '../character/Mannequin';
import { HIT_RADIUS, createGestureArbiter, type HitTarget, type PointerSample } from '../input/gestureArbiter';
import { useCanvasInput, type IntentHandlers } from '../input/useCanvasInput';
import { useScene } from '../store/sceneStore';
import type { CameraState } from '../doc/types';
import { createCameraRig, type CameraRig } from './cameraRig';
import { gizmoRingDistance, hitGizmo } from './gizmoMath';
import { JointHandles } from './JointHandles';
import { pickJoint, resolveHit } from './pickJoint';
import { RotateGizmo, beginGizmoDrag, computeGizmoLayout, gizmoUi, type GizmoDrag } from './RotateGizmo';
import { emitViewportContextMenu, runViewportFrame, setViewportBridge } from './viewportBridge';

export type ShadowQuality = 'high' | 'medium';
export const SHADOW_MAP_SIZE: Record<ShadowQuality, number> = { high: 2048, medium: 1024 };

type Size = { width: number; height: number };
type JointTarget = Extract<HitTarget, { kind: 'joint' }>;

/** The joint under (x, y) for this pointer type, across characters (front-most, shown joints only). */
function pickJointAt(camera: THREE.Camera, size: Size, x: number, y: number, type: PointerSample['type']): JointTarget | null {
  return pickJointNear(camera, size, x, y, type)?.target ?? null;
}

/** pickJointAt with the pointer's distance (px) to the picked joint. */
function pickJointNear(
  camera: THREE.Camera,
  size: Size,
  x: number,
  y: number,
  type: PointerSample['type'],
): { target: JointTarget; d: number } | null {
  const { doc, selection } = useScene.getState();
  let best: { target: JointTarget; d: number } | null = null;
  for (const objectId of doc.order) {
    const points = getJointScreenPoints(objectId, camera, size);
    const bone = pickJoint(points, x, y, HIT_RADIUS[type], selection?.objectId === objectId ? selection.bone : null);
    if (!bone) continue;
    const p = points.find((q) => q.bone === bone)!;
    const d = Math.hypot(p.x - x, p.y - y);
    if (!best || d < best.d) best = { target: { kind: 'joint', bone, objectId }, d };
  }
  return best;
}

/** What a pointer at (x, y) would act on, in resolveHit's single hit order (taps and drags alike). */
function hitTestAt(camera: THREE.Camera, size: Size, x: number, y: number, type: PointerSample['type']): HitTarget | null {
  const layout = computeGizmoLayout(camera, size);
  const gizmo = layout ? hitGizmo(layout, x, y) : null;
  const joint = pickJointNear(camera, size, x, y, type);
  const near =
    layout && gizmo && gizmo !== 'free' && joint ? { ringPx: gizmoRingDistance(layout, x, y, gizmo), jointPx: joint.d } : undefined;
  return resolveHit(gizmo, joint?.target ?? null, useScene.getState().selection, near);
}

function sameCamera(a: CameraState, b: CameraState, eps = 1e-5) {
  const close = (u: readonly number[], v: readonly number[]) => u.every((x, i) => Math.abs(x - v[i]!) < eps);
  return close(a.position, b.position) && close(a.target, b.target) && Math.abs(a.fovDeg - b.fovDeg) < eps;
}

/** Owns the camera rig, the gesture arbiter and the canvas input wiring. */
function Controller() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const canvas = useThree((s) => s.gl.domElement);
  const get = useThree((s) => s.get);
  const [rig, setRig] = useState<CameraRig | null>(null);
  /** The doc camera this rig last wrote or applied; anything else came from outside (load, reset). */
  const synced = useRef<CameraState | null>(null);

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

  /** The rotate drag in progress (gizmo targets only). */
  const drag = useRef<GizmoDrag | null>(null);
  const endDrag = () => {
    drag.current = null;
    gizmoUi.active = null;
  };
  const startDrag: IntentHandlers['handleDragStart'] = (i) => {
    const s = useScene.getState();
    if (i.target.kind === 'joint') {
      // Grabbing a joint selects it (and brings up its gizmo); it doesn't rotate anything itself.
      s.select({ objectId: i.target.objectId, bone: i.target.bone });
      return;
    }
    const d = beginGizmoDrag(i.target.axis, i.x, i.y, get().camera, get().size);
    if (!d) return;
    drag.current = d;
    gizmoUi.active = d.axis;
    // An empty transaction records nothing, so a zero-movement drag leaves no history.
    s.beginEdit();
  };

  const handlers: IntentHandlers = {
    orbit: (i) => rig?.orbit(i.dx, i.dy),
    panZoom: (i) => rig?.panZoom(i.dx, i.dy, i.scale),
    wheelZoom: (i) => rig?.wheelZoom(i.delta),
    tap: (i) => {
      // Same hit order as drags: a tap on a ring (or the selected joint's disc) keeps the
      // selection, a joint selects it, empty space clears it.
      const { camera, size } = get();
      const hit = hitTestAt(camera, size, i.x, i.y, i.type);
      if (hit?.kind === 'joint') useScene.getState().select({ objectId: hit.objectId, bone: hit.bone });
      else if (!hit) useScene.getState().select(null);
    },
    handleDragStart: startDrag,
    handleDrag: (i) => {
      const d = drag.current;
      if (!d) return;
      const q = d.update(i.x, i.y);
      // No patch until the joint has actually turned.
      if (!q) return;
      useScene.getState().edit((doc) => {
        const o = doc.objects[d.objectId];
        if (o) o.pose[d.bone] = q;
      });
    },
    handleDragEnd: () => {
      const d = drag.current;
      if (!d) return;
      endDrag();
      useScene.getState().commitEdit(`Rotate ${d.bone}`);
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
    gestureEnd: saveCamera,
  };
  useCanvasInput(canvas, arbiter, handlers);

  // Hover highlight for pointers that hover (Apple Pencil hover, mouse): no button down.
  useEffect(() => {
    const onHover = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (e.buttons !== 0) return;
      const r = canvas.getBoundingClientRect();
      const layout = computeGizmoLayout(get().camera, get().size);
      gizmoUi.hover = layout ? hitGizmo(layout, e.clientX - r.left, e.clientY - r.top) : null;
    };
    const onLeave = () => {
      gizmoUi.hover = null;
    };
    canvas.addEventListener('pointermove', onHover);
    canvas.addEventListener('pointerleave', onLeave);
    return () => {
      canvas.removeEventListener('pointermove', onHover);
      canvas.removeEventListener('pointerleave', onLeave);
      gizmoUi.hover = null;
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
        const { selection, doc } = useScene.getState();
        const id = selection?.objectId ?? doc.order[0];
        const box = new THREE.Box3();
        if (!id || !getCharacterBounds(id, box)) return false;
        rig.frame(box);
        // Save once the transition target is set; frame() works on end values.
        saveCamera();
        return true;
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

function Lights({ quality }: { quality: ShadowQuality }) {
  const size = SHADOW_MAP_SIZE[quality];
  return (
    <>
      <hemisphereLight args={['#dfe6f0', '#3b352e', 1.4]} />
      <directionalLight
        position={[2.5, 5, 3]}
        intensity={2.4}
        castShadow
        shadow-mapSize={[size, size]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-radius={4}
        shadow-camera-near={0.5}
        shadow-camera-far={15}
        shadow-camera-left={-2.5}
        shadow-camera-right={2.5}
        shadow-camera-top={2.5}
        shadow-camera-bottom={-2.5}
      />
      <directionalLight position={[-3, 2.5, -2]} intensity={0.5} />
    </>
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
      <ContactShadows position={[0, 0.001, 0]} scale={5} opacity={0.55} blur={2.4} far={1.6} resolution={512} />
    </>
  );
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
  const order = useScene((s) => s.doc.order);
  return (
    <>
      {order.map((id) => (
        <CharacterBoundary key={id}>
          <Suspense fallback={null}>
            <Mannequin objectId={id} />
          </Suspense>
        </CharacterBoundary>
      ))}
    </>
  );
}

/** The 3D viewport: lit stage, characters and the touch-first camera. */
export function Viewport({ quality = 'high' }: { quality?: ShadowQuality }) {
  const fov = useScene.getState().doc.camera.fovDeg;
  return (
    <div data-testid="viewport" className="viewport">
      <Canvas
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        dpr={[1, 2]}
        shadows="percentage"
        camera={{ fov, near: 0.05, far: 200 }}
      >
        <CanvasBackground />
        <Lights quality={quality} />
        <Ground />
        <Characters />
        <Controller />
      </Canvas>
      <svg className="pose-overlay" aria-hidden="true">
        <JointHandles />
        <RotateGizmo />
      </svg>
    </div>
  );
}
