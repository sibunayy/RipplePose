import * as THREE from 'three';
import { ENVIRONMENT_IDS, type EnvironmentId } from '../doc/types';

export interface EnvironmentMeta {
  id: EnvironmentId;
  label: string;
  /** Short plain-English 3–5 words. */
  description: string;
  /** Clean canvas backdrop tint so dark/bright backdrops keep the clay mannequin legible. */
  backgroundColor: string;
  /** Subtle ambient light tint matching the scene mood. */
  ambientTint: string;
  /** Gentle ambient fill intensity so the figure reads clearly without altering key lights. */
  ambientIntensity: number;
  /** Hint for default grid visibility (when `environment === 'grid'`, grid is always shown). */
  defaultGrid: boolean;
}

export const ENVIRONMENT_META: Record<EnvironmentId, EnvironmentMeta> = {
  none: {
    id: 'none',
    label: 'None',
    description: 'Clean empty backdrop only',
    backgroundColor: '#1e1f23',
    ambientTint: '#ffffff',
    ambientIntensity: 0.04,
    defaultGrid: false,
  },
  grid: {
    id: 'grid',
    label: 'Grid',
    description: 'Infinite floor perspective grid',
    backgroundColor: '#1e1f23',
    ambientTint: '#e8eef8',
    ambientIntensity: 0.05,
    defaultGrid: true,
  },
  studio: {
    id: 'studio',
    label: 'Photo Studio',
    description: 'Smooth curved studio cyclorama',
    backgroundColor: '#1e1f23',
    ambientTint: '#eef1f6',
    ambientIntensity: 0.06,
    defaultGrid: true,
  },
  room: {
    id: 'room',
    label: 'Corner Room',
    description: 'Warm indoor room with window',
    backgroundColor: '#252329',
    ambientTint: '#f5e6d3',
    ambientIntensity: 0.18,
    defaultGrid: false,
  },
  street: {
    id: 'street',
    label: 'City Street',
    description: 'Sidewalk curb and streetlamp',
    backgroundColor: '#3a4659',
    ambientTint: '#d8e6f8',
    ambientIntensity: 0.22,
    defaultGrid: false,
  },
  cafe: {
    id: 'cafe',
    label: 'Corner Cafe',
    description: 'Cozy counter and bistro tables',
    backgroundColor: '#2a221d',
    ambientTint: '#ffe4c4',
    ambientIntensity: 0.2,
    defaultGrid: false,
  },
  forest: {
    id: 'forest',
    label: 'Forest Clearing',
    description: 'Stylized trees and mossy boulders',
    backgroundColor: '#293731',
    ambientTint: '#cce6d4',
    ambientIntensity: 0.18,
    defaultGrid: false,
  },
  rooftop: {
    id: 'rooftop',
    label: 'City Rooftop',
    description: 'Parapet ledge and distant skyline',
    backgroundColor: '#313a4b',
    ambientTint: '#dce6f7',
    ambientIntensity: 0.2,
    defaultGrid: false,
  },
};

export const ENVIRONMENT_LIST: readonly EnvironmentMeta[] = ENVIRONMENT_IDS.map(
  (id) => ENVIRONMENT_META[id],
);

export interface BuiltEnvironment {
  group: THREE.Group;
  meta: EnvironmentMeta;
  triangleCount: number;
  dispose(): void;
}

/** Floor surfaces sit 4mm below y=0 so they never z-fight with the shadow-catcher or grid. */
const FLOOR_TOP_Y = -0.004;

interface ResourceTracker {
  geo<T extends THREE.BufferGeometry>(g: T): T;
  mat(params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial;
  addMesh(
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    options?: {
      position?: [number, number, number];
      rotation?: [number, number, number];
      scale?: [number, number, number];
      castShadow?: boolean;
      name?: string;
    },
  ): THREE.Mesh;
  disposeAll(): void;
}

function createTracker(): ResourceTracker {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  let disposed = false;

  return {
    geo<T extends THREE.BufferGeometry>(g: T): T {
      geometries.add(g);
      return g;
    },
    mat(params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
      const m = new THREE.MeshStandardMaterial({
        roughness: 0.88,
        metalness: 0,
        ...params,
      });
      materials.add(m);
      return m;
    },
    addMesh(parent, geometry, material, options = {}) {
      geometries.add(geometry);
      materials.add(material);
      const mesh = new THREE.Mesh(geometry, material);
      if (options.name) mesh.name = options.name;
      if (options.position) mesh.position.set(...options.position);
      if (options.rotation) mesh.rotation.set(...options.rotation);
      if (options.scale) mesh.scale.set(...options.scale);
      mesh.receiveShadow = true;
      mesh.castShadow = options.castShadow ?? false;
      parent.add(mesh);
      return mesh;
    },
    disposeAll() {
      if (disposed) return;
      disposed = true;
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      geometries.clear();
      materials.clear();
    },
  };
}

function countTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry;
    if (geo.index) {
      tris += geo.index.count / 3;
    } else {
      const pos = geo.getAttribute('position');
      if (pos) tris += pos.count / 3;
    }
  });
  return Math.round(tris);
}

