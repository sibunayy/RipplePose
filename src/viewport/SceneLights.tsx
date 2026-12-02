import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { isEffectivelyHidden, worldPosition } from '../doc/objectOps';
import type { LightSpec, Vec3 } from '../doc/types';
import { lightColorHex } from '../lighting/kelvin';
import { selectShadowCasterIds, sphericalToVec3 } from '../lighting/presets';
import { POINT_SHADOW_MAP, QUALITY, useQuality, type Level } from '../platform/quality';
import { useScene } from '../store/sceneStore';
import { onLightInteraction } from './viewportBridge';

const CHARACTER_RADIUS = 1.45;
const SHADOW_MARGIN = 0.25;
const SHADOW_BLUR_SAMPLES: Record<Level, number> = { low: 4, medium: 8, high: 12, ultra: 16 };

let rectAreaInited = false;
function ensureRectAreaInit(): void {
  if (rectAreaInited) return;
  RectAreaLightUniformsLib.init();
  rectAreaInited = true;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function useStageSphere(): { center: Vec3; radius: number } {
  const key = useScene((s) =>
    s.doc.order
      .filter((id) => {
        const o = s.doc.objects[id];
        return o && o.kind !== 'group' && !isEffectivelyHidden(s.doc, id) && !(o.kind === 'prop' && o.attachment);
      })
      .map((id) => (worldPosition(s.doc, id) ?? [0, 0, 0]).join(','))
      .join('|'),
  );
  return useMemo(() => {
    const pts = key
      .split('|')
      .filter(Boolean)
      .map((p) => p.split(',').map(Number) as Vec3);
    if (pts.length === 0) pts.push([0, 0, 0]);
    const c: Vec3 = [0, 1, 0];
    c[0] = (Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2;
    c[2] = (Math.min(...pts.map((p) => p[2])) + Math.max(...pts.map((p) => p[2]))) / 2;
    const reach = Math.max(...pts.map((p) => Math.hypot(p[0] - c[0], p[2] - c[2])));
    return { center: c, radius: reach + CHARACTER_RADIUS + SHADOW_MARGIN };
  }, [key]);
}

interface SingleLightProps {
  light: LightSpec;
  targetPos: Vec3;
  stageRadius: number;
  activeCastShadow: boolean;
  shadowMapSize: number;
  pointShadowSize: number;
  blurSamples: number;
}

const DirectionalStageLight = memo(function DirectionalStageLight({
  light,
  targetPos,
  stageRadius,
  activeCastShadow,
  shadowMapSize,
  blurSamples,
}: Omit<SingleLightProps, 'pointShadowSize'>) {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const gl = useThree((s) => s.gl);
  const target = useMemo(() => new THREE.Object3D(), []);
  const pos = useMemo(
    () => sphericalToVec3(light.azimuthDeg, light.elevationDeg, light.distance, targetPos),
    [light.azimuthDeg, light.elevationDeg, light.distance, targetPos],
  );
  const mapSizeVec = useMemo<[number, number]>(() => [shadowMapSize, shadowMapSize], [shadowMapSize]);
  const color = lightColorHex(light);

  useLayoutEffect(() => {
    const l = lightRef.current;
    if (!l) return;
    target.position.set(targetPos[0], targetPos[1], targetPos[2]);
    target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = -stageRadius;
    cam.right = stageRadius;
    cam.top = stageRadius;
    cam.bottom = -stageRadius;
    cam.near = Math.max(0.1, light.distance - stageRadius);
    cam.far = light.distance + stageRadius;
    cam.updateProjectionMatrix();
  }, [target, targetPos, stageRadius, light.distance, pos]);

  useLayoutEffect(() => {
    const sh = lightRef.current?.shadow;
    if (!sh) return;
    sh.mapSize.set(shadowMapSize, shadowMapSize);
    sh.map?.dispose();
    sh.map = null;
    sh.mapPass?.dispose();
    sh.mapPass = null;
    gl.shadowMap.needsUpdate = true;
  }, [shadowMapSize, gl]);

  return (
    <>
      <directionalLight
        ref={lightRef}
        target={target}
        position={pos}
        color={color}
        intensity={light.intensity}
        castShadow={activeCastShadow}
        shadow-mapSize={mapSizeVec}
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
        shadow-radius={1 + light.softness * 14}
        shadow-blurSamples={blurSamples}
      />
      <primitive object={target} />
    </>
  );
});

const SpotStageLight = memo(function SpotStageLight({
  light,
  targetPos,
  activeCastShadow,
  shadowMapSize,
  blurSamples,
}: Omit<SingleLightProps, 'stageRadius' | 'pointShadowSize'>) {
  const lightRef = useRef<THREE.SpotLight>(null);
  const gl = useThree((s) => s.gl);
  const target = useMemo(() => new THREE.Object3D(), []);
  const pos = useMemo(
    () => sphericalToVec3(light.azimuthDeg, light.elevationDeg, light.distance, targetPos),
    [light.azimuthDeg, light.elevationDeg, light.distance, targetPos],
  );
  const mapSizeVec = useMemo<[number, number]>(() => [shadowMapSize, shadowMapSize], [shadowMapSize]);
  const color = lightColorHex(light);
  const intensity = light.intensity * Math.max(1, light.distance * light.distance) * 0.35;
  const angle = THREE.MathUtils.degToRad(light.spotAngleDeg ?? 42);
  const penumbra = clamp(0.15 + light.softness * 0.85, 0.15, 1);

  useLayoutEffect(() => {
    target.position.set(targetPos[0], targetPos[1], targetPos[2]);
    target.updateMatrixWorld();
  }, [target, targetPos, pos, angle, penumbra]);

  useLayoutEffect(() => {
    const sh = lightRef.current?.shadow;
    if (!sh) return;
    sh.mapSize.set(shadowMapSize, shadowMapSize);
    sh.map?.dispose();
    sh.map = null;
    sh.mapPass?.dispose();
    sh.mapPass = null;
    gl.shadowMap.needsUpdate = true;
  }, [shadowMapSize, gl]);

  return (
    <>
      <spotLight
        ref={lightRef}
        target={target}
        position={pos}
        color={color}
        intensity={intensity}
        decay={2}
        angle={angle}
        penumbra={penumbra}
        castShadow={activeCastShadow}
        shadow-mapSize={mapSizeVec}
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
        shadow-radius={1 + light.softness * 14}
        shadow-blurSamples={blurSamples}
      />
      <primitive object={target} />
    </>
  );
});

const PointStageLight = memo(function PointStageLight({
  light,
  targetPos,
  activeCastShadow,
  pointShadowSize,
}: Omit<SingleLightProps, 'stageRadius' | 'shadowMapSize' | 'blurSamples'>) {
  const lightRef = useRef<THREE.PointLight>(null);
  const gl = useThree((s) => s.gl);
  const pos = useMemo(
    () => sphericalToVec3(light.azimuthDeg, light.elevationDeg, light.distance, targetPos),
    [light.azimuthDeg, light.elevationDeg, light.distance, targetPos],
  );
  const mapSizeVec = useMemo<[number, number]>(() => [pointShadowSize, pointShadowSize], [pointShadowSize]);
  const color = lightColorHex(light);
  const intensity = light.intensity * Math.max(1, light.distance * light.distance) * 0.22;

  useLayoutEffect(() => {
    const sh = lightRef.current?.shadow;
    if (!sh) return;
    sh.mapSize.set(pointShadowSize, pointShadowSize);
    sh.map?.dispose();
    sh.map = null;
    sh.mapPass?.dispose();
    sh.mapPass = null;
    gl.shadowMap.needsUpdate = true;
  }, [pointShadowSize, gl]);

  return (
    <pointLight
      ref={lightRef}
      position={pos}
      color={color}
      intensity={intensity}
      decay={2}
      castShadow={activeCastShadow}
      shadow-mapSize={mapSizeVec}
      shadow-bias={-0.0006}
      shadow-normalBias={0.03}
    />
  );
});

const AreaStageLight = memo(function AreaStageLight({ light, targetPos }: { light: LightSpec; targetPos: Vec3 }) {
  ensureRectAreaInit();
  const lightRef = useRef<THREE.RectAreaLight>(null);
  const pos = useMemo(
    () => sphericalToVec3(light.azimuthDeg, light.elevationDeg, light.distance, targetPos),
    [light.azimuthDeg, light.elevationDeg, light.distance, targetPos],
  );
  const color = lightColorHex(light);
  const width = light.areaSize?.[0] ?? 2;
  const height = light.areaSize?.[1] ?? 2;

  useLayoutEffect(() => {
    const l = lightRef.current;
    if (!l) return;
    l.lookAt(targetPos[0], targetPos[1], targetPos[2]);
  }, [pos, targetPos]);

  return (
    <rectAreaLight
      ref={lightRef}
      position={pos}
      color={color}
      intensity={light.intensity * 2.5}
      width={width}
      height={height}
    />
  );
});

/**
 * Renders the scene's `doc.lighting` rig: hemisphere ambient fill plus all enabled lights
 * (`directional`, `spot`, `point`, `area`), respecting per-quality shadow caster caps.
 */
export function SceneLights() {
  const lighting = useScene((s) => s.doc.lighting);
  const level = useQuality((s) => s.level);
  const gl = useThree((s) => s.gl);
  const { center, radius } = useStageSphere();

  const [lightInteracting, setLightInteracting] = useState(false);
  const lightInteractingRef = useRef(false);
  const shadowDirtyRef = useRef(false);
  const frameCountRef = useRef(0);

  useEffect(() => {
    return onLightInteraction((active) => {
      lightInteractingRef.current = active;
      setLightInteracting(active);
    });
  }, []);

  const shadowMapSize = QUALITY[level].shadowMap;
  const pointShadowSize = POINT_SHADOW_MAP[level];
  const fullBlurSamples = SHADOW_BLUR_SAMPLES[level];
  const blurSamples = lightInteracting ? Math.min(fullBlurSamples, 4) : fullBlurSamples;
  const shadowCasterIds = useMemo(
    () => selectShadowCasterIds(lighting.lights, level),
    [lighting.lights, level],
  );

  const shadowKey = useMemo(() => {
    const parts = lighting.lights
      .filter((l) => l.enabled && shadowCasterIds.has(l.id))
      .map(
        (l) =>
          `${l.id}:${l.kind}:${l.azimuthDeg}:${l.elevationDeg}:${l.distance}:${l.spotAngleDeg}:${l.softness}`,
      );
    return `${level}|${center.join(',')}|${radius}|${parts.join(';')}`;
  }, [lighting.lights, shadowCasterIds, level, center, radius]);

  useLayoutEffect(() => {
    if (lightInteractingRef.current) {
      shadowDirtyRef.current = true;
    } else {
      gl.shadowMap.needsUpdate = true;
    }
  }, [shadowKey, gl]);

  useLayoutEffect(() => {
    if (!lightInteracting) {
      shadowDirtyRef.current = false;
      gl.shadowMap.needsUpdate = true;
    }
  }, [lightInteracting, gl]);

  useFrame(() => {
    if (!lightInteractingRef.current || !shadowDirtyRef.current) return;
    frameCountRef.current++;
    const interval = level === 'low' ? 3 : 2;
    if (frameCountRef.current % interval === 0) {
      shadowDirtyRef.current = false;
      gl.shadowMap.needsUpdate = true;
    }
  });

  return (
    <>
      <hemisphereLight args={['#f6f2eb', '#7a756e', lighting.ambientIntensity]} />
      {lighting.lights.map((light) => {
        if (!light.enabled) return null;
        const activeCastShadow = shadowCasterIds.has(light.id);
        switch (light.kind) {
          case 'directional':
            return (
              <DirectionalStageLight
                key={light.id}
                light={light}
                targetPos={center}
                stageRadius={radius}
                activeCastShadow={activeCastShadow}
                shadowMapSize={shadowMapSize}
                blurSamples={blurSamples}
              />
            );
          case 'spot':
            return (
              <SpotStageLight
                key={light.id}
                light={light}
                targetPos={center}
                activeCastShadow={activeCastShadow}
                shadowMapSize={shadowMapSize}
                blurSamples={blurSamples}
              />
            );
          case 'point':
            return (
              <PointStageLight
                key={light.id}
                light={light}
                targetPos={center}
                activeCastShadow={activeCastShadow}
                pointShadowSize={pointShadowSize}
              />
            );
          case 'area':
            return <AreaStageLight key={light.id} light={light} targetPos={center} />;
        }
      })}
    </>
  );
}
