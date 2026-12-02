import { useEffect, useRef } from 'react';
import {
  getAnimalJointScreenPoints,
  getAnimalVersion,
  useAnimalPins,
  type AnimalJointScreenPoint,
} from '../character/AnimalFigure';
import { isEffectivelyHidden, isEffectivelyLocked } from '../doc/objectOps';
import { isAnimal } from '../doc/types';
import { getAnimalIkConfig } from '../rig/animalIk';
import { useScene } from '../store/sceneStore';
import { createFrameChangeDetector, onViewportFrame } from './viewportBridge';

/**
 * Crisp touch-friendly IK handle overlay for the active animal, mirroring `JointHandles`'s
 * screen-constant SVG dots. It draws:
 *   - a gold root dot on `hips` (the global node — drag moves the whole animal),
 *   - white/blue effector dots on paws/feet/hooves, wing tips, head, chest and the tail tip,
 *   - an amber pin ring on any pinned paw/foot.
 *
 * The overlay never takes pointer events (the canvas hit-tests via `pickAnimalJoint`); the
 * `data-testid` / `data-handle-kind` / `data-bone` attributes exist for tests and for Wave 10D's
 * `Viewport.tsx` wiring, which mounts this component beside `JointHandles`.
 */

export const ANIMAL_ROOT_COLOR = '#f59e0b';
export const ANIMAL_EFFECTOR_COLOR = 'rgba(240, 242, 245, 0.94)';
export const ANIMAL_ACCENT = '#ffa53a';
export const ANIMAL_PIN_COLOR = '#ffb020';
export const ANIMAL_HANDLE_PX = 14;
export const ANIMAL_HANDLE_SELECTED_PX = 20;

const SVG_NS = 'http://www.w3.org/2000/svg';

interface AnimalHandleNodes {
  dot: SVGCircleElement;
  ring: SVGCircleElement;
}

export function AnimalHandles() {
  const root = useRef<SVGGElement>(null);
  useEffect(() => {
    const g = root.current!;
    const nodes = new Map<string, AnimalHandleNodes>();
    const points: AnimalJointScreenPoint[] = [];
    const seen = new Set<string>();
    const changed = createFrameChangeDetector();

    return onViewportFrame((camera, size) => {
      const { doc, selection, poseMode, revision, activeObjectId } = useScene.getState();
      const activeId = selection?.objectId ?? activeObjectId ?? doc.order[0];
      const pins = useAnimalPins.getState().pins;
      const rawObj = activeId ? doc.objects[activeId] : undefined;

      if (!changed(camera, size, getAnimalVersion(), selection, doc.order, poseMode, revision, activeId, pins)) {
        return;
      }

      const isVisibleAnimal =
        rawObj && isAnimal(rawObj) && !isEffectivelyHidden(doc, activeId!) && !isEffectivelyLocked(doc, activeId!);
      if (!isVisibleAnimal || !activeId) {
        for (const [key, n] of nodes) {
          n.dot.remove();
          n.ring.remove();
          nodes.delete(key);
        }
        seen.clear();
        return;
      }

      const config = getAnimalIkConfig(rawObj.species);
      const handleSet = new Set<string>([
        config.root,
        ...Object.keys(config.limbs),
        ...Object.keys(config.aims),
        ...Object.values(config.aims).map((aim) => aim.handle),
      ]);
      const selBone = selection?.objectId === activeId ? selection.bone : null;
      const pts = getAnimalJointScreenPoints(activeId, camera, size, points);

      seen.clear();
      for (const p of pts) {
        if (!handleSet.has(p.bone)) continue;
        const key = `${activeId}:${p.bone}`;
        seen.add(key);

        let node = nodes.get(key);
        if (!node) {
          const dot = document.createElementNS(SVG_NS, 'circle');
          dot.setAttribute('data-testid', `animal-handle-${p.bone}`);
          dot.setAttribute('data-handle-kind', 'animal-ik');
          dot.setAttribute('data-object-id', activeId);
          dot.setAttribute('data-bone', p.bone);
          dot.setAttribute('stroke', 'rgba(16,18,22,0.85)');
          dot.setAttribute('stroke-width', '2');

          const ring = document.createElementNS(SVG_NS, 'circle');
          ring.setAttribute('data-part', 'pin-ring');
          ring.setAttribute('data-pin', key);
          ring.setAttribute('r', '13');
          ring.setAttribute('fill', 'none');
          ring.setAttribute('stroke', ANIMAL_PIN_COLOR);
          ring.setAttribute('stroke-width', '2.5');
          ring.setAttribute('stroke-opacity', '0.9');

          g.appendChild(ring);
          g.appendChild(dot);
          node = { dot, ring };
          nodes.set(key, node);
        }

        const visible = p.depth > 0;
        const isRoot = p.bone === config.root;
        const selected = selBone === p.bone;
        const pinned = Boolean(pins[activeId]?.[p.bone]);

        node.dot.style.display = visible ? '' : 'none';
        node.ring.style.display = visible && pinned ? '' : 'none';

        if (visible) {
          const px = selected ? ANIMAL_HANDLE_SELECTED_PX : ANIMAL_HANDLE_PX;
          node.dot.setAttribute('cx', p.x.toFixed(1));
          node.dot.setAttribute('cy', p.y.toFixed(1));
          node.dot.setAttribute('r', String((px + (isRoot ? 2 : 0)) / 2));
          node.dot.setAttribute(
            'fill',
            isRoot ? ANIMAL_ROOT_COLOR : selected ? ANIMAL_ACCENT : ANIMAL_EFFECTOR_COLOR,
          );
          node.dot.setAttribute('stroke', isRoot && selected ? '#ffffff' : 'rgba(16,18,22,0.85)');
          node.dot.setAttribute('stroke-width', isRoot && selected ? '2.5' : '2');
          node.dot.setAttribute('data-root', String(isRoot));
          node.dot.setAttribute('data-selected', String(selected));
          node.dot.setAttribute('data-pinned', String(pinned));
          node.ring.setAttribute('cx', p.x.toFixed(1));
          node.ring.setAttribute('cy', p.y.toFixed(1));
          if (selected && g.lastChild !== node.dot) g.appendChild(node.dot);
        }
      }

      for (const [key, node] of nodes) {
        if (!seen.has(key)) {
          node.dot.remove();
          node.ring.remove();
          nodes.delete(key);
        }
      }
    });
  }, []);

  return <g ref={root} data-testid="animal-handles" />;
}
