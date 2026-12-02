import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { AUTO_RIG_MARKER_IDS, type AutoRigMarkerId, type AutoRigMarkers } from '../doc/types';
import { loadModelFromBytes } from '../import/modelLoader';
import { disposeObject3D, normalizeImportedModel } from '../import/normalizeModel';
import { loadAssetBlob } from '../persist/assetStore';
import { isMobileUA } from '../platform/quality';
import { AUTO_RIG_MARKER_META, getAutoRigConfig } from '../rig/autoRig';
import { useUi } from '../ui/uiStore';
import { createFrameChangeDetector, onViewportFrame } from './viewportBridge';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MARKER_PICK_RADIUS_PX = 28;
const HIT_TARGET_RADIUS_PX = 22; // 44x44px minimum touch target

const SKELETON_EDGES: ReadonlyArray<readonly [AutoRigMarkerId, AutoRigMarkerId]> = [
  ['groin', 'neck'],
  ['neck', 'chin'],
  ['neck', 'leftShoulder'],
  ['leftShoulder', 'leftElbow'],
  ['leftElbow', 'leftWrist'],
  ['neck', 'rightShoulder'],
  ['rightShoulder', 'rightElbow'],
  ['rightElbow', 'rightWrist'],
  ['groin', 'leftKnee'],
  ['leftKnee', 'leftAnkle'],
  ['groin', 'rightKnee'],
  ['rightKnee', 'rightAnkle'],
];

const tmpWorld = new THREE.Vector3();
const tmpView = new THREE.Vector3();

function projectMarker(
  pos: readonly [number, number, number],
  camera: THREE.Camera,
  size: { width: number; height: number },
): { x: number; y: number; depth: number } {
  tmpWorld.set(pos[0], pos[1], pos[2]);
  tmpView.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
  const depth = -tmpView.z;
  tmpWorld.project(camera);
  return {
    x: ((tmpWorld.x + 1) / 2) * size.width,
    y: ((1 - tmpWorld.y) / 2) * size.height,
    depth,
  };
}

/**
 * Finds the closest projected auto-rig marker within 28px touch radius of `(screenX, screenY)`.
 */
export function pickAutoRigMarkerAt(
  screenX: number,
  screenY: number,
  camera: THREE.Camera,
  size: { width: number; height: number },
  markers: AutoRigMarkers,
): AutoRigMarkerId | null {
  if (size.width <= 0 || size.height <= 0) return null;
  camera.updateMatrixWorld();

  let bestId: AutoRigMarkerId | null = null;
  let bestDist = MARKER_PICK_RADIUS_PX;

  for (const id of AUTO_RIG_MARKER_IDS) {
    const pos = markers[id];
    if (!pos) continue;
    const p = projectMarker(pos, camera, size);
    if (!(p.depth > 0)) continue;
    const d = Math.hypot(p.x - screenX, p.y - screenY);
    if (d <= bestDist) {
      bestDist = d;
      bestId = id;
    }
  }

  return bestId;
}

/**
 * Rendered inside `<Canvas>` when `autoRigUi !== null`.
 * Loads and normalizes the unrigged model at `(0, 0, 0)` for marker raycasting,
 * and draws a subtle 3D glowing skeleton preview connecting the 13 markers.
 */
