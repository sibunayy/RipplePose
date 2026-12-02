import { useEffect, useRef } from 'react';
import {
  getAnimalJointScreenPoints,
  getAnimalVersion,
  type AnimalJointScreenPoint,
} from '../character/AnimalFigure';
import { getJointScreenPoints, getSkeletonVersion, type JointScreenPoint } from '../character/Mannequin';
import { isEffectivelyHidden, isEffectivelyLocked } from '../doc/objectOps';
import type { PinEffector } from '../doc/types';
import { characterIn, isAnimal } from '../doc/types';
import { HUMAN_BONES, type HumanBone } from '../rig/humanBones';
import { useScene } from '../store/sceneStore';
import {
  IK_EFFECTORS,
  getActivePoleScreenPoint,
  getIkHandleScreenPoints,
  ikUi,
  type IkHandleScreenPoint,
  type IkUiTarget,
} from './ikDrag';
import { isJointShown } from './pickJoint';
import { createFrameChangeDetector, onViewportFrame } from './viewportBridge';

/** Visual diameters (CSS px); hits use HIT_RADIUS per pointer type, not these. */
export const HANDLE_PX = 14;
export const HANDLE_SELECTED_PX = 20;
export const HANDLE_HALO_PX = 34;
export const ACCENT = '#ffa53a';
export const ROOT_COLOR = '#f59e0b';
export const PIN_COLOR = '#ffb020';
export const POLE_COLOR = '#4fd1ff';
export const HOVER_COLOR = '#ffe14d';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HUMAN_BONE_SET = new Set<string>(HUMAN_BONES);
const IK_EFFECTOR_SET = new Set<string>(IK_EFFECTORS);
const PIN_EFFECTORS: readonly PinEffector[] = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'];

function ikTargetKey(t: IkUiTarget | null): string {
  if (!t) return '';
  return t.kind === 'ikHandle' ? `ik:${t.objectId}:${t.effector}` : `pole:${t.objectId}:${t.limb}`;
}

interface IkBadgeNodes {
  group: SVGGElement;
  pinRing: SVGCircleElement;
  diamond: SVGRectElement;
}

interface PoleNodes {
  tether: SVGLineElement;
  ring: SVGCircleElement;
}

/**
 * Screen-constant joint dots, IK effector badges, pin rings, and active pole tether/handle for
 * every character, drawn as an SVG overlay updated each frame and transparent to pointer events.
 */
