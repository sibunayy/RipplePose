import { useEffect, useRef } from 'react';
import { getJointScreenPoints, getSkeletonVersion, type JointScreenPoint } from '../character/Mannequin';
import { useScene } from '../store/sceneStore';
import { isJointShown } from './pickJoint';
import { createFrameChangeDetector, onViewportFrame } from './viewportBridge';

/** Visual diameters (CSS px); hits use HIT_RADIUS per pointer type, not these. */
export const HANDLE_PX = 14;
export const HANDLE_SELECTED_PX = 20;
export const HANDLE_HALO_PX = 34;
export const ACCENT = '#ffa53a';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Screen-constant joint dots for every character, drawn as an SVG overlay updated each frame (so
 * they never lag the camera) and transparent to pointer events. The selected joint is accent
 * coloured, larger and haloed; finger joints only appear once their hand is selected.
 */
export function JointHandles() {
  const root = useRef<SVGGElement>(null);
  useEffect(() => {
    const g = root.current!;
    const halo = g.querySelector<SVGCircleElement>('[data-part="halo"]')!;
    const dots = new Map<string, SVGCircleElement>();
    const points: JointScreenPoint[] = [];
    const seen = new Set<string>();
    const changed = createFrameChangeDetector();
    return onViewportFrame((camera, size) => {
      const { doc, selection } = useScene.getState();
      // Nothing moved (camera, skeletons, selection, characters): keep last frame's DOM.
      if (!changed(camera, size, getSkeletonVersion(), selection, doc.order)) return;
      seen.clear();
      halo.style.display = 'none';
      for (const objectId of doc.order) {
        const selBone = selection?.objectId === objectId ? selection.bone : null;
        for (const p of getJointScreenPoints(objectId, camera, size, points)) {
          const key = `${objectId}:${p.bone}`;
          seen.add(key);
          let dot = dots.get(key);
          if (!dot) {
            dot = document.createElementNS(SVG_NS, 'circle');
            dot.setAttribute('data-bone', key);
            dot.setAttribute('stroke', 'rgba(16,18,22,0.85)');
            dot.setAttribute('stroke-width', '2');
            g.appendChild(dot);
            dots.set(key, dot);
          }
          const visible = p.depth > 0 && isJointShown(p.bone, selBone);
          dot.style.display = visible ? '' : 'none';
          if (!visible) continue;
          const selected = selBone === p.bone;
          dot.setAttribute('cx', p.x.toFixed(1));
          dot.setAttribute('cy', p.y.toFixed(1));
          dot.setAttribute('r', String((selected ? HANDLE_SELECTED_PX : HANDLE_PX) / 2));
          dot.setAttribute('fill', selected ? ACCENT : 'rgba(240,242,245,0.92)');
          dot.setAttribute('data-selected', String(selected));
          if (selected) {
            halo.style.display = '';
            halo.setAttribute('cx', p.x.toFixed(1));
            halo.setAttribute('cy', p.y.toFixed(1));
            // Keep the selected dot drawn above its neighbours.
            if (g.lastChild !== dot) g.appendChild(dot);
          }
        }
      }
      for (const [key, dot] of dots) {
        if (!seen.has(key)) {
          dot.remove();
          dots.delete(key);
        }
      }
    });
  }, []);

  return (
    <g ref={root} data-testid="joint-handles">
      <circle data-part="halo" r={HANDLE_HALO_PX / 2} fill={ACCENT} fillOpacity={0.28} stroke={ACCENT} strokeOpacity={0.6} strokeWidth={2} style={{ display: 'none' }} />
    </g>
  );
}
