import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useScene } from '../store/sceneStore';
import { focalLengthToFovDeg } from './cameraMath';

const _pos = new THREE.Vector3();
const _target = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _altUp = new THREE.Vector3(0, 0, 1);
const _lookMat = new THREE.Matrix4();

function buildFrustumPositions(
  projection: 'perspective' | 'orthographic',
  focalLengthMm: number,
  orthoHeight: number,
  aspect: number,
): Float32Array {
  const near = 0.14;
  const far = 0.72;

  let nw: number;
  let nh: number;
  let fw: number;
  let fh: number;

  if (projection === 'orthographic') {
    const hh = THREE.MathUtils.clamp(orthoHeight * 0.2, 0.12, 0.9);
    const hw = hh * aspect;
    nh = hh;
    nw = hw;
    fh = hh;
    fw = hw;
  } else {
    const fovRad = THREE.MathUtils.degToRad(focalLengthToFovDeg(focalLengthMm));
    const tanHalf = Math.tan(fovRad / 2);
    nh = near * tanHalf;
    nw = nh * aspect;
    fh = far * tanHalf;
    fw = fh * aspect;
  }

  // Camera looks down -Z in Three.js local space.
  const ntl: [number, number, number] = [-nw, nh, -near];
  const ntr: [number, number, number] = [nw, nh, -near];
  const nbr: [number, number, number] = [nw, -nh, -near];
  const nbl: [number, number, number] = [-nw, -nh, -near];

  const ftl: [number, number, number] = [-fw, fh, -far];
  const ftr: [number, number, number] = [fw, fh, -far];
  const fbr: [number, number, number] = [fw, -fh, -far];
  const fbl: [number, number, number] = [-fw, -fh, -far];

  // Small up-indicator triangle above the near frame top edge.
  const upTip: [number, number, number] = [0, nh + Math.max(0.05, nh * 0.45), -near];
  const upLeft: [number, number, number] = [-nw * 0.3, nh, -near];
  const upRight: [number, number, number] = [nw * 0.3, nh, -near];

  const segs: Array<[number, number, number]> = [
    // Lens cone from camera origin to near plane corners
    [0, 0, 0], ntl,
    [0, 0, 0], ntr,
    [0, 0, 0], nbr,
    [0, 0, 0], nbl,
    // Near plane rectangle
    ntl, ntr,
    ntr, nbr,
    nbr, nbl,
    nbl, ntl,
    // Side frustum edges (near -> far)
    ntl, ftl,
    ntr, ftr,
    nbr, fbr,
    nbl, fbl,
    // Far plane rectangle
    ftl, ftr,
    ftr, fbr,
    fbr, fbl,
    fbl, ftl,
    // Up orientation marker
    upLeft, upTip,
    upTip, upRight,
  ];

  const arr = new Float32Array(segs.length * 3);
  for (let i = 0; i < segs.length; i++) {
    const p = segs[i]!;
    arr[i * 3] = p[0];
    arr[i * 3 + 1] = p[1];
    arr[i * 3 + 2] = p[2];
  }
  return arr;
}

/**
 * Renders a subtle wireframe camera frustum & lens cone marker at `doc.camera`
 * when viewing the scene from a Free Camera.
 */
export function ShotCameraHelper() {
  const position = useScene((s) => s.doc.camera.position);
  const target = useScene((s) => s.doc.camera.target);
  const focalLengthMm = useScene((s) => s.doc.camera.focalLengthMm);
  const projection = useScene((s) => s.doc.camera.projection);
  const orthoHeight = useScene((s) => s.doc.camera.orthoHeight);
  const frame = useScene((s) => s.doc.camera.frame);

  const groupRef = useRef<THREE.Group>(null);

  const aspect = useMemo(() => {
    if (frame.preset === 'free') return 16 / 10;
    const w = THREE.MathUtils.clamp(frame.widthPx, 256, 8192);
    const h = THREE.MathUtils.clamp(frame.heightPx, 256, 8192);
    return w / h;
  }, [frame.preset, frame.widthPx, frame.heightPx]);

  const geometry = useMemo(() => new THREE.BufferGeometry(), []);
  const material = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#e2e8f0',
        transparent: true,
        opacity: 0.72,
        depthTest: true,
      }),
    [],
  );

  const coneGeometry = useMemo(() => {
    const g = new THREE.ConeGeometry(0.04, 0.09, 4);
    g.rotateX(Math.PI / 2);
    return g;
  }, []);
  const coneMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        wireframe: true,
        transparent: true,
        opacity: 0.85,
      }),
    [],
  );

  useEffect(() => {
    const positions = buildFrustumPositions(projection, focalLengthMm, orthoHeight, aspect);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.computeBoundingSphere();
  }, [geometry, projection, focalLengthMm, orthoHeight, aspect]);

  useEffect(() => {
    const grp = groupRef.current;
    if (!grp) return;
    _pos.set(position[0], position[1], position[2]);
    _target.set(target[0], target[1], target[2]);
    const dir = _target.clone().sub(_pos);
    const up =
      dir.lengthSq() > 1e-6 && Math.abs(dir.clone().normalize().dot(_up)) > 0.999 ? _altUp : _up;
    _lookMat.lookAt(_pos, _target, up);
    grp.position.copy(_pos);
    grp.quaternion.setFromRotationMatrix(_lookMat);
  }, [position, target]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
      coneGeometry.dispose();
      coneMaterial.dispose();
    };
  }, [geometry, material, coneGeometry, coneMaterial]);

  return (
    <group ref={groupRef} userData={{ noSurfaceRaycast: true, lookRole: 'helper' }}>
      <lineSegments geometry={geometry} material={material} userData={{ noSurfaceRaycast: true }} />
      <mesh geometry={coneGeometry} material={coneMaterial} userData={{ noSurfaceRaycast: true }} />
    </group>
  );
}