export function JointHandles() {
  const root = useRef<SVGGElement>(null);
  useEffect(() => {
    const g = root.current!;
    const halo = g.querySelector<SVGCircleElement>('[data-part="halo"]')!;
    const dots = new Map<string, SVGCircleElement>();
    const fkPins = new Map<string, SVGCircleElement>();
    const ikBadges = new Map<string, IkBadgeNodes>();
    const poles = new Map<string, PoleNodes>();
    const points: JointScreenPoint[] = [];
    const animalPoints: AnimalJointScreenPoint[] = [];
    const ikPoints: IkHandleScreenPoint[] = [];
    const seenDots = new Set<string>();
    const seenFkPins = new Set<string>();
    const seenIk = new Set<string>();
    const seenPoles = new Set<string>();
    const changed = createFrameChangeDetector();

    return onViewportFrame((camera, size) => {
      const { doc, selection, poseMode, revision, activeObjectId } = useScene.getState();
      const activeId = selection?.objectId ?? activeObjectId ?? doc.order[0];
      const hoverKey = ikTargetKey(ikUi.hover);
      const activeKey = ikTargetKey(ikUi.active);
      // Nothing moved (camera, skeletons, animals, selection, characters, mode, pins, hover): keep last frame's DOM.
      if (
        !changed(
          camera,
          size,
          getSkeletonVersion(),
          getAnimalVersion(),
          selection,
          doc.order,
          poseMode,
          revision,
          hoverKey,
          activeKey,
          activeId,
        )
      ) {
        return;
      }

      seenDots.clear();
      seenFkPins.clear();
      seenIk.clear();
      seenPoles.clear();
      halo.style.display = 'none';

      for (const objectId of doc.order) {
        if (isEffectivelyHidden(doc, objectId) || isEffectivelyLocked(doc, objectId)) continue;
        const rawObj = doc.objects[objectId];
        if (!rawObj) continue;

        if (isAnimal(rawObj)) {
          if (objectId !== activeId) continue;
          const selBone = selection?.objectId === objectId ? selection.bone : null;
          const aPts = getAnimalJointScreenPoints(objectId, camera, size, animalPoints);
          for (const p of aPts) {
            const key = `${objectId}:${p.bone}`;
            seenDots.add(key);
            let dot = dots.get(key);
            if (!dot) {
              dot = document.createElementNS(SVG_NS, 'circle');
              dot.setAttribute('data-bone', key);
              dot.setAttribute('stroke', 'rgba(16,18,22,0.85)');
              dot.setAttribute('stroke-width', '2');
              g.appendChild(dot);
              dots.set(key, dot);
            }
            const visible = p.depth > 0;
            dot.style.display = visible ? '' : 'none';
            const selected = selBone === p.bone;
            const isRoot = p.bone === 'hips';
            if (visible) {
              dot.setAttribute('cx', p.x.toFixed(1));
              dot.setAttribute('cy', p.y.toFixed(1));
              dot.setAttribute(
                'r',
                String(((selected ? HANDLE_SELECTED_PX : HANDLE_PX) + (isRoot ? 2 : 0)) / 2),
              );
              dot.setAttribute('fill', isRoot ? ROOT_COLOR : selected ? ACCENT : 'rgba(240,242,245,0.92)');
              dot.setAttribute('stroke', isRoot && selected ? '#ffffff' : 'rgba(16,18,22,0.85)');
              dot.setAttribute('stroke-width', isRoot && selected ? '2.5' : '2');
              dot.setAttribute('data-selected', String(selected));
              dot.setAttribute('data-root', String(isRoot));
            }
            if (selected && p.depth > 0) {
              halo.style.display = '';
              halo.setAttribute('cx', p.x.toFixed(1));
              halo.setAttribute('cy', p.y.toFixed(1));
              if (visible && g.lastChild !== dot) g.appendChild(dot);
            }
          }
          continue;
        }

        const obj = characterIn(doc, objectId);
        if (!obj) continue;
        /** Only the figure you are working on gets IK badges and full-strength handles. */
        const isActive = objectId === activeId;
        const selBone =
          selection?.objectId === objectId && HUMAN_BONE_SET.has(selection.bone)
            ? (selection.bone as HumanBone)
            : null;
        const jointPts = getJointScreenPoints(objectId, camera, size, points);

        for (const p of jointPts) {
          const key = `${objectId}:${p.bone}`;
          seenDots.add(key);
          let dot = dots.get(key);
          if (!dot) {
            dot = document.createElementNS(SVG_NS, 'circle');
            dot.setAttribute('data-bone', key);
            dot.setAttribute('stroke', 'rgba(16,18,22,0.85)');
            dot.setAttribute('stroke-width', '2');
            g.appendChild(dot);
            dots.set(key, dot);
          }

          // Only the active figure's hands/feet hand over to IK badges; others keep their joint dots.
          const hiddenByIk = poseMode === 'ik' && isActive && IK_EFFECTOR_SET.has(p.bone);
          const visible = p.depth > 0 && isJointShown(p.bone, selBone) && !hiddenByIk;
          dot.style.display = visible ? '' : 'none';
          const selected = selBone === p.bone;
          const isRoot = p.bone === 'hips';

          if (visible) {
            const basePx = selected ? HANDLE_SELECTED_PX : isActive ? HANDLE_PX : HANDLE_PX - 4;
            dot.setAttribute('cx', p.x.toFixed(1));
            dot.setAttribute('cy', p.y.toFixed(1));
            dot.setAttribute('r', String((basePx + (isRoot ? 2 : 0)) / 2));
            dot.setAttribute(
              'fill',
              isRoot
                ? isActive
                  ? ROOT_COLOR
                  : 'rgba(245, 158, 11, 0.55)'
                : selected
                  ? ACCENT
                  : isActive
                    ? 'rgba(240,242,245,0.92)'
                    : 'rgba(240,242,245,0.42)',
            );
            dot.setAttribute('stroke', isRoot && selected ? '#ffffff' : 'rgba(16,18,22,0.85)');
            dot.setAttribute('stroke-width', isRoot && selected ? '2.5' : '2');
            dot.setAttribute('data-selected', String(selected));
            dot.setAttribute('data-root', String(isRoot));
          }

          if (selected && p.depth > 0) {
            halo.style.display = '';
            halo.setAttribute('cx', p.x.toFixed(1));
            halo.setAttribute('cy', p.y.toFixed(1));
            if (visible && g.lastChild !== dot) g.appendChild(dot);
          }
        }

        // In FK mode, show subtle amber pin rings on pinned hands/feet so pin state stays visible.
        if (poseMode === 'fk' && isActive) {
          for (const eff of PIN_EFFECTORS) {
            if (!obj.pins[eff]?.pinned) continue;
            const jp = jointPts.find((q) => q.bone === eff);
            if (!jp || !(jp.depth > 0)) continue;
            const key = `${objectId}:${eff}`;
            seenFkPins.add(key);
            let ring = fkPins.get(key);
            if (!ring) {
              ring = document.createElementNS(SVG_NS, 'circle');
              ring.setAttribute('data-part', 'pin-ring');
              ring.setAttribute('data-pin', key);
              ring.setAttribute('r', '13');
              ring.setAttribute('fill', 'none');
              ring.setAttribute('stroke', PIN_COLOR);
              ring.setAttribute('stroke-width', '2.5');
              ring.setAttribute('stroke-opacity', '0.9');
              g.appendChild(ring);
              fkPins.set(key, ring);
            }
            ring.style.display = '';
            ring.setAttribute('cx', jp.x.toFixed(1));
            ring.setAttribute('cy', jp.y.toFixed(1));
          }
        }

        if (poseMode === 'ik' && isActive) {
          // Active limb pole handle + dashed tether (drawn under IK badges).
          const pole = getActivePoleScreenPoint(objectId, selection, camera, size);
          if (pole && pole.depth > 0 && pole.anchorDepth > 0) {
            const key = `${objectId}:${pole.limb}`;
            seenPoles.add(key);
            let nodes = poles.get(key);
            if (!nodes) {
              const tether = document.createElementNS(SVG_NS, 'line');
              tether.setAttribute('data-part', 'pole-tether');
              tether.setAttribute('stroke', POLE_COLOR);
              tether.setAttribute('stroke-width', '1.75');
              tether.setAttribute('stroke-dasharray', '4 4');
              tether.setAttribute('stroke-opacity', '0.78');
              tether.setAttribute('stroke-linecap', 'round');

              const ring = document.createElementNS(SVG_NS, 'circle');
              ring.setAttribute('data-testid', `pole-handle-${pole.limb}`);
              ring.setAttribute('data-object-id', objectId);
              ring.setAttribute('data-limb', pole.limb);
              ring.setAttribute('fill', 'rgba(16, 22, 30, 0.72)');
              ring.setAttribute('stroke-width', '2.5');

              g.appendChild(tether);
              g.appendChild(ring);
              nodes = { tether, ring };
              poles.set(key, nodes);
            }

            const poleKey = `pole:${objectId}:${pole.limb}`;
            const isActive = activeKey === poleKey;
            const isHover = hoverKey === poleKey;
            const state = isActive ? 'active' : isHover ? 'hover' : 'idle';

            nodes.tether.style.display = '';
            nodes.tether.setAttribute('x1', pole.anchorX.toFixed(1));
            nodes.tether.setAttribute('y1', pole.anchorY.toFixed(1));
            nodes.tether.setAttribute('x2', pole.x.toFixed(1));
            nodes.tether.setAttribute('y2', pole.y.toFixed(1));

            nodes.ring.style.display = '';
            nodes.ring.setAttribute('data-testid', `pole-handle-${pole.limb}`);
            nodes.ring.setAttribute('data-limb', pole.limb);
            nodes.ring.setAttribute('data-state', state);
            nodes.ring.setAttribute('cx', pole.x.toFixed(1));
            nodes.ring.setAttribute('cy', pole.y.toFixed(1));
            nodes.ring.setAttribute('r', isActive || isHover ? '9' : '8');
            nodes.ring.setAttribute('stroke', state === 'idle' ? POLE_COLOR : HOVER_COLOR);
          }

          // IK effector badges (7 effectors).
          for (const p of getIkHandleScreenPoints(objectId, camera, size, ikPoints)) {
            const key = `${objectId}:${p.effector}`;
            seenIk.add(key);
            let nodes = ikBadges.get(key);
            if (!nodes) {
              const group = document.createElementNS(SVG_NS, 'g');
              group.setAttribute('data-testid', `ik-handle-${p.effector}`);
              group.setAttribute('data-object-id', objectId);
              group.setAttribute('data-effector', p.effector);

              const pinRing = document.createElementNS(SVG_NS, 'circle');
              pinRing.setAttribute('data-part', 'pin-ring');
              pinRing.setAttribute('r', '15');
              pinRing.setAttribute('fill', 'none');
              pinRing.setAttribute('stroke', PIN_COLOR);
              pinRing.setAttribute('stroke-width', '2.5');

              const diamond = document.createElementNS(SVG_NS, 'rect');
              diamond.setAttribute('data-part', 'badge');
              diamond.setAttribute('rx', '4');
              diamond.setAttribute('stroke-width', '2');
              diamond.setAttribute('transform', 'rotate(45)');

              group.appendChild(pinRing);
              group.appendChild(diamond);
              g.appendChild(group);
              nodes = { group, pinRing, diamond };
              ikBadges.set(key, nodes);
            }

            const visible = p.depth > 0;
            nodes.group.style.display = visible ? '' : 'none';
            if (!visible) continue;

            const selected = selBone === p.effector;
            const isRoot = p.effector === 'hips';
            const ikKey = `ik:${objectId}:${p.effector}`;
            const isActive = activeKey === ikKey;
            const isHover = hoverKey === ikKey;
            const state = isActive ? 'active' : isHover ? 'hover' : selected ? 'selected' : 'idle';
            const sizePx = (selected || isActive || isHover ? 20 : 16) + (isRoot ? 2 : 0);
            const half = sizePx / 2;

            nodes.group.setAttribute('transform', `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`);
            nodes.group.setAttribute('data-pinned', String(p.pinned));
            nodes.group.setAttribute('data-selected', String(selected));
            nodes.group.setAttribute('data-state', state);
            nodes.group.setAttribute('data-root', String(isRoot));

            nodes.pinRing.style.display = p.pinned ? '' : 'none';
            nodes.diamond.setAttribute('x', String(-half));
            nodes.diamond.setAttribute('y', String(-half));
            nodes.diamond.setAttribute('width', String(sizePx));
            nodes.diamond.setAttribute('height', String(sizePx));
            nodes.diamond.setAttribute(
              'fill',
              isActive || isHover
                ? HOVER_COLOR
                : isRoot
                  ? ROOT_COLOR
                  : selected
                    ? ACCENT
                    : p.pinned
                      ? 'rgba(255, 224, 160, 0.96)'
                      : 'rgba(240, 242, 245, 0.94)',
            );
            nodes.diamond.setAttribute(
              'stroke',
              isRoot && selected ? '#ffffff' : p.pinned ? PIN_COLOR : 'rgba(16, 18, 22, 0.88)',
            );
            nodes.diamond.setAttribute('stroke-width', isRoot && selected ? '2.5' : '2');

            if (selected && g.lastChild !== nodes.group) g.appendChild(nodes.group);
          }
        }
      }

      for (const [key, dot] of dots) {
        if (!seenDots.has(key)) {
          dot.remove();
          dots.delete(key);
        }
      }
      for (const [key, ring] of fkPins) {
        if (!seenFkPins.has(key)) {
          ring.remove();
          fkPins.delete(key);
        }
      }
      for (const [key, nodes] of ikBadges) {
        if (!seenIk.has(key)) {
          nodes.group.remove();
          ikBadges.delete(key);
        }
      }
      for (const [key, nodes] of poles) {
        if (!seenPoles.has(key)) {
          nodes.tether.remove();
          nodes.ring.remove();
          poles.delete(key);
        }
      }
    });
  }, []);

  return (
    <g ref={root} data-testid="joint-handles">
      <circle
        data-part="halo"
        r={HANDLE_HALO_PX / 2}
        fill={ACCENT}
        fillOpacity={0.28}
        stroke={ACCENT}
        strokeOpacity={0.6}
        strokeWidth={2}
        style={{ display: 'none' }}
      />
    </g>
  );
}
