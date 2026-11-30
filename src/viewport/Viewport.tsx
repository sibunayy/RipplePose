import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Grid } from '@react-three/drei';
import { Mannequin, getCharacterBounds, getJointScreenPoints } from '../character/Mannequin';
import { HIT_RADIUS, createGestureArbiter, type HitTarget, type PointerSample } from '../input/gestureArbiter';
import { useCanvasInput, type IntentHandlers } from '../input/useCanvasInput';
import { useScene } from '../store/sceneStore';
import type { CameraState } from '../doc/types';
import { createCameraRig, type CameraRig } from './cameraRig';
import { setViewportBridge } from './viewportBridge';

export type ShadowQuality = 'high' | 'medium';
export const SHADOW_MAP_SIZE: Record<ShadowQuality, number> = { high: 2048, medium: 1024 };

/** Nearest joint of any character within the pointer type's hit radius, in front of the camera. */
function pickJointInline(camera: THREE.Camera, size: { width: number; height: number }, x: number, y: number, type: PointerSample['type']): HitTarget | null {
  let best: HitTarget | null = null;
  let bestD: number = HIT_RADIUS[type];
  let bestDepth = Infinity;
  for (const objectId of useScene.getState().doc.order) {
    for (const p of getJointScreenPoints(objectId, camera, size)) {
      if (p.depth <= 0) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD || (d === bestD && p.depth < bestDepth)) {
        best = { kind: 'joint', bone: p.bone, objectId };
        bestD = d;
        bestDepth = p.depth;
      }
    }
  }
  return best;
}

function sameCamera(a: CameraState, b: CameraState, eps = 1e-5) {
  const close = (u: readonly number[], v: readonly number[]) => u.every((x, i) => Math.abs(x - v[i]!) < eps);
  return close(a.position, b.position) && close(a.target, b.target) && Math.abs(a.fovDeg - b.fovDeg) < eps;
}

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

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

  useFrame((_, delta) => {
    rig?.update(delta);
  });

  // Pure state machine: safe to build during render.
  const arbiter = useMemo(
    () => createGestureArbiter((x, y, type) => pickJointInline(get().camera, get().size, x, y, type)),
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

  const handlers: IntentHandlers = {
    orbit: (i) => rig?.orbit(i.dx, i.dy),
    panZoom: (i) => rig?.panZoom(i.dx, i.dy, i.scale),
    wheelZoom: (i) => rig?.wheelZoom(i.delta),
    tap: (i) => {
      const hit = pickJointInline(get().camera, get().size, i.x, i.y, i.type);
      useScene.getState().select(hit?.kind === 'joint' ? { objectId: hit.objectId, bone: hit.bone } : null);
    },
    // Task 7 (gizmo + joint dragging) fills these in.
    handleDragStart: () => {},
    handleDrag: () => {},
    handleDragEnd: () => {},
    handleDragCancel: () => {},
    undo: () => useScene.getState().undo(),
    redo: () => useScene.getState().redo(),
    // Task 8 (radial / context menu) fills this in.
    contextMenu: () => {},
    gestureEnd: saveCamera,
  };
  useCanvasInput(canvas, arbiter, handlers);

  // F frames the selected joint's character, or the first character.
  useEffect(() => {
    if (!rig) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'f' && e.key !== 'F') return;
      if (e.metaKey || e.ctrlKey || e.altKey || isEditable(e.target)) return;
      const { selection, doc } = useScene.getState();
      const id = selection?.objectId ?? doc.order[0];
      const box = new THREE.Box3();
      if (!id || !getCharacterBounds(id, box)) return;
      e.preventDefault();
      rig.frame(box);
      // Save once the transition target is set; frame() works on end values.
      saveCamera();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rig, saveCamera]);

  useEffect(() => {
    setViewportBridge({ getCamera: () => get().camera, getSize: () => get().size });
    return () => setViewportBridge(null);
  }, [get]);

  return null;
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

function Characters() {
  const order = useScene((s) => s.doc.order);
  return (
    <>
      {order.map((id) => (
        <Suspense key={id} fallback={null}>
          <Mannequin objectId={id} />
        </Suspense>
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
        <color attach="background" args={['#1a1d22']} />
        <Lights quality={quality} />
        <Ground />
        <Characters />
        <Controller />
      </Canvas>
    </div>
  );
}
