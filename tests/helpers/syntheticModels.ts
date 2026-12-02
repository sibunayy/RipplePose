function buildBoxMesh(
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  segX = 2,
  segY = 2,
  segZ = 2,
): { positions: number[]; normals: number[]; indices: number[] } {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;

  function addFace(
    uAxis: [number, number, number],
    vAxis: [number, number, number],
    normal: [number, number, number],
    uSeg: number,
    vSeg: number,
  ) {
    const base = positions.length / 3;
    for (let iv = 0; iv <= vSeg; iv++) {
      const v = (iv / vSeg) * 2 - 1;
      for (let iu = 0; iu <= uSeg; iu++) {
        const u = (iu / uSeg) * 2 - 1;
        const px = cx + uAxis[0] * u * hx + vAxis[0] * v * hy + normal[0] * hx;
        const py = cy + uAxis[1] * u * hx + vAxis[1] * v * hy + normal[1] * hy;
        const pz = cz + uAxis[2] * u * hx + vAxis[2] * v * hy + normal[2] * hz;
        // Adjust using exact axis scaling
        void px;
        void py;
        void pz;
      }
    }
    void base;
  }
  void addFace;

  // Clean axis-aligned face builder
  function face(
    nx: number,
    ny: number,
    nz: number,
    ux: number,
    uy: number,
    uz: number,
    vx: number,
    vy: number,
    vz: number,
    uSeg: number,
    vSeg: number,
  ) {
    const base = positions.length / 3;
    for (let iv = 0; iv <= vSeg; iv++) {
      const vt = (iv / vSeg) * 2 - 1;
      for (let iu = 0; iu <= uSeg; iu++) {
        const ut = (iu / uSeg) * 2 - 1;
        positions.push(
          cx + (nx + ux * ut + vx * vt) * hx,
          cy + (ny + uy * ut + vy * vt) * hy,
          cz + (nz + uz * ut + vz * vt) * hz,
        );
        normals.push(nx, ny, nz);
      }
    }
    const stride = uSeg + 1;
    for (let iv = 0; iv < vSeg; iv++) {
      for (let iu = 0; iu < uSeg; iu++) {
        const a = base + iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
  }

  // +Z, -Z, +X, -X, +Y, -Y
  face(0, 0, 1, 1, 0, 0, 0, 1, 0, segX, segY);
  face(0, 0, -1, -1, 0, 0, 0, 1, 0, segX, segY);
  face(1, 0, 0, 0, 0, -1, 0, 1, 0, segZ, segY);
  face(-1, 0, 0, 0, 0, 1, 0, 1, 0, segZ, segY);
  face(0, 1, 0, 1, 0, 0, 0, 0, -1, segX, segZ);
  face(0, -1, 0, 1, 0, 0, 0, 0, 1, segX, segZ);

  return { positions, normals, indices };
}

function mergeParts(parts: Array<{ positions: number[]; normals: number[]; indices: number[] }>) {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  for (const part of parts) {
    const offset = positions.length / 3;
    positions.push(...part.positions);
    normals.push(...part.normals);
    for (const idx of part.indices) {
      indices.push(idx + offset);
    }
  }

  return { positions, normals, indices };
}

function createHumanoidGeometryParts() {
  return mergeParts([
    // Pelvis / Hips
    buildBoxMesh(0, 0.92, 0, 0.28, 0.16, 0.18, 2, 2, 2),
    // Torso / Chest
    buildBoxMesh(0, 1.2, 0, 0.32, 0.4, 0.2, 2, 3, 2),
    // Neck
    buildBoxMesh(0, 1.44, 0, 0.1, 0.08, 0.1, 1, 1, 1),
    // Head
    buildBoxMesh(0, 1.59, 0, 0.18, 0.22, 0.2, 2, 2, 2),
    // Left Arm (T-pose +X)
    buildBoxMesh(0.32, 1.34, 0, 0.32, 0.09, 0.09, 3, 1, 1),
    buildBoxMesh(0.62, 1.34, 0, 0.28, 0.08, 0.08, 3, 1, 1),
    // Right Arm (T-pose -X)
    buildBoxMesh(-0.32, 1.34, 0, 0.32, 0.09, 0.09, 3, 1, 1),
    buildBoxMesh(-0.62, 1.34, 0, 0.28, 0.08, 0.08, 3, 1, 1),
    // Left Leg (+X)
    buildBoxMesh(0.1, 0.64, 0, 0.12, 0.4, 0.12, 1, 3, 1),
    buildBoxMesh(0.1, 0.24, 0, 0.1, 0.4, 0.1, 1, 3, 1),
    buildBoxMesh(0.1, 0.03, 0.04, 0.1, 0.06, 0.2, 1, 1, 2),
    // Right Leg (-X)
    buildBoxMesh(-0.1, 0.64, 0, 0.12, 0.4, 0.12, 1, 3, 1),
    buildBoxMesh(-0.1, 0.24, 0, 0.1, 0.4, 0.1, 1, 3, 1),
    buildBoxMesh(-0.1, 0.03, 0.04, 0.1, 0.06, 0.2, 1, 1, 2),
  ]);
}

function geometryToObjText(
  name: string,
  geo: { positions: number[]; normals: number[]; indices: number[] },
): string {
  const lines: string[] = [`# Synthetic ${name}`, `o ${name}`];
  for (let i = 0; i < geo.positions.length; i += 3) {
    lines.push(
      `v ${geo.positions[i]!.toFixed(4)} ${geo.positions[i + 1]!.toFixed(4)} ${geo.positions[i + 2]!.toFixed(4)}`,
    );
  }
  for (let i = 0; i < geo.normals.length; i += 3) {
    lines.push(
      `vn ${geo.normals[i]!.toFixed(4)} ${geo.normals[i + 1]!.toFixed(4)} ${geo.normals[i + 2]!.toFixed(4)}`,
    );
  }
  for (let i = 0; i < geo.indices.length; i += 3) {
    const a = geo.indices[i]! + 1;
    const b = geo.indices[i + 1]! + 1;
    const c = geo.indices[i + 2]! + 1;
    lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
  }
  return lines.join('\n') + '\n';
}

export function createSyntheticObjText(): string {
  const box = buildBoxMesh(0, 0.5, 0, 1, 1, 1, 1, 1, 1);
  return geometryToObjText('SyntheticBox', box);
}

export function createSyntheticHumanoidObjText(): string {
  const humanoid = createHumanoidGeometryParts();
  return geometryToObjText('SyntheticHumanoid', humanoid);
}

function padTo4(len: number): number {
  return (len + 3) & ~3;
}

function assembleGlb(jsonObj: unknown, binData: Uint8Array): Uint8Array {
  const jsonText = JSON.stringify(jsonObj);
  const jsonBytesRaw = new TextEncoder().encode(jsonText);
  const jsonPaddedLen = padTo4(jsonBytesRaw.byteLength);
  const jsonChunk = new Uint8Array(jsonPaddedLen);
  jsonChunk.set(jsonBytesRaw);
  for (let i = jsonBytesRaw.byteLength; i < jsonPaddedLen; i++) {
    jsonChunk[i] = 0x20; // space padding for JSON chunk
  }

  const binPaddedLen = padTo4(binData.byteLength);
  const binChunk = new Uint8Array(binPaddedLen);
  binChunk.set(binData);

  const totalLen = 12 + 8 + jsonPaddedLen + 8 + binPaddedLen;
  const glb = new Uint8Array(totalLen);
  const view = new DataView(glb.buffer);

  // Header
  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true); // version 2
  view.setUint32(8, totalLen, true);

  // JSON chunk
  view.setUint32(12, jsonPaddedLen, true);
  view.setUint32(16, 0x4e4f534a, true); // 'JSON'
  glb.set(jsonChunk, 20);

  // BIN chunk
  const binHeaderOffset = 20 + jsonPaddedLen;
  view.setUint32(binHeaderOffset, binPaddedLen, true);
  view.setUint32(binHeaderOffset + 4, 0x004e4942, true); // 'BIN\0'
  glb.set(binChunk, binHeaderOffset + 8);

  return glb;
}

function computeVec3Bounds(positions: number[]): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (x < min[0]) min[0] = x;
    if (y < min[1]) min[1] = y;
    if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x;
    if (y > max[1]) max[1] = y;
    if (z > max[2]) max[2] = z;
  }
  return { min, max };
}

