import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { getJointObject, getSkeletonVersion } from '../character/Mannequin';
import type { HumanBone } from '../rig/humanBones';
import { MIRROR } from '../rig/humanBones';
import type { WeightBrushMode } from '../rig/weightBrush';
import { setWeightPaintBoneAction } from '../ui/importActions';
import { useUi } from '../ui/uiStore';
import { createFrameChangeDetector, onViewportFrame } from './viewportBridge';

const SVG_NS = 'http://www.w3.org/2000/svg';
const NODE_HIT_RADIUS_PX = 18; // >= 36px touch target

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

interface BoneNodeSvg {
  group: SVGGElement;
  hitCircle: SVGCircleElement;
  ring: SVGCircleElement;
  dot: SVGCircleElement;
}

/**
 * SVG overlay rendered inside `<svg className="pose-overlay">` when `canvasTool === 'weight-paint'`.
 * Draws the translucent brush preview ring, clickable 3D bone nodes, and mirrored bone highlight dot.
 */
export function WeightPaintOverlay() {
  const rootRef = useRef<SVGGElement>(null);

  useEffect(() => {
    const g = rootRef.current!;
    const brushRing = g.querySelector<SVGCircleElement>('[data-part="brush-ring"]')!;
    const nodesContainer = g.querySelector<SVGGElement>('[data-part="bone-nodes"]')!;
    const mirrorBoneDot = g.querySelector<SVGCircleElement>('[data-part="mirror-bone-dot"]')!;
    const nodeMap = new Map<HumanBone, BoneNodeSvg>();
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

      // 2. Clickable 3D joint nodes for all available bones
      const availableSet = new Set(weightPaintUi.availableBones);
      for (const [bone, svg] of nodeMap) {
        if (!availableSet.has(bone)) {
          svg.group.style.display = 'none';
        }
      }

      for (const bone of weightPaintUi.availableBones) {
        let svg = nodeMap.get(bone);
        if (!svg) {
          const group = document.createElementNS(SVG_NS, 'g');
          group.setAttribute('data-testid', `wp-node-${bone}`);
          group.setAttribute('data-bone', bone);
          group.style.pointerEvents = 'auto';
          group.style.cursor = 'pointer';

          const hitCircle = document.createElementNS(SVG_NS, 'circle');
          hitCircle.setAttribute('r', String(NODE_HIT_RADIUS_PX));
          hitCircle.setAttribute('fill', 'transparent');

          const ring = document.createElementNS(SVG_NS, 'circle');
          ring.setAttribute('data-part', 'node-ring');
          ring.setAttribute('r', '10.5');
          ring.setAttribute('fill', 'none');
          ring.setAttribute('stroke', '#fbbf24');
          ring.setAttribute('stroke-width', '2.25');

          const dot = document.createElementNS(SVG_NS, 'circle');
          dot.setAttribute('data-part', 'node-dot');
          dot.setAttribute('stroke', '#101216');
          dot.setAttribute('stroke-width', '1.5');

          group.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            e.preventDefault();
            setWeightPaintBoneAction(bone);
          });

          group.appendChild(hitCircle);
          group.appendChild(ring);
          group.appendChild(dot);
          nodesContainer.appendChild(group);

          svg = { group, hitCircle, ring, dot };
          nodeMap.set(bone, svg);
        }

        const pt = projectBone(weightPaintUi.objectId, bone, camera, size);
        if (!pt) {
          svg.group.style.display = 'none';
          continue;
        }

        const isSelected = bone === weightPaintUi.activeBone;
        svg.group.style.display = '';
        svg.group.setAttribute('transform', `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
        svg.group.setAttribute('data-selected', String(isSelected));
        svg.group.style.opacity = isSelected ? '0.95' : '0.42';

        svg.ring.style.display = isSelected ? '' : 'none';
        svg.dot.setAttribute('r', isSelected ? '6' : '4.5');
        svg.dot.setAttribute('fill', isSelected ? '#fbbf24' : '#e2e8f0');

        if (isSelected && nodesContainer.lastChild !== svg.group) {
          nodesContainer.appendChild(svg.group);
        }
      }

      // 3. Mirrored bone dot when mirrorX is ON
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
        style={{ display: 'none', pointerEvents: 'none' }}
      />
      <g data-part="bone-nodes" />
      <circle
        data-part="mirror-bone-dot"
        r={5}
        fill="#f472b6"
        fillOpacity={0.85}
        stroke="#101216"
        strokeWidth={1.75}
        strokeDasharray="2 2"
        style={{ display: 'none', pointerEvents: 'none' }}
      />
    </g>
  );
}
