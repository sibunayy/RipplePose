import * as THREE from 'three';
import { getAnimalJointObject } from '../character/AnimalFigure';
import { getCharacterMeshes } from '../character/Mannequin';
import { isEffectivelyHidden } from '../doc/objectOps';
import type { Vec3 } from '../doc/types';
import { useScene } from '../store/sceneStore';
import { propRegistry } from './SceneObjects';

export interface SurfaceHit {
  point: Vec3;
  normal: Vec3;
  distance: number;
  objectId: string | null;
  isFallback: boolean;
}

const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _normalMatrix = new THREE.Matrix3();
const _normal = new THREE.Vector3();
const _sphere = new THREE.Sphere();
const _center = new THREE.Vector3();
const _hitPt = new THREE.Vector3();
const _toCenter = new THREE.Vector3();
const _closestOnRay = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _plane = new THREE.Plane();
const _targetVec = new THREE.Vector3();

function isVisibleAndRaycastable(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur.userData?.noSurfaceRaycast) return false;
    cur = cur.parent;
  }
  return true;
}

function findPickObjectId(obj: THREE.Object3D): string | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (typeof cur.userData?.pickObjectId === 'string') {
      return cur.userData.pickObjectId;
    }
    cur = cur.parent;
  }
  return null;
}

/**
 * Raycasts visible scene figures, animals, and props at NDC `(ndcX, ndcY)`.
 * When no surface is hit and `fallbackCenter` is provided, projects onto a virtual sphere
 * (pushing off-silhouette drags past ±90° for smooth rim/backlit lighting with zero dead zone).
 */
export function raycastSceneSurface(
  ndcX: number,
  ndcY: number,
  camera: THREE.Camera,
  scene: THREE.Scene,
  fallbackCenter?: Vec3,
  fallbackRadius = 1.1,
): SurfaceHit | null {
  camera.updateMatrixWorld();
  _raycaster.setFromCamera(_ndc.set(ndcX, ndcY), camera);

  const doc = useScene.getState().doc;
  const targets: Array<{ objectId: string | null; root: THREE.Object3D }> = [];
  const seenRoots = new Set<THREE.Object3D>();

  for (const { objectId, root } of getCharacterMeshes()) {
    if (isEffectivelyHidden(doc, objectId)) continue;
    if (!seenRoots.has(root)) {
      seenRoots.add(root);
      targets.push({ objectId, root });
    }
  }

  for (const [objectId, group] of propRegistry) {
    if (isEffectivelyHidden(doc, objectId)) continue;
    if (!seenRoots.has(group)) {
      seenRoots.add(group);
      targets.push({ objectId, root: group });
    }
  }

  for (const id of doc.order) {
    const obj = doc.objects[id];
    if (!obj || obj.kind !== 'animal' || isEffectivelyHidden(doc, id)) continue;
    const root = getAnimalJointObject(id, 'hips')?.parent;
    if (root && !seenRoots.has(root)) {
      seenRoots.add(root);
      targets.push({ objectId: id, root });
    }
  }

  // Also include any scene subtrees explicitly tagged with pickObjectId (e.g. synthetic test scenes).
  if (targets.length === 0) {
    scene.traverse((obj) => {
      if (typeof obj.userData?.pickObjectId === 'string' && !seenRoots.has(obj)) {
        seenRoots.add(obj);
        targets.push({ objectId: obj.userData.pickObjectId, root: obj });
      }
    });
  }

  let bestHit: THREE.Intersection | null = null;
  let bestObjectId: string | null = null;

  for (const target of targets) {
    if (!isVisibleAndRaycastable(target.root)) continue;
    target.root.updateMatrixWorld(true);
    const hits = _raycaster.intersectObject(target.root, true);
    for (const hit of hits) {
      if (!isVisibleAndRaycastable(hit.object)) continue;
      if (!bestHit || hit.distance < bestHit.distance) {
        bestHit = hit;
        bestObjectId = target.objectId ?? findPickObjectId(hit.object);
      }
      break;
    }
  }

  if (bestHit) {
    if (bestHit.face) {
      _normalMatrix.getNormalMatrix(bestHit.object.matrixWorld);
      _normal.copy(bestHit.face.normal).applyMatrix3(_normalMatrix).normalize();
    } else {
      _normal.copy(_raycaster.ray.direction).negate().normalize();
    }
    return {
      point: [bestHit.point.x, bestHit.point.y, bestHit.point.z],
      normal: [_normal.x, _normal.y, _normal.z],
      distance: bestHit.distance,
      objectId: bestObjectId,
      isFallback: false,
    };
  }

  if (!fallbackCenter) return null;

  _center.set(fallbackCenter[0], fallbackCenter[1], fallbackCenter[2]);
  const r = Math.max(0.05, fallbackRadius);
  _sphere.set(_center, r);

  if (_raycaster.ray.intersectSphere(_sphere, _hitPt)) {
    _normal.copy(_hitPt).sub(_center).normalize();
    return {
      point: [_hitPt.x, _hitPt.y, _hitPt.z],
      normal: [_normal.x, _normal.y, _normal.z],
      distance: _raycaster.ray.origin.distanceTo(_hitPt),
      objectId: null,
      isFallback: true,
    };
  }

  // Ray missed the virtual sphere: project onto the rim in view space and push past ±90°
  // so dragging off the silhouette smoothly sweeps into rim / backlit lighting.
  _toCenter.copy(_center).sub(_raycaster.ray.origin);
  const t = _toCenter.dot(_raycaster.ray.direction);
  _closestOnRay.copy(_raycaster.ray.origin).addScaledVector(_raycaster.ray.direction, t);
  _offset.copy(_closestOnRay).sub(_center);

  let d = _offset.length();
  if (d < 1e-6) {
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    _offset.copy(_camRight);
    d = r;
  } else {
    _offset.divideScalar(d);
  }

  const overshoot = THREE.MathUtils.clamp((d - r) / r, 0, 1);
  const alpha = overshoot * (Math.PI * 0.45);
  _normal
    .copy(_offset)
    .multiplyScalar(Math.cos(alpha))
    .addScaledVector(_raycaster.ray.direction, Math.sin(alpha))
    .normalize();
  _hitPt.copy(_center).addScaledVector(_normal, r);

  return {
    point: [_hitPt.x, _hitPt.y, _hitPt.z],
    normal: [_normal.x, _normal.y, _normal.z],
    distance: _raycaster.ray.origin.distanceTo(_hitPt),
    objectId: null,
    isFallback: true,
  };
}