/** Helper to extrude a (z, y) polyline across x ∈ [-halfW, halfW] with outward front-facing normals. */
function buildProfileStrip(
  points: ReadonlyArray<readonly [number, number]>,
  halfWidth: number,
  widthSegments: number,
): THREE.BufferGeometry {
  const cols = widthSegments + 1;
  const rows = points.length;
  const positions = new Float32Array(rows * cols * 3);
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    const [z, y] = points[r]!;
    for (let c = 0; c < cols; c++) {
      const u = c / widthSegments;
      const x = -halfWidth + u * (halfWidth * 2);
      const idx = (r * cols + c) * 3;
      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = z;
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = r * cols + (c + 1);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + (c + 1);
      // Winding so front faces point toward +Y (floor) and +Z (wall).
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildStudio(group: THREE.Group, t: ResourceTracker): void {
  const cycMat = t.mat({ color: '#26282e', roughness: 0.92, side: THREE.DoubleSide });
  const halfW = 5; // 10m wide
  const coveJoinZ = -1.7;
  const coveRadius = 1.6;
  const backZ = coveJoinZ - coveRadius; // -3.3

  // Flat studio floor kept in its own mesh so its bounding box stays below y = 0.
  const floorGeo = t.geo(
    buildProfileStrip(
      [
        [4.0, FLOOR_TOP_Y],
        [coveJoinZ, FLOOR_TOP_Y],
      ],
      halfW,
      2,
    ),
  );
  t.addMesh(group, floorGeo, cycMat, { name: 'studio-floor', castShadow: false });

  // Curved cove + 5m vertical cyclorama wall behind z = -1.7.
  const curvePts: Array<[number, number]> = [];
  const curveSegments = 12;
  const centerY = FLOOR_TOP_Y + coveRadius;
  for (let i = 0; i <= curveSegments; i++) {
    const theta = (-Math.PI / 2) * (1 - i / curveSegments); // -PI/2 -> 0
    const z = coveJoinZ - coveRadius * Math.cos(theta);
    const y = centerY + coveRadius * Math.sin(theta);
    curvePts.push([z, y]);
  }
  curvePts.push([backZ, 5.0]);

  const wallGeo = t.geo(buildProfileStrip(curvePts, halfW, 2));
  t.addMesh(group, wallGeo, cycMat, { name: 'studio-cove-wall', castShadow: false });
}

function buildRoom(group: THREE.Group, t: ResourceTracker): void {
  const floorMat = t.mat({ color: '#5b4b3e', roughness: 0.88 });
  const wallMat = t.mat({ color: '#3b3938', roughness: 0.92 });
  const trimMat = t.mat({ color: '#cfc9be', roughness: 0.82 });
  const paneMat = t.mat({ color: '#5a6b82', roughness: 0.95 });

  // Subtle wood-tone matte floor slab (top at y = -0.004)
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.6, 0.08, 8.8)), floorMat, {
    name: 'room-floor',
    position: [0.4, FLOOR_TOP_Y - 0.04, 0.5],
  });

  // Back wall at z = -3.6 (front face at z = -3.6), built around a recessed window opening.
  // Window opening: x in [0.6, 2.8] (2.2m wide), y in [1.0, 2.9] (1.9m tall).
  const wallZ = -3.7;
  const wallD = 0.2;
  t.addMesh(group, t.geo(new THREE.BoxGeometry(4.9, 4.0, wallD)), wallMat, {
    name: 'room-back-wall-left',
    position: [-1.85, 2.0, wallZ],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(2.1, 4.0, wallD)), wallMat, {
    name: 'room-back-wall-right',
    position: [3.85, 2.0, wallZ],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(2.2, 1.0, wallD)), wallMat, {
    name: 'room-back-wall-below',
    position: [1.7, 0.5, wallZ],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(2.2, 1.1, wallD)), wallMat, {
    name: 'room-back-wall-above',
    position: [1.7, 3.45, wallZ],
    castShadow: true,
  });

  // Recessed window backing + sill + frame + mullions
  t.addMesh(group, t.geo(new THREE.BoxGeometry(2.24, 1.94, 0.04)), paneMat, {
    name: 'room-window-backdrop',
    position: [1.7, 1.95, -3.86],
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(2.38, 0.06, 0.28)), trimMat, {
    name: 'room-window-sill',
    position: [1.7, 0.99, -3.67],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(2.24, 0.06, 0.14)), trimMat, {
    name: 'room-window-head',
    position: [1.7, 2.88, -3.72],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.06, 1.9, 0.14)), trimMat, {
    name: 'room-window-jamb-left',
    position: [0.63, 1.95, -3.72],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.06, 1.9, 0.14)), trimMat, {
    name: 'room-window-jamb-right',
    position: [2.77, 1.95, -3.72],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.05, 1.88, 0.08)), trimMat, {
    name: 'room-window-mullion-v',
    position: [1.7, 1.95, -3.74],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(2.14, 0.05, 0.08)), trimMat, {
    name: 'room-window-mullion-h',
    position: [1.7, 2.05, -3.74],
    castShadow: true,
  });

  // Left side wall at x = -4.2 (inner face at x = -4.2)
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.2, 4.0, 8.6)), wallMat, {
    name: 'room-side-wall',
    position: [-4.3, 2.0, 0.5],
    castShadow: true,
  });

  // Baseboard trim along back wall and side wall
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.1, 0.14, 0.04)), trimMat, {
    name: 'room-baseboard-back',
    position: [0.35, 0.066, -3.58],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.04, 0.14, 8.4)), trimMat, {
    name: 'room-baseboard-side',
    position: [-4.18, 0.066, 0.6],
    castShadow: true,
  });
}

