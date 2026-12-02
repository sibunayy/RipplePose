import { useLayoutEffect, useState } from 'react';
import { Grid } from '@react-three/drei';
import { buildEnvironment, type BuiltEnvironment } from '../scene/environments';
import { useScene } from '../store/sceneStore';

/**
 * Renders the active procedural backdrop (`doc.environment`), subtle mood ambient fill,
 * 30m shadow-catcher ground plane, and optional perspective floor grid (`doc.grid` or `'grid'`).
 */
export function EnvironmentBackdrop() {
  const environment = useScene((s) => s.doc.environment);
  const grid = useScene((s) => s.doc.grid);
  const ambientIntensity = useScene((s) => s.doc.lighting.ambientIntensity);

  // Created and disposed in an effect so StrictMode's double mount never leaks or double-disposes GPU resources.
  const [env, setEnv] = useState<BuiltEnvironment | null>(null);
  useLayoutEffect(() => {
    const created = buildEnvironment(environment);
    created.group.userData.lookRole = 'backdrop';
    setEnv(created);
    return () => {
      created.dispose();
      setEnv((cur) => (cur === created ? null : cur));
    };
  }, [environment]);

  const showGrid = environment === 'grid' || grid;
  const moodScale = Math.min(1, ambientIntensity / 0.45);

  return (
    <>
      {env && <ambientLight color={env.meta.ambientTint} intensity={env.meta.ambientIntensity * moodScale} />}
      {env && env.group.children.length > 0 && <primitive object={env.group} />}
      <mesh rotation-x={-Math.PI / 2} receiveShadow userData={{ lookRole: 'helper', exportRole: 'shadowCatcher' }}>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial transparent opacity={0.28} />
      </mesh>
      {showGrid && (
        <group userData={{ lookRole: 'helper' }}>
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
        </group>
      )}
    </>
  );
}