export function createSyntheticStaticGlbBytes(): Uint8Array {
  const geo = createHumanoidGeometryParts();
  const posArr = new Float32Array(geo.positions);
  const nrmArr = new Float32Array(geo.normals);
  const idxArr = new Uint16Array(geo.indices);

  const posBytes = posArr.byteLength;
  const nrmBytes = nrmArr.byteLength;
  const idxBytes = padTo4(idxArr.byteLength);

  const bin = new Uint8Array(posBytes + nrmBytes + idxBytes);
  bin.set(new Uint8Array(posArr.buffer), 0);
  bin.set(new Uint8Array(nrmArr.buffer), posBytes);
  bin.set(new Uint8Array(idxArr.buffer), posBytes + nrmBytes);

  const bounds = computeVec3Bounds(geo.positions);

  const gltf = {
    asset: { version: '2.0', generator: 'RipplePose Synthetic' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'StaticHumanoid', mesh: 0 }],
    meshes: [
      {
        name: 'StaticHumanoidMesh',
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1 },
            indices: 2,
          },
        ],
      },
    ],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes, target: 34962 },
      { buffer: 0, byteOffset: posBytes, byteLength: nrmBytes, target: 34962 },
      { buffer: 0, byteOffset: posBytes + nrmBytes, byteLength: idxArr.byteLength, target: 34963 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: posArr.length / 3,
        type: 'VEC3',
        min: bounds.min,
        max: bounds.max,
      },
      {
        bufferView: 1,
        componentType: 5126,
        count: nrmArr.length / 3,
        type: 'VEC3',
      },
      {
        bufferView: 2,
        componentType: 5123,
        count: idxArr.length,
        type: 'SCALAR',
      },
    ],
  };

  return assembleGlb(gltf, bin);
}