function planarViewDepth(point: Vec3, camera: THREE.Camera): number {
  camera.updateMatrixWorld();
  camera.getWorldDirection(_camFwd).normalize();
  _camPos.setFromMatrixPosition(camera.matrixWorld);
  const viewZ = _hitPt.set(point[0], point[1], point[2]).sub(_camPos).dot(_camFwd);
  return THREE.MathUtils.clamp(viewZ, 0.2, 30);
}

/**
 * Computes a Tap-to-Focus distance in `[0.2, 30]` m from a real mesh hit if present,
 * otherwise intersecting the camera-facing plane through `fallbackTarget`.
 */
export function raycastFocusDistance(
  ndcX: number,
  ndcY: number,
  camera: THREE.Camera,
  scene: THREE.Scene,
  fallbackTarget: Vec3,
): { distance: number; point: Vec3; hitSurface: boolean } {
  const hit = raycastSceneSurface(ndcX, ndcY, camera, scene);
  if (hit && !hit.isFallback) {
    return {
      distance: planarViewDepth(hit.point, camera),
      point: hit.point,
      hitSurface: true,
    };
  }

  camera.updateMatrixWorld();
  camera.getWorldDirection(_camFwd).normalize();
  _targetVec.set(fallbackTarget[0], fallbackTarget[1], fallbackTarget[2]);
  _plane.setFromNormalAndCoplanarPoint(_camFwd, _targetVec);
  _raycaster.setFromCamera(_ndc.set(ndcX, ndcY), camera);

  if (_raycaster.ray.intersectPlane(_plane, _hitPt)) {
    const pt: Vec3 = [_hitPt.x, _hitPt.y, _hitPt.z];
    return {
      distance: planarViewDepth(pt, camera),
      point: pt,
      hitSurface: false,
    };
  }

  return {
    distance: planarViewDepth(fallbackTarget, camera),
    point: fallbackTarget,
    hitSurface: false,
  };
}
