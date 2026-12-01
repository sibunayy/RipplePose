import { useEffect, useLayoutEffect, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { Grid } from '@react-three/drei';
import { buildEnvironment, type BuiltEnvironment } from '../scene/environments';
import { useScene } from '../store/sceneStore';

function readDefaultCanvasColor(): string {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return '#1e1f23';
  return getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim() || '#1e1f23';
}

/**
 * Renders the active procedural backdrop (`doc.environment`), subtle mood ambient fill,
 * 30m shadow-catcher ground plane, and optional perspective floor grid (`doc.grid` or `'grid'`).
 */
export function EnvironmentBackdrop() {
  const environment = useScene((s) => s.doc.environment);
  const grid = useScene((s) => s.doc.grid);
  const scene = useThree((s) => s.scene);

  // Created and disposed in an effect so StrictMode's double mount never leaks or double-disposes GPU resources.
  const [env, setEnv] = useState<BuiltEnvironment | null>(null);
  useLayoutEffect(() => {
    const created = buildEnvironment(environment);
    setEnv(created);
    return () => {
      created.dispose();
      setEnv((cur) => (cur === created ? null : cur));
    };
  }, [environment]);

  useEffect(() => {
    if (!env) return;
    const keepDefault = env.meta.id === 'studio' || env.meta.id === 'grid' || env.meta.id === 'none';
    if (keepDefault) {
      if (!scene.background) {
        scene.background = new THREE.Color(readDefaultCanvasColor());
      }
      return;
    }
    scene.background = new THREE.Color(env.meta.backgroundColor);
    return () => {
      scene.background = new THREE.Color(readDefaultCanvasColor());
    };
  }, [scene, env]);

  const showGrid = environment === 'grid' || grid;

  return (
    <>
      {env && <ambientLight color={env.meta.ambientTint} intensity={env.meta.ambientIntensity} />}
      {env && env.group.children.length > 0 && <primitive object={env.group} />}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial transparent opacity={0.28} />
      </mesh>
      {showGrid && (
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
      )}
    </>
  );
}