export function createSyntheticRiggedGlbBytes(opts?: { style?: 'vrm1' | 'vrm0' | 'mixamo' }): Uint8Array {
  const style = opts?.style ?? 'vrm1';
  const geo = createHumanoidGeometryParts();
  const vertCount = geo.positions.length / 3;

  // 17 humanoid joints
  const sign = style === 'vrm0' ? -1 : 1; // VRM0 faces -Z so left is -X; VRM1/Mixamo face +Z so left is +X
  interface JointSpec {
    slot: string;
    mixamoName: string;
    parent: number;
    t: [number, number, number];
  }

  const jointSpecs: JointSpec[] = [
    { slot: 'hips', mixamoName: 'mixamorig:Hips', parent: -1, t: [0, 0.9, 0] },
    { slot: 'spine', mixamoName: 'mixamorig:Spine', parent: 0, t: [0, 0.15, 0] },
    { slot: 'chest', mixamoName: 'mixamorig:Spine2', parent: 1, t: [0, 0.2, 0] },
    { slot: 'neck', mixamoName: 'mixamorig:Neck', parent: 2, t: [0, 0.2, 0] },
    { slot: 'head', mixamoName: 'mixamorig:Head', parent: 3, t: [0, 0.1, 0] },
    { slot: 'leftUpperArm', mixamoName: 'mixamorig:LeftArm', parent: 2, t: [0.18 * sign, 0.12, 0] },
    { slot: 'leftLowerArm', mixamoName: 'mixamorig:LeftForeArm', parent: 5, t: [0.26 * sign, 0, 0] },
    { slot: 'leftHand', mixamoName: 'mixamorig:LeftHand', parent: 6, t: [0.24 * sign, 0, 0] },
    { slot: 'rightUpperArm', mixamoName: 'mixamorig:RightArm', parent: 2, t: [-0.18 * sign, 0.12, 0] },
    { slot: 'rightLowerArm', mixamoName: 'mixamorig:RightForeArm', parent: 8, t: [-0.26 * sign, 0, 0] },
    { slot: 'rightHand', mixamoName: 'mixamorig:RightHand', parent: 9, t: [-0.24 * sign, 0, 0] },
    { slot: 'leftUpperLeg', mixamoName: 'mixamorig:LeftUpLeg', parent: 0, t: [0.1 * sign, -0.05, 0] },
    { slot: 'leftLowerLeg', mixamoName: 'mixamorig:LeftLeg', parent: 11, t: [0, -0.4, 0] },
    { slot: 'leftFoot', mixamoName: 'mixamorig:LeftFoot', parent: 12, t: [0, -0.4, 0] },
    { slot: 'rightUpperLeg', mixamoName: 'mixamorig:RightUpLeg', parent: 0, t: [-0.1 * sign, -0.05, 0] },
    { slot: 'rightLowerLeg', mixamoName: 'mixamorig:RightLeg', parent: 14, t: [0, -0.4, 0] },
    { slot: 'rightFoot', mixamoName: 'mixamorig:RightFoot', parent: 15, t: [0, -0.4, 0] },
  ];

  // Node 0 = SkinnedMesh, Nodes 1..17 = joints
  const jointNodeOffset = 1;
  const childrenByJoint: number[][] = jointSpecs.map(() => []);
  for (let i = 0; i < jointSpecs.length; i++) {
    const p = jointSpecs[i]!.parent;
    if (p >= 0) {
      childrenByJoint[p]!.push(jointNodeOffset + i);
    }
  }

  const nodes: Array<Record<string, unknown>> = [
    { name: 'SkinnedHumanoid', mesh: 0, skin: 0 },
    ...jointSpecs.map((j, i) => ({
      name: style === 'mixamo' ? j.mixamoName : j.slot,
      translation: j.t,
      ...(childrenByJoint[i]!.length > 0 ? { children: childrenByJoint[i] } : {}),
    })),
  ];

  // Compute world translations for inverseBindMatrices
  const worldPos: Array<[number, number, number]> = [];
  for (let i = 0; i < jointSpecs.length; i++) {
    const j = jointSpecs[i]!;
    if (j.parent < 0) {
      worldPos.push([...j.t]);
    } else {
      const p = worldPos[j.parent]!;
      worldPos.push([p[0] + j.t[0], p[1] + j.t[1], p[2] + j.t[2]]);
    }
  }

  const ibmArr = new Float32Array(jointSpecs.length * 16);
  for (let i = 0; i < jointSpecs.length; i++) {
    const base = i * 16;
    ibmArr[base + 0] = 1;
    ibmArr[base + 5] = 1;
    ibmArr[base + 10] = 1;
    ibmArr[base + 15] = 1;
    ibmArr[base + 12] = -worldPos[i]![0];
    ibmArr[base + 13] = -worldPos[i]![1];
    ibmArr[base + 14] = -worldPos[i]![2];
  }

  const posArr = new Float32Array(geo.positions);
  const nrmArr = new Float32Array(geo.normals);
  const jointsArr = new Uint16Array(vertCount * 4);
  const weightsArr = new Float32Array(vertCount * 4);
  for (let v = 0; v < vertCount; v++) {
    jointsArr[v * 4] = 0; // bound to hips
    weightsArr[v * 4] = 1;
  }
  const idxArr = new Uint16Array(geo.indices);

  const posBytes = posArr.byteLength;
  const nrmBytes = nrmArr.byteLength;
  const jntBytes = padTo4(jointsArr.byteLength);
  const wgtBytes = weightsArr.byteLength;
  const idxBytes = padTo4(idxArr.byteLength);
  const ibmBytes = ibmArr.byteLength;

  const bin = new Uint8Array(posBytes + nrmBytes + jntBytes + wgtBytes + idxBytes + ibmBytes);
  let off = 0;
  bin.set(new Uint8Array(posArr.buffer), off);
  const posOff = off;
  off += posBytes;

  bin.set(new Uint8Array(nrmArr.buffer), off);
  const nrmOff = off;
  off += nrmBytes;

  bin.set(new Uint8Array(jointsArr.buffer), off);
  const jntOff = off;
  off += jntBytes;

  bin.set(new Uint8Array(weightsArr.buffer), off);
  const wgtOff = off;
  off += wgtBytes;

  bin.set(new Uint8Array(idxArr.buffer), off);
  const idxOff = off;
  off += idxBytes;

  bin.set(new Uint8Array(ibmArr.buffer), off);
  const ibmOff = off;

  const bounds = computeVec3Bounds(geo.positions);

  const extensions: Record<string, unknown> = {};
  const extensionsUsed: string[] = [];

  if (style === 'vrm1') {
    const humanBones: Record<string, { node: number }> = {};
    jointSpecs.forEach((j, i) => {
      humanBones[j.slot] = { node: jointNodeOffset + i };
    });
    extensions.VRMC_vrm = {
      specVersion: '1.0',
      humanoid: { humanBones },
    };
    extensionsUsed.push('VRMC_vrm');
  } else if (style === 'vrm0') {
    const humanBones = jointSpecs.map((j, i) => ({
      bone: j.slot,
      node: jointNodeOffset + i,
      useDefaultValues: true,
    }));
    extensions.VRM = {
      exporterVersion: 'Synthetic-0.1',
      humanoid: { humanBones },
    };
    extensionsUsed.push('VRM');
  }

  const gltf: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'RipplePose Synthetic' },
    scene: 0,
    scenes: [{ nodes: [0, jointNodeOffset] }],
    nodes,
    skins: [
      {
        inverseBindMatrices: 5,
        skeleton: jointNodeOffset,
        joints: jointSpecs.map((_, i) => jointNodeOffset + i),
      },
    ],
    meshes: [
      {
        name: 'SkinnedHumanoidMesh',
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, JOINTS_0: 2, WEIGHTS_0: 3 },
            indices: 4,
          },
        ],
      },
    ],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: posOff, byteLength: posBytes, target: 34962 },
      { buffer: 0, byteOffset: nrmOff, byteLength: nrmBytes, target: 34962 },
      { buffer: 0, byteOffset: jntOff, byteLength: jointsArr.byteLength, target: 34962 },
      { buffer: 0, byteOffset: wgtOff, byteLength: wgtBytes, target: 34962 },
      { buffer: 0, byteOffset: idxOff, byteLength: idxArr.byteLength, target: 34963 },
      { buffer: 0, byteOffset: ibmOff, byteLength: ibmBytes },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: vertCount,
        type: 'VEC3',
        min: bounds.min,
        max: bounds.max,
      },
      { bufferView: 1, componentType: 5126, count: vertCount, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: vertCount, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: vertCount, type: 'VEC4' },
      { bufferView: 4, componentType: 5123, count: idxArr.length, type: 'SCALAR' },
      { bufferView: 5, componentType: 5126, count: jointSpecs.length, type: 'MAT4' },
    ],
    ...(extensionsUsed.length > 0 ? { extensions, extensionsUsed } : {}),
  };

  return assembleGlb(gltf, bin);
}