function buildStreet(group: THREE.Group, t: ResourceTracker): void {
  const roadMat = t.mat({ color: '#2d3036', roughness: 0.94 });
  const stripeMat = t.mat({ color: '#787d86', roughness: 0.9 });
  const sidewalkMat = t.mat({ color: '#4c5159', roughness: 0.9 });
  const curbMat = t.mat({ color: '#616670', roughness: 0.88 });
  const ironMat = t.mat({ color: '#23262c', roughness: 0.68, metalness: 0.2 });
  const globeMat = t.mat({
    color: '#ffe8c2',
    roughness: 0.5,
    emissive: '#ffd594',
    emissiveIntensity: 0.4,
  });
  const bldgA = t.mat({ color: '#333945', roughness: 0.92 });
  const bldgB = t.mat({ color: '#3b4250', roughness: 0.92 });
  const bldgC = t.mat({ color: '#2b313c', roughness: 0.92 });

  // Wide road surface
  t.addMesh(group, t.geo(new THREE.BoxGeometry(20, 0.08, 10)), roadMat, {
    name: 'street-road',
    position: [0, FLOOR_TOP_Y - 0.04, 1.5],
  });

  // Subtle dashed street lane strips outside the [-1.5, 1.5] stage
  const dashGeo = t.geo(new THREE.BoxGeometry(1.1, 0.004, 0.12));
  for (const x of [-4.8, -2.4, 2.4, 4.8]) {
    t.addMesh(group, dashGeo, stripeMat, {
      name: 'street-lane-mark',
      position: [x, FLOOR_TOP_Y + 0.001, 0.8],
    });
  }

  // Raised concrete sidewalk behind z = -2.2
  t.addMesh(group, t.geo(new THREE.BoxGeometry(20, 0.14, 4.6)), sidewalkMat, {
    name: 'street-sidewalk',
    position: [0, FLOOR_TOP_Y + 0.07, -4.5],
    castShadow: true,
  });
  // Curb edge along z = -2.2
  t.addMesh(group, t.geo(new THREE.BoxGeometry(20, 0.15, 0.18)), curbMat, {
    name: 'street-curb',
    position: [0, FLOOR_TOP_Y + 0.075, -2.2],
    castShadow: true,
  });

  // Streetlamp post with globe at (-2.4, -2.6)
  t.addMesh(group, t.geo(new THREE.CylinderGeometry(0.13, 0.17, 0.28, 10)), ironMat, {
    name: 'streetlamp-base',
    position: [-2.4, 0.27, -2.6],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.CylinderGeometry(0.045, 0.068, 3.1, 10)), ironMat, {
    name: 'streetlamp-pole',
    position: [-2.4, 1.95, -2.6],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.55, 0.05, 0.05)), ironMat, {
    name: 'streetlamp-arm',
    position: [-2.15, 3.45, -2.6],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.IcosahedronGeometry(0.17, 1)), globeMat, {
    name: 'streetlamp-globe',
    position: [-1.88, 3.3, -2.6],
    castShadow: true,
  });

  // Low background building facade silhouettes behind sidewalk (z <= -4.4)
  const buildings: Array<{ x: number; z: number; w: number; h: number; d: number; mat: THREE.Material }> = [
    { x: -5.4, z: -5.8, w: 4.0, h: 5.0, d: 2.6, mat: bldgA },
    { x: -1.4, z: -6.1, w: 3.6, h: 4.1, d: 2.8, mat: bldgB },
    { x: 2.5, z: -5.7, w: 3.8, h: 5.6, d: 2.5, mat: bldgC },
    { x: 6.4, z: -6.0, w: 3.6, h: 4.4, d: 2.7, mat: bldgA },
  ];
  buildings.forEach((b, i) => {
    t.addMesh(group, t.geo(new THREE.BoxGeometry(b.w, b.h, b.d)), b.mat, {
      name: `street-building-${i}`,
      position: [b.x, b.h / 2 + 0.13, b.z],
      castShadow: true,
    });
  });

  // Simple doorway/awning accent silhouettes on two facades
  t.addMesh(group, t.geo(new THREE.BoxGeometry(2.1, 0.16, 0.55)), curbMat, {
    name: 'street-awning-1',
    position: [-1.4, 2.35, -4.45],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(1.8, 0.14, 0.45)), curbMat, {
    name: 'street-awning-2',
    position: [2.5, 2.45, -4.25],
    castShadow: true,
  });
}