export function AutoRigPreviewMesh() {
  const autoRigUi = useUi((s) => s.autoRigUi);
  const assetId = autoRigUi?.assetId ?? null;
  const format = autoRigUi?.format ?? null;
  const filename = autoRigUi?.originalFilename ?? undefined;
  const markers = autoRigUi?.markers ?? null;

  const [previewRoot, setPreviewRoot] = useState<THREE.Group | null>(null);

  useEffect(() => {
    if (!assetId || !format) {
      setPreviewRoot(null);
      return;
    }

    let cancelled = false;
    let loadedWrapper: THREE.Group | null = null;

    const isMobile =
      typeof navigator !== 'undefined' &&
      isMobileUA(navigator.userAgent ?? '', navigator.maxTouchPoints ?? 0);

    (async () => {
      try {
        const bytes = await loadAssetBlob(assetId);
        if (cancelled || !bytes) return;
        const raw = await loadModelFromBytes(bytes, format, filename);
        if (cancelled) {
          disposeObject3D(raw.root);
          return;
        }
        const normalized = normalizeImportedModel(raw.root, {
          asCharacter: true,
          maxTextureDim: isMobile ? 2048 : 4096,
        });
        if (cancelled) {
          disposeObject3D(normalized.wrapper);
          return;
        }
        loadedWrapper = normalized.wrapper;
        setPreviewRoot(normalized.wrapper);
      } catch (err) {
        if (!cancelled) {
          console.warn('AutoRigPreviewMesh load failed', err);
          setPreviewRoot(null);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (loadedWrapper) {
        disposeObject3D(loadedWrapper);
        loadedWrapper = null;
      }
      setPreviewRoot(null);
    };
  }, [assetId, format, filename]);

  const lineGeometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 6), 3));
    return geom;
  }, []);

  const lineMaterial = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#7dd3fc',
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      lineGeometry.dispose();
      lineMaterial.dispose();
    };
  }, [lineGeometry, lineMaterial]);

  useEffect(() => {
    if (!markers) return;
    const posAttr = lineGeometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const config = getAutoRigConfig(markers);

    let edgeCount = 0;
    if (config.preset === 'chain' && config.chainNodes && config.chainNodes.length >= 2) {
      const nodes = config.chainNodes;
      edgeCount = Math.min(64, nodes.length - 1);
      for (let i = 0; i < edgeCount; i++) {
        const a = nodes[i]!.pos;
        const b = nodes[i + 1]!.pos;
        const base = i * 6;
        arr[base] = a[0];
        arr[base + 1] = a[1];
        arr[base + 2] = a[2];
        arr[base + 3] = b[0];
        arr[base + 4] = b[1];
        arr[base + 5] = b[2];
      }
    } else {
      edgeCount = SKELETON_EDGES.length;
      for (let i = 0; i < SKELETON_EDGES.length; i++) {
        const [aId, bId] = SKELETON_EDGES[i]!;
        const a = markers[aId];
        const b = markers[bId];
        const base = i * 6;
        arr[base] = a[0];
        arr[base + 1] = a[1];
        arr[base + 2] = a[2];
        arr[base + 3] = b[0];
        arr[base + 4] = b[1];
        arr[base + 5] = b[2];
      }
      const extras = config.extraNodes ?? [];
      for (let j = 0; j < extras.length && edgeCount < 64; j++) {
        const ex = extras[j]!;
        const a = markers.groin;
        const b = ex.pos;
        const base = edgeCount * 6;
        arr[base] = a[0];
        arr[base + 1] = a[1];
        arr[base + 2] = a[2];
        arr[base + 3] = b[0];
        arr[base + 4] = b[1];
        arr[base + 5] = b[2];
        edgeCount++;
      }
    }

    lineGeometry.setDrawRange(0, edgeCount * 2);
    posAttr.needsUpdate = true;
    lineGeometry.computeBoundingSphere();
  }, [markers, lineGeometry]);

  if (!autoRigUi) return null;

  return (
    <group position={[0, 0, 0]}>
      {previewRoot && (
        <group userData={{ autoRigPreviewRoot: true, lookRole: 'subject' }}>
          <primitive object={previewRoot} />
        </group>
      )}
      <lineSegments
        geometry={lineGeometry}
        material={lineMaterial}
        frustumCulled={false}
        renderOrder={10}
        userData={{ lookRole: 'helper' }}
      />
    </group>
  );
}

interface MarkerSvgNodes {
  group: SVGGElement;
  hitCircle: SVGCircleElement;
  activeRing: SVGCircleElement;
  pin: SVGCircleElement;
  pillBg: SVGRectElement;
  pillText: SVGTextElement;
}

/**
 * SVG overlay rendered inside `<svg className="pose-overlay">` when `autoRigUi !== null`.
 * Projects the 13 auto-rig markers to 2D screen coordinates every frame.
 */
