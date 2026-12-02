import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { getJointObject, getSkeletonVersion } from '../character/Mannequin';
import { MIRROR } from '../rig/humanBones';
import type { WeightBrushMode } from '../rig/weightBrush';
import { useUi } from '../ui/uiStore';
import { createFrameChangeDetector, onViewportFrame } from './viewportBridge';

const BRUSH_COLORS: Record<WeightBrushMode, string> = {
  add: '#22d3ee',
  subtract: '#fb7185',
  smooth: '#fbbf24',
};

/** Mutable brush cursor state updated by Viewport pointer handlers (avoids React re-renders). */
export const weightPaintCursor: {
  visible: boolean;
  screenX: number;
  screenY: number;
  depth: number;
} = {
  visible: false,
  screenX: 0,
  screenY: 0,
  depth: 0,
};

const tmpWorld = new THREE.Vector3();
const tmpView = new THREE.Vector3();

function worldPerPx(camera: THREE.Camera, size: { width: number; height: number }, depth: number): number {
  if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
    const c = camera as THREE.PerspectiveCamera;
    return (2 * depth * Math.tan(THREE.MathUtils.degToRad(c.fov) / 2)) / c.zoom / size.height;
  }
  const o = camera as THREE.OrthographicCamera;
  return (o.top - o.bottom) / o.zoom / size.height;
}

function projectBone(
  objectId: string,
  bone: Parameters<typeof getJointObject>[1],
  camera: THREE.Camera,
  size: { width: number; height: number },
): { x: number; y: number; depth: number } | null {
  const joint = getJointObject(objectId, bone);
  if (!joint) return null;
  joint.updateWorldMatrix(true, false);
  joint.getWorldPosition(tmpWorld);
  tmpView.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
  const depth = -tmpView.z;
  if (!(depth > 0)) return null;
  tmpWorld.project(camera);
  return {
    x: ((tmpWorld.x + 1) / 2) * size.width,
    y: ((1 - tmpWorld.y) / 2) * size.height,
    depth,
  };
}

/**
 * SVG overlay rendered inside `<svg className="pose-overlay">` when `canvasTool === 'weight-paint'`.
 * Draws the translucent brush preview ring and the active (+ mirrored) bone highlight dots.
 */
export function WeightPaintOverlay() {
  const rootRef = useRef<SVGGElement>(null);

  useEffect(() => {
    const g = rootRef.current!;
    const brushRing = g.querySelector<SVGCircleElement>('[data-part="brush-ring"]')!;
    const activeBoneDot = g.querySelector<SVGCircleElement>('[data-part="active-bone-dot"]')!;
    const activeBoneHalo = g.querySelector<SVGCircleElement>('[data-part="active-bone-halo"]')!;
    const mirrorBoneDot = g.querySelector<SVGCircleElement>('[data-part="mirror-bone-dot"]')!;
    const changed = createFrameChangeDetector();

    return onViewportFrame((camera, size) => {
      const { canvasTool, weightPaintUi } = useUi.getState();
      const cursorKey = weightPaintCursor.visible
        ? `${weightPaintCursor.screenX.toFixed(1)}:${weightPaintCursor.screenY.toFixed(1)}:${weightPaintCursor.depth.toFixed(3)}`
        : 'hidden';

      if (
        !changed(
          camera,
          size,
          canvasTool,
          weightPaintUi,
          getSkeletonVersion(),
          cursorKey,
        )
      ) {
        return;
      }

      if (canvasTool !== 'weight-paint' || !weightPaintUi || size.width <= 0 || size.height <= 0) {
        g.style.display = 'none';
        return;
      }

      g.style.display = '';
      camera.updateMatrixWorld();

      // 1. Brush preview ring
      if (weightPaintCursor.visible && weightPaintCursor.depth > 0) {
        const wpp = Math.max(1e-5, worldPerPx(camera, size, weightPaintCursor.depth));
        const rPx = Math.min(300, Math.max(6, weightPaintUi.radius / wpp));
        const color = BRUSH_COLORS[weightPaintUi.mode];
        brushRing.style.display = '';
        brushRing.setAttribute('cx', weightPaintCursor.screenX.toFixed(1));
        brushRing.setAttribute('cy', weightPaintCursor.screenY.toFixed(1));
        brushRing.setAttribute('r', rPx.toFixed(1));
        brushRing.setAttribute('stroke', color);
        brushRing.setAttribute('fill', color);
      } else {
        brushRing.style.display = 'none';
      }

      // 2. Active bone dot (+ mirrored bone dot when mirrorX is ON)
      const activePt = projectBone(weightPaintUi.objectId, weightPaintUi.activeBone, camera, size);
      if (activePt) {
        activeBoneHalo.style.display = '';
        activeBoneHalo.setAttribute('cx', activePt.x.toFixed(1));
        activeBoneHalo.setAttribute('cy', activePt.y.toFixed(1));

        activeBoneDot.style.display = '';
        activeBoneDot.setAttribute('cx', activePt.x.toFixed(1));
        activeBoneDot.setAttribute('cy', activePt.y.toFixed(1));
      } else {
        activeBoneHalo.style.display = 'none';
        activeBoneDot.style.display = 'none';
      }

      const mirrorBone = weightPaintUi.mirrorX ? MIRROR[weightPaintUi.activeBone] : undefined;
      const mirrorPt =
        mirrorBone && mirrorBone !== weightPaintUi.activeBone
          ? projectBone(weightPaintUi.objectId, mirrorBone, camera, size)
          : null;

      if (mirrorPt) {
        mirrorBoneDot.style.display = '';
        mirrorBoneDot.setAttribute('cx', mirrorPt.x.toFixed(1));
        mirrorBoneDot.setAttribute('cy', mirrorPt.y.toFixed(1));
      } else {
        mirrorBoneDot.style.display = 'none';
      }
    });
  }, []);

  return (
    <g ref={rootRef} data-testid="weight-paint-overlay" style={{ display: 'none' }}>
      <circle
        data-part="brush-ring"
        fillOpacity={0.14}
        strokeWidth={2}
        strokeOpacity={0.9}
        style={{ display: 'none' }}
      />
      <circle
        data-part="active-bone-halo"
        r={11}
        fill="none"
        stroke="#ffffff"
        strokeWidth={2}
        strokeOpacity={0.9}
        style={{ display: 'none' }}
      />
      <circle
        data-part="active-bone-dot"
        r={5}
        fill="#22d3ee"
        stroke="#101216"
        strokeWidth={1.75}
        style={{ display: 'none' }}
      />
      <circle
        data-part="mirror-bone-dot"
        r={5}
        fill="#f472b6"
        fillOpacity={0.85}
        stroke="#101216"
        strokeWidth={1.75}
        strokeDasharray="2 2"
        style={{ display: 'none' }}
      />
    </g>
  );
}