function buildCafe(group: THREE.Group, t: ResourceTracker): void {
  const floorMat = t.mat({ color: '#493d35', roughness: 0.88 });
  const wallMat = t.mat({ color: '#5c5148', roughness: 0.92 });
  const woodMat = t.mat({ color: '#3f2d22', roughness: 0.82 });
  const counterTopMat = t.mat({ color: '#786657', roughness: 0.78 });
  const metalMat = t.mat({ color: '#2b2d31', roughness: 0.58, metalness: 0.2 });
  const shadeMat = t.mat({ color: '#c48f65', roughness: 0.72 });
  const bulbMat = t.mat({
    color: '#ffe3b8',
    roughness: 0.4,
    emissive: '#ffc980',
    emissiveIntensity: 0.5,
  });

  // Cozy tile floor
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.6, 0.08, 8.8)), floorMat, {
    name: 'cafe-floor',
    position: [0.4, FLOOR_TOP_Y - 0.04, 0.5],
  });

  // Interior corner walls
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.4, 3.8, 0.2)), wallMat, {
    name: 'cafe-back-wall',
    position: [0.3, 1.9, -3.9],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.2, 3.8, 8.6)), wallMat, {
    name: 'cafe-side-wall',
    position: [-4.3, 1.9, 0.4],
    castShadow: true,
  });

  // Low wooden wainscot trim + chair rail cap
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.1, 0.95, 0.06)), woodMat, {
    name: 'cafe-wainscot-back',
    position: [0.35, 0.47, -3.77],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.1, 0.06, 0.09)), woodMat, {
    name: 'cafe-rail-back',
    position: [0.35, 0.97, -3.76],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.06, 0.95, 8.4)), woodMat, {
    name: 'cafe-wainscot-side',
    position: [-4.17, 0.47, 0.5],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.09, 0.06, 8.4)), woodMat, {
    name: 'cafe-rail-side',
    position: [-4.16, 0.97, 0.5],
    castShadow: true,
  });

  // Service counter along the back (z in [-3.35, -2.55])
  t.addMesh(group, t.geo(new THREE.BoxGeometry(4.4, 0.96, 0.72)), woodMat, {
    name: 'cafe-counter-base',
    position: [0.5, 0.476, -2.95],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(4.56, 0.06, 0.84)), counterTopMat, {
    name: 'cafe-counter-top',
    position: [0.5, 0.986, -2.95],
    castShadow: true,
  });
  // Simple espresso block silhouette on the counter
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.54, 0.42, 0.36)), metalMat, {
    name: 'cafe-espresso-machine',
    position: [1.55, 1.22, -3.0],
    castShadow: true,
  });

  // Two round bistro tables (left & right, outside [-1.5, 1.5])
  const tableTopGeo = t.geo(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 16));
  const tablePedGeo = t.geo(new THREE.CylinderGeometry(0.04, 0.04, 0.72, 8));
  const tableBaseGeo = t.geo(new THREE.CylinderGeometry(0.22, 0.25, 0.04, 12));
  const stoolSeatGeo = t.geo(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 12));
  const stoolLegGeo = t.geo(new THREE.CylinderGeometry(0.025, 0.03, 0.46, 8));

  const tables: Array<[number, number]> = [
    [-2.6, -1.9],
    [2.6, -1.8],
  ];
  tables.forEach(([tx, tz], idx) => {
    t.addMesh(group, tableTopGeo, counterTopMat, {
      name: `cafe-table-top-${idx}`,
      position: [tx, 0.74, tz],
      castShadow: true,
    });
    t.addMesh(group, tablePedGeo, metalMat, {
      name: `cafe-table-ped-${idx}`,
      position: [tx, 0.36, tz],
      castShadow: true,
    });
    t.addMesh(group, tableBaseGeo, metalMat, {
      name: `cafe-table-base-${idx}`,
      position: [tx, 0.016, tz],
      castShadow: true,
    });
    for (const sx of [tx - 0.62, tx + 0.62]) {
      t.addMesh(group, stoolSeatGeo, woodMat, {
        name: `cafe-stool-seat-${idx}`,
        position: [sx, 0.46, tz],
        castShadow: true,
      });
      t.addMesh(group, stoolLegGeo, metalMat, {
        name: `cafe-stool-leg-${idx}`,
        position: [sx, 0.226, tz],
        castShadow: true,
      });
    }
  });

  // Hanging pendant lamps high overhead (over counter & tables, clear of [-1.5, 1.5])
  const cordGeo = t.geo(new THREE.CylinderGeometry(0.012, 0.012, 1.35, 6));
  const shadeGeo = t.geo(new THREE.CylinderGeometry(0.06, 0.22, 0.18, 12));
  const bulbGeo = t.geo(new THREE.SphereGeometry(0.055, 8, 6));

  const pendants: Array<[number, number]> = [
    [-0.5, -2.9],
    [1.3, -2.9],
    [-2.6, -1.9],
  ];
  pendants.forEach(([px, pz], idx) => {
    t.addMesh(group, cordGeo, metalMat, {
      name: `cafe-pendant-cord-${idx}`,
      position: [px, 3.12, pz],
    });
    t.addMesh(group, shadeGeo, shadeMat, {
      name: `cafe-pendant-shade-${idx}`,
      position: [px, 2.42, pz],
      castShadow: true,
    });
    t.addMesh(group, bulbGeo, bulbMat, {
      name: `cafe-pendant-bulb-${idx}`,
      position: [px, 2.34, pz],
    });
  });
}