export function AutoRigMarkerOverlay() {
  const rootRef = useRef<SVGGElement>(null);

  useEffect(() => {
    const g = rootRef.current!;
    const nodesById = new Map<AutoRigMarkerId, MarkerSvgNodes>();
    const chainNodesById = new Map<string, MarkerSvgNodes>();
    const changed = createFrameChangeDetector();

    return onViewportFrame((camera, size) => {
      const autoRigUi = useUi.getState().autoRigUi;
      if (!changed(camera, size, autoRigUi)) return;

      if (!autoRigUi || size.width <= 0 || size.height <= 0) {
        g.style.display = 'none';
        return;
      }

      g.style.display = '';
      camera.updateMatrixWorld();

      const config = getAutoRigConfig(autoRigUi.markers);
      const isChain = config.preset === 'chain' && Boolean(config.chainNodes?.length);

      for (const id of AUTO_RIG_MARKER_IDS) {
        let nodes = nodesById.get(id);
        if (!nodes) {
          const group = document.createElementNS(SVG_NS, 'g');
          group.setAttribute('data-testid', `autorig-marker-${id}`);
          group.setAttribute('data-marker-id', id);

          const hitCircle = document.createElementNS(SVG_NS, 'circle');
          hitCircle.setAttribute('r', String(HIT_TARGET_RADIUS_PX));
          hitCircle.setAttribute('fill', 'transparent');

          const activeRing = document.createElementNS(SVG_NS, 'circle');
          activeRing.setAttribute('data-part', 'active-ring');
          activeRing.setAttribute('r', '15');
          activeRing.setAttribute('fill', 'none');
          activeRing.setAttribute('stroke', '#ffffff');
          activeRing.setAttribute('stroke-width', '2.5');
          activeRing.setAttribute('stroke-opacity', '0.95');

          const pin = document.createElementNS(SVG_NS, 'circle');
          pin.setAttribute('data-part', 'pin');

          const pillBg = document.createElementNS(SVG_NS, 'rect');
          pillBg.setAttribute('data-part', 'label-bg');
          pillBg.setAttribute('rx', '6');
          pillBg.setAttribute('ry', '6');
          pillBg.setAttribute('height', '20');
          pillBg.setAttribute('y', '-38');
          pillBg.setAttribute('fill', 'rgba(16, 18, 22, 0.88)');
          pillBg.setAttribute('stroke', 'rgba(255, 255, 255, 0.45)');
          pillBg.setAttribute('stroke-width', '1');

          const pillText = document.createElementNS(SVG_NS, 'text');
          pillText.setAttribute('data-part', 'label-text');
          pillText.setAttribute('y', '-24');
          pillText.setAttribute('text-anchor', 'middle');
          pillText.setAttribute('fill', '#ffffff');
          pillText.setAttribute('font-size', '11');
          pillText.setAttribute('font-weight', '600');
          pillText.setAttribute('font-family', 'system-ui, -apple-system, sans-serif');
          pillText.textContent = AUTO_RIG_MARKER_META[id].label;

          group.appendChild(hitCircle);
          group.appendChild(activeRing);
          group.appendChild(pin);
          group.appendChild(pillBg);
          group.appendChild(pillText);
          g.appendChild(group);

          nodes = { group, hitCircle, activeRing, pin, pillBg, pillText };
          nodesById.set(id, nodes);
        }

        if (isChain) {
          nodes.group.style.display = 'none';
          continue;
        }

        const pos = autoRigUi.markers[id];
        const projected = projectMarker(pos, camera, size);
        const visible = projected.depth > 0;
        nodes.group.style.display = visible ? '' : 'none';
        if (!visible) continue;

        const isActive = autoRigUi.activeMarker === id;
        const isPlaced = Boolean(autoRigUi.placed[id]);
        const meta = AUTO_RIG_MARKER_META[id];

        nodes.group.setAttribute(
          'transform',
          `translate(${projected.x.toFixed(1)}, ${projected.y.toFixed(1)})`,
        );
        nodes.group.setAttribute('data-active', String(isActive));
        nodes.group.setAttribute('data-placed', String(isPlaced));

        nodes.activeRing.style.display = isActive ? '' : 'none';
        nodes.pin.setAttribute('r', isActive ? '9' : '7');

        if (isPlaced) {
          nodes.pin.setAttribute('fill', meta.color);
          nodes.pin.setAttribute('fill-opacity', '0.94');
          nodes.pin.setAttribute('stroke', 'rgba(16, 18, 22, 0.9)');
          nodes.pin.setAttribute('stroke-width', '2');
          nodes.pin.removeAttribute('stroke-dasharray');
        } else {
          nodes.pin.setAttribute('fill', meta.color);
          nodes.pin.setAttribute('fill-opacity', '0.24');
          nodes.pin.setAttribute('stroke', meta.color);
          nodes.pin.setAttribute('stroke-width', '2');
          nodes.pin.setAttribute('stroke-dasharray', '3 3');
        }

        nodes.pillBg.style.display = isActive ? '' : 'none';
        nodes.pillText.style.display = isActive ? '' : 'none';
        if (isActive) {
          const approxW = Math.max(44, meta.label.length * 6.8 + 14);
          nodes.pillBg.setAttribute('x', String((-approxW / 2).toFixed(1)));
          nodes.pillBg.setAttribute('width', String(approxW.toFixed(1)));
          if (g.lastChild !== nodes.group) g.appendChild(nodes.group);
        }
      }

      // Render chain nodes when preset === 'chain'
      const chainList = isChain ? (config.chainNodes ?? []) : [];
      const activeChainIds = new Set(chainList.map((n) => n.id));
      for (const [cid, cNodes] of chainNodesById) {
        if (!activeChainIds.has(cid)) {
          cNodes.group.style.display = 'none';
        }
      }
      for (const node of chainList) {
        let cNodes = chainNodesById.get(node.id);
        if (!cNodes) {
          const group = document.createElementNS(SVG_NS, 'g');
          group.setAttribute('data-testid', `autorig-chain-node-${node.id}`);
          const hitCircle = document.createElementNS(SVG_NS, 'circle');
          hitCircle.setAttribute('r', String(HIT_TARGET_RADIUS_PX));
          hitCircle.setAttribute('fill', 'transparent');
          const activeRing = document.createElementNS(SVG_NS, 'circle');
          activeRing.setAttribute('r', '14');
          activeRing.setAttribute('fill', 'none');
          activeRing.setAttribute('stroke', '#ffffff');
          activeRing.setAttribute('stroke-width', '2');
          activeRing.style.display = 'none';
          const pin = document.createElementNS(SVG_NS, 'circle');
          pin.setAttribute('r', '7.5');
          pin.setAttribute('fill', '#38bdf8');
          pin.setAttribute('fill-opacity', '0.92');
          pin.setAttribute('stroke', 'rgba(16, 18, 22, 0.9)');
          pin.setAttribute('stroke-width', '2');
          const pillBg = document.createElementNS(SVG_NS, 'rect');
          pillBg.style.display = 'none';
          const pillText = document.createElementNS(SVG_NS, 'text');
          pillText.setAttribute('y', '-14');
          pillText.setAttribute('text-anchor', 'middle');
          pillText.setAttribute('fill', '#ffffff');
          pillText.setAttribute('font-size', '11');
          pillText.setAttribute('font-weight', '600');
          pillText.setAttribute('font-family', 'system-ui, -apple-system, sans-serif');
          group.appendChild(hitCircle);
          group.appendChild(activeRing);
          group.appendChild(pin);
          group.appendChild(pillBg);
          group.appendChild(pillText);
          g.appendChild(group);
          cNodes = { group, hitCircle, activeRing, pin, pillBg, pillText };
          chainNodesById.set(node.id, cNodes);
        }
        const projected = projectMarker(node.pos, camera, size);
        const visible = projected.depth > 0;
        cNodes.group.style.display = visible ? '' : 'none';
        if (!visible) continue;
        cNodes.group.setAttribute('transform', `translate(${projected.x.toFixed(1)}, ${projected.y.toFixed(1)})`);
        cNodes.pillText.textContent = node.label;
      }
    });
  }, []);

  return <g ref={rootRef} data-testid="autorig-marker-overlay" style={{ display: 'none' }} />;
}