function terrainHeight(r: number, theta: number): number {
  const t = Math.max(0, Math.min(1, (r - 2.6) / 6.8));
  const smooth = t * t * (3 - 2 * t);
  const hill =
    0.42 * smooth +
    (0.14 * Math.sin(3 * theta) + 0.08 * Math.cos(5 * theta + 0.6)) * smooth;
  return FLOOR_TOP_Y + hill;
}

/** Builds one 90° sector of the annular terrain ring so each mesh's Box3 stays outside [-1.5, 1.5]. */
function buildTerrainSector(
  startAngle: number,
  endAngle: number,
  angleSteps: number,
  radii: readonly number[],
): THREE.BufferGeometry {
  const cols = angleSteps + 1;
  const rows = radii.length;
  const positions = new Float32Array(rows * cols * 3);
  const indices: number[] = [];

  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const rad = radii[rIdx]!;
    for (let c = 0; c < cols; c++) {
      const theta = startAngle + ((endAngle - startAngle) * c) / angleSteps;
      const x = rad * Math.cos(theta);
      const z = rad * Math.sin(theta);
      const y = terrainHeight(rad, theta);
      const i = (rIdx * cols + c) * 3;
      positions[i] = x;
      positions[i + 1] = y;
      positions[i + 2] = z;
    }
  }

  for (let rIdx = 0; rIdx < rows - 1; rIdx++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = rIdx * cols + c;
      const b = rIdx * cols + (c + 1);
      const d = (rIdx + 1) * cols + c;
      const e = (rIdx + 1) * cols + (c + 1);
      indices.push(a, d, b, b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildForest(group: THREE.Group, t: ResourceTracker): void {
  const clearingMat = t.mat({ color: '#424e3c', roughness: 0.94 });
  const ringMat = t.mat({ color: '#384434', roughness: 0.95, flatShading: true });
  const trunkMat = t.mat({ color: '#544236', roughness: 0.9 });
  const pineMatA = t.mat({ color: '#395541', roughness: 0.9, flatShading: true });
  const pineMatB = t.mat({ color: '#45634b', roughness: 0.9, flatShading: true });
  const leafMatA = t.mat({ color: '#4e6b4a', roughness: 0.9, flatShading: true });
  const leafMatB = t.mat({ color: '#5d7854', roughness: 0.9, flatShading: true });
  const rockMat = t.mat({ color: '#686963', roughness: 0.92, flatShading: true });

  // Flat central clearing (r = 2.65m, top at y = -0.004)
  t.addMesh(group, t.geo(new THREE.CylinderGeometry(2.65, 2.65, 0.08, 24)), clearingMat, {
    name: 'forest-clearing',
    position: [0, FLOOR_TOP_Y - 0.04, 0],
  });

  // Gentle matte terrain ring around r > 2.6m split into 4 quadrant sectors
  const radii = [2.6, 4.4, 6.8, 9.4];
  const sectors: Array<[number, number]> = [
    [Math.PI * 0.25, Math.PI * 0.75],
    [Math.PI * 0.75, Math.PI * 1.25],
    [Math.PI * 1.25, Math.PI * 1.75],
    [-Math.PI * 0.25, Math.PI * 0.25],
  ];
  sectors.forEach(([a0, a1], idx) => {
    t.addMesh(group, t.geo(buildTerrainSector(a0, a1, 7, radii)), ringMat, {
      name: `forest-terrain-sector-${idx}`,
    });
  });

  // 7 stylized low-poly conifer & deciduous clay trees around the perimeter
  const coniferTrunkGeo = t.geo(new THREE.CylinderGeometry(0.11, 0.16, 1.15, 6));
  const coneBotGeo = t.geo(new THREE.ConeGeometry(0.92, 1.45, 7));
  const coneMidGeo = t.geo(new THREE.ConeGeometry(0.72, 1.25, 7));
  const coneTopGeo = t.geo(new THREE.ConeGeometry(0.48, 1.0, 7));

  const decidTrunkGeo = t.geo(new THREE.CylinderGeometry(0.12, 0.18, 1.5, 6));
  const canopyMainGeo = t.geo(new THREE.DodecahedronGeometry(0.95, 0));
  const canopySubGeo = t.geo(new THREE.IcosahedronGeometry(0.66, 0));

  const trees: Array<{ x: number; z: number; kind: 'conifer' | 'deciduous'; scale: number }> = [
    { x: -3.6, z: -2.4, kind: 'conifer', scale: 1.05 },
    { x: -2.5, z: -3.9, kind: 'deciduous', scale: 1.0 },
    { x: -0.4, z: -4.6, kind: 'conifer', scale: 1.15 },
    { x: 2.2, z: -3.8, kind: 'conifer', scale: 0.95 },
    { x: 3.8, z: -2.2, kind: 'deciduous', scale: 1.08 },
    { x: -4.4, z: 0.8, kind: 'conifer', scale: 0.92 },
    { x: 4.3, z: 1.1, kind: 'deciduous', scale: 0.96 },
  ];

  trees.forEach((tree, i) => {
    const r = Math.hypot(tree.x, tree.z);
    const theta = Math.atan2(tree.z, tree.x);
    const baseY = terrainHeight(r, theta) - 0.04;
    const s = tree.scale;

    if (tree.kind === 'conifer') {
      const fMat = i % 2 === 0 ? pineMatA : pineMatB;
      t.addMesh(group, coniferTrunkGeo, trunkMat, {
        name: `forest-tree-trunk-${i}`,
        position: [tree.x, baseY + 0.55 * s, tree.z],
        scale: [s, s, s],
        castShadow: true,
      });
      t.addMesh(group, coneBotGeo, fMat, {
        name: `forest-conifer-bot-${i}`,
        position: [tree.x, baseY + 1.55 * s, tree.z],
        scale: [s, s, s],
        castShadow: true,
      });
      t.addMesh(group, coneMidGeo, fMat, {
        name: `forest-conifer-mid-${i}`,
        position: [tree.x, baseY + 2.3 * s, tree.z],
        rotation: [0, 0.45, 0],
        scale: [s, s, s],
        castShadow: true,
      });
      t.addMesh(group, coneTopGeo, fMat, {
        name: `forest-conifer-top-${i}`,
        position: [tree.x, baseY + 2.95 * s, tree.z],
        rotation: [0, 0.9, 0],
        scale: [s, s, s],
        castShadow: true,
      });
    } else {
      const lMat = i % 2 === 0 ? leafMatA : leafMatB;
      t.addMesh(group, decidTrunkGeo, trunkMat, {
        name: `forest-tree-trunk-${i}`,
        position: [tree.x, baseY + 0.72 * s, tree.z],
        scale: [s, s, s],
        castShadow: true,
      });
      t.addMesh(group, canopyMainGeo, lMat, {
        name: `forest-decid-main-${i}`,
        position: [tree.x, baseY + 2.05 * s, tree.z],
        rotation: [0.2, i * 0.8, 0.1],
        scale: [1.1 * s, 0.92 * s, 1.05 * s],
        castShadow: true,
      });
      t.addMesh(group, canopySubGeo, lMat, {
        name: `forest-decid-sub-${i}`,
        position: [tree.x + 0.42 * s, baseY + 1.78 * s, tree.z + 0.18 * s],
        rotation: [0.1, i * 1.1, 0.2],
        scale: [s, 0.9 * s, s],
        castShadow: true,
      });
    }
  });

  // 5 faceted boulders outside the clearing center
  const boulderGeo = t.geo(new THREE.DodecahedronGeometry(0.45, 0));
  const boulders: Array<{ x: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [
    { x: -2.9, z: -1.3, sx: 1.1, sy: 0.72, sz: 0.95, ry: 0.4 },
    { x: 2.8, z: -1.6, sx: 1.25, sy: 0.8, sz: 1.0, ry: 1.1 },
    { x: -1.9, z: -3.1, sx: 0.9, sy: 0.65, sz: 0.85, ry: 2.0 },
    { x: 1.6, z: -3.4, sx: 1.0, sy: 0.68, sz: 1.1, ry: 2.7 },
    { x: 3.2, z: 0.4, sx: 0.85, sy: 0.6, sz: 0.8, ry: 0.8 },
  ];
  boulders.forEach((b, i) => {
    const r = Math.hypot(b.x, b.z);
    const theta = Math.atan2(b.z, b.x);
    const y = terrainHeight(r, theta) + 0.18 * b.sy;
    t.addMesh(group, boulderGeo, rockMat, {
      name: `forest-boulder-${i}`,
      position: [b.x, y, b.z],
      rotation: [0.12, b.ry, 0.08],
      scale: [b.sx, b.sy, b.sz],
      castShadow: true,
    });
  });
}

function buildRooftop(group: THREE.Group, t: ResourceTracker): void {
  const slabMat = t.mat({ color: '#4b4e54', roughness: 0.92 });
  const parapetMat = t.mat({ color: '#585c63', roughness: 0.9 });
  const copingMat = t.mat({ color: '#6b7078', roughness: 0.86 });
  const bulkheadMat = t.mat({ color: '#50545b', roughness: 0.9 });
  const doorMat = t.mat({ color: '#373b42', roughness: 0.76, metalness: 0.15 });
  const ventMat = t.mat({ color: '#636870', roughness: 0.74, metalness: 0.15 });
  const skylineA = t.mat({ color: '#272e3b', roughness: 0.95 });
  const skylineB = t.mat({ color: '#2d3645', roughness: 0.95 });

  // Concrete roof slab (top at y = -0.004)
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.4, 0.2, 9.0)), slabMat, {
    name: 'rooftop-slab',
    position: [0, FLOOR_TOP_Y - 0.1, 0.3],
  });

  // Perimeter parapet wall (back z = -3.8, sides x = ±4.5) + coping caps
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.28, 0.85, 0.28)), parapetMat, {
    name: 'rooftop-parapet-back',
    position: [0, 0.42, -3.8],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(9.36, 0.08, 0.34)), copingMat, {
    name: 'rooftop-coping-back',
    position: [0, 0.88, -3.8],
    castShadow: true,
  });

  for (const [side, xPos] of [
    ['left', -4.5],
    ['right', 4.5],
  ] as const) {
    t.addMesh(group, t.geo(new THREE.BoxGeometry(0.28, 0.85, 8.5)), parapetMat, {
      name: `rooftop-parapet-${side}`,
      position: [xPos, 0.42, 0.35],
      castShadow: true,
    });
    t.addMesh(group, t.geo(new THREE.BoxGeometry(0.34, 0.08, 8.56)), copingMat, {
      name: `rooftop-coping-${side}`,
      position: [xPos, 0.88, 0.35],
      castShadow: true,
    });
  }

  // Rooftop stairwell bulkhead (x in [-3.6, -2.0], z in [-3.4, -1.8])
  t.addMesh(group, t.geo(new THREE.BoxGeometry(1.6, 2.05, 1.6)), bulkheadMat, {
    name: 'rooftop-bulkhead',
    position: [-2.8, 1.02, -2.6],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(1.74, 0.12, 1.74)), copingMat, {
    name: 'rooftop-bulkhead-cap',
    position: [-2.8, 2.08, -2.6],
    castShadow: true,
  });
  t.addMesh(group, t.geo(new THREE.BoxGeometry(0.05, 1.8, 0.84)), doorMat, {
    name: 'rooftop-bulkhead-door',
    position: [-1.99, 0.9, -2.55],
    castShadow: true,
  });

  // 2 AC vent boxes (x = 2.55 and x = 3.55, z = -2.7)
  const acBoxGeo = t.geo(new THREE.BoxGeometry(0.75, 0.62, 0.72));
  const acGrilleGeo = t.geo(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 12));
  for (const [idx, ax] of [2.55, 3.55].entries()) {
    t.addMesh(group, acBoxGeo, ventMat, {
      name: `rooftop-ac-${idx}`,
      position: [ax, 0.306, -2.7],
      castShadow: true,
    });
    t.addMesh(group, acGrilleGeo, doorMat, {
      name: `rooftop-ac-grille-${idx}`,
      position: [ax, 0.635, -2.7],
      castShadow: true,
    });
  }

  // Distant low skyline blocks beyond the parapet (z <= -7.2)
  const skyline: Array<{ x: number; z: number; w: number; h: number; d: number; mat: THREE.Material }> = [
    { x: -8.5, z: -10.5, w: 3.2, h: 7.4, d: 2.8, mat: skylineA },
    { x: -4.8, z: -12.0, w: 3.6, h: 9.2, d: 3.0, mat: skylineB },
    { x: -1.2, z: -10.0, w: 2.8, h: 6.4, d: 2.4, mat: skylineA },
    { x: 2.1, z: -12.5, w: 3.5, h: 10.2, d: 3.2, mat: skylineB },
    { x: 5.8, z: -10.2, w: 3.0, h: 7.2, d: 2.6, mat: skylineA },
    { x: 9.2, z: -11.8, w: 3.4, h: 8.6, d: 2.8, mat: skylineB },
  ];
  skyline.forEach((b, i) => {
    // Base sits below roof level (-3.0) so silhouettes rise cleanly over the parapet
    const centerY = -3.0 + b.h / 2;
    t.addMesh(group, t.geo(new THREE.BoxGeometry(b.w, b.h, b.d)), b.mat, {
      name: `rooftop-skyline-${i}`,
      position: [b.x, centerY, b.z],
    });
  });
}

export function buildEnvironment(id: EnvironmentId): BuiltEnvironment {
  const meta = ENVIRONMENT_META[id];
  const group = new THREE.Group();
  group.name = `environment-${id}`;
  const tracker = createTracker();

  switch (id) {
    case 'none':
    case 'grid':
      break;
    case 'studio':
      buildStudio(group, tracker);
      break;
    case 'room':
      buildRoom(group, tracker);
      break;
    case 'street':
      buildStreet(group, tracker);
      break;
    case 'cafe':
      buildCafe(group, tracker);
      break;
    case 'forest':
      buildForest(group, tracker);
      break;
    case 'rooftop':
      buildRooftop(group, tracker);
      break;
  }

  group.updateMatrixWorld(true);
  const triangleCount = countTriangles(group);

  return {
    group,
    meta,
    triangleCount,
    dispose() {
      tracker.disposeAll();
    },
  };
}
