import { strToU8, zipSync } from 'fflate';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyzeLoadedModel } from '../../src/import/analyzeImport';
import { loadModelFromBytes } from '../../src/import/modelLoader';
import { disposeObject3D } from '../../src/import/normalizeModel';
import { ACCEPTED_MODEL_EXTENSIONS, detectModelFormat } from '../../src/import/types';
import { extractModelZipBundle, MAX_ZIP_ENTRIES } from '../../src/import/zipBundle';

interface MiniNode {
  nodeType: number;
  nodeName: string;
  tagName: string;
  textContent: string;
  childNodes: MiniNode[];
  children: MiniNode[];
  parentNode: MiniNode | null;
  getAttribute: (name: string) => string | null;
  hasAttribute: (name: string) => boolean;
  getElementsByTagName: (name: string) => MiniNode[];
}

function findByTag(node: MiniNode, name: string, out: MiniNode[] = []): MiniNode[] {
  for (const child of node.children) {
    if (child.nodeName === name) out.push(child);
    findByTag(child, name, out);
  }
  return out;
}

function parseXmlToMiniDom(xml: string): MiniNode & { documentElement: MiniNode } {
  const cleaned = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  const makeNode = (
    nodeType: number,
    nodeName: string,
    parentNode: MiniNode | null,
    attrs: Map<string, string>,
    textContent = '',
  ): MiniNode => {
    const node: MiniNode = {
      nodeType,
      nodeName,
      tagName: nodeType === 1 ? nodeName : '',
      textContent,
      childNodes: [],
      children: [],
      parentNode,
      getAttribute: (name: string) => attrs.get(name) ?? null,
      hasAttribute: (name: string) => attrs.has(name),
      getElementsByTagName: (name: string) => findByTag(node, name),
    };
    return node;
  };
  const root = makeNode(9, '#document', null, new Map()) as MiniNode & { documentElement?: MiniNode };
  const stack: MiniNode[] = [root];
  const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(cleaned)) !== null) {
    const [, isClose, tag, attrStr, selfClose, text] = match;
    const parent = stack[stack.length - 1]!;
    if (text !== undefined) {
      if (text.length > 0) {
        parent.childNodes.push(makeNode(3, '#text', parent, new Map(), text));
      }
      continue;
    }
    if (isClose) {
      const el = stack.pop()!;
      el.textContent = el.childNodes.map((c) => c.textContent).join('');
      continue;
    }
    const attrs = new Map<string, string>();
    const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am: RegExpExecArray | null;
    while ((am = attrRe.exec(attrStr ?? '')) !== null) {
      attrs.set(am[1]!, am[2] ?? am[3] ?? '');
    }
    const el = makeNode(1, tag!, parent, attrs);
    parent.childNodes.push(el);
    parent.children.push(el);
    if (!selfClose) {
      stack.push(el);
    }
  }
  root.documentElement = root.children[0]!;
  return root as MiniNode & { documentElement: MiniNode };
}

const origDomParser = (globalThis as { DOMParser?: unknown }).DOMParser;

beforeAll(() => {
  if (typeof (globalThis as { DOMParser?: unknown }).DOMParser === 'undefined') {
    (globalThis as { DOMParser?: unknown }).DOMParser = class {
      parseFromString(str: string) {
        return parseXmlToMiniDom(str);
      }
    };
  }
});

afterAll(() => {
  if (origDomParser === undefined) {
    delete (globalThis as { DOMParser?: unknown }).DOMParser;
  } else {
    (globalThis as { DOMParser?: unknown }).DOMParser = origDomParser;
  }
});

function createMinimalColladaXml(upAxis: 'Y_UP' | 'Z_UP' = 'Z_UP'): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <unit name="meter" meter="1"/>
    <up_axis>${upAxis}</up_axis>
  </asset>
  <library_geometries>
    <geometry id="tri-mesh" name="Triangle">
      <mesh>
        <source id="tri-positions">
          <float_array id="tri-positions-array" count="9">0 0 0 1 0 0 0 1 0</float_array>
          <technique_common>
            <accessor source="#tri-positions-array" count="3" stride="3">
              <param name="X" type="float"/>
              <param name="Y" type="float"/>
              <param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="tri-vertices">
          <input semantic="POSITION" source="#tri-positions"/>
        </vertices>
        <triangles count="1">
          <input semantic="VERTEX" source="#tri-vertices" offset="0"/>
          <p>0 1 2</p>
        </triangles>
      </mesh>
    </geometry>
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene" name="Scene">
      <node id="TriangleNode" name="TriangleNode" type="NODE">
        <instance_geometry url="#tri-mesh"/>
      </node>
    </visual_scene>
  </library_visual_scenes>
  <scene>
    <instance_visual_scene url="#Scene"/>
  </scene>
</COLLADA>`;
}

const MINIMAL_OBJ = `mtllib hero.mtl
v 0 0 0
v 1 0 0
v 0 1 0
vt 0 0
vt 1 0
vt 0 1
usemtl HeroMat
f 1/1 2/2 3/3
`;

const MINIMAL_MTL = `newmtl HeroMat
Kd 0.8 0.2 0.2
`;

// 1x1 transparent PNG bytes
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

describe('detectModelFormat & ACCEPTED_MODEL_EXTENSIONS', () => {
  it('detects .dae, .zip, and all supported 3D formats', () => {
    expect(detectModelFormat('character.dae')).toBe('dae');
    expect(detectModelFormat('CHARACTER.DAE')).toBe('dae');
    expect(detectModelFormat('bundle.zip')).toBe('zip');
    expect(detectModelFormat('BUNDLE.ZIP')).toBe('zip');
    expect(detectModelFormat('hero.fbx')).toBe('fbx');
    expect(detectModelFormat('hero.glb')).toBe('glb');
    expect(detectModelFormat('hero.vrm')).toBe('vrm');
    expect(detectModelFormat('prop.obj')).toBe('obj');
    expect(detectModelFormat('scene.gltf')).toBe('gltf');
    expect(ACCEPTED_MODEL_EXTENSIONS).toBe('.glb,.gltf,.vrm,.fbx,.obj,.dae,.zip');
  });
});

describe('extractModelZipBundle', () => {
  it('resolves OBJ + MTL + nested textures/albedo.png while ignoring __MACOSX junk', async () => {
    const zipBytes = zipSync({
      '__MACOSX/._hero.obj': strToU8('junk'),
      '__MACOSX/textures/._albedo.png': strToU8('junk'),
      '.DS_Store': strToU8('junk'),
      'model/hero.obj': strToU8(MINIMAL_OBJ),
      'model/hero.mtl': strToU8(MINIMAL_MTL),
      'model/textures/albedo.png': TINY_PNG,
    });

    const bundle = await extractModelZipBundle(zipBytes);
    expect(bundle.primary.format).toBe('obj');
    expect(bundle.primary.path).toBe('model/hero.obj');
    expect(bundle.mtlFile?.path).toBe('model/hero.mtl');

    // Relative path from model dir
    expect(bundle.resolveCompanion('textures/albedo.png')?.path).toBe('model/textures/albedo.png');
    // Absolute Windows artist path fallback by basename
    expect(bundle.resolveCompanion('C:\\Artist\\tex\\albedo.png')?.path).toBe(
      'model/textures/albedo.png',
    );
    // Relative parent path fallback
    expect(bundle.resolveCompanion('../textures/albedo.png')?.path).toBe(
      'model/textures/albedo.png',
    );
  });

  it('prefers higher-priority and shallower model files when multiple exist', async () => {
    const zipBytes = zipSync({
      'nested/prop.obj': strToU8(MINIMAL_OBJ),
      'deep/sub/hero.glb': new Uint8Array([1, 2, 3]),
      'hero.glb': new Uint8Array([4, 5, 6]),
    });

    const bundle = await extractModelZipBundle(zipBytes);
    expect(bundle.primary.format).toBe('glb');
    expect(bundle.primary.path).toBe('hero.glb');
  });

  it('rejects path traversal entries (../evil.obj)', async () => {
    const zipBytes = zipSync({
      '../evil.obj': strToU8(MINIMAL_OBJ),
    });

    await expect(extractModelZipBundle(zipBytes)).rejects.toThrow(/unsafe file path/i);
  });

  it('rejects ZIPs with no 3D model inside', async () => {
    const zipBytes = zipSync({
      'textures/albedo.png': TINY_PNG,
      'readme.txt': strToU8('no model here'),
    });

    await expect(extractModelZipBundle(zipBytes)).rejects.toThrow(
      /No 3D model \(\.glb, \.gltf, \.vrm, \.fbx, \.obj, or \.dae\) was found/i,
    );
  });

  it('rejects ZIPs with too many entries', async () => {
    const entries: Record<string, Uint8Array> = {};
    for (let i = 0; i < MAX_ZIP_ENTRIES + 2; i++) {
      entries[`file_${i}.png`] = new Uint8Array([1]);
    }
    const zipBytes = zipSync(entries);

    await expect(extractModelZipBundle(zipBytes)).rejects.toThrow(/too many entries/i);
  });

  it('rejects ZIPs whose uncompressed size exceeds 200 MB', async () => {
    // 205 MB of zeros compresses down to a few hundred KB in deflate
    const huge = new Uint8Array(205 * 1024 * 1024);
    const zipBytes = zipSync({ 'huge.obj': huge }, { level: 6 });

    await expect(extractModelZipBundle(zipBytes)).rejects.toThrow(/more than 200 MB/i);
  });
});

describe('loadModelFromBytes (.dae & .zip)', () => {
  it('loads a minimal Collada (.dae) Z-up triangle mesh', async () => {
    const daeBytes = strToU8(createMinimalColladaXml('Z_UP'));
    const loaded = await loadModelFromBytes(daeBytes, 'dae', 'triangle.dae');

    expect(loaded.format).toBe('dae');
    const { analysis } = analyzeLoadedModel(loaded, {
      filename: 'triangle.dae',
      fileSizeBytes: daeBytes.byteLength,
    });
    expect(analysis.triangleCount).toBe(1);
    expect(analysis.meshCount).toBe(1);
    expect(analysis.detection).toBe('static');

    // ColladaLoader rotates Z_UP scenes by -PI/2 around X to convert to Y-up
    expect(loaded.root.rotation.x).toBeCloseTo(-Math.PI / 2, 5);

    disposeObject3D(loaded.root);
  });

  it('loads a .zip containing an .obj and .mtl', async () => {
    const zipBytes = zipSync({
      'hero.obj': strToU8(MINIMAL_OBJ),
      'hero.mtl': strToU8(MINIMAL_MTL),
    });

    const loaded = await loadModelFromBytes(zipBytes, 'zip', 'hero.zip');
    expect(loaded.format).toBe('zip');

    const { analysis } = analyzeLoadedModel(loaded, {
      filename: 'hero.zip',
      fileSizeBytes: zipBytes.byteLength,
    });
    expect(analysis.triangleCount).toBe(1);
    expect(analysis.meshCount).toBe(1);

    let matName = '';
    loaded.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material && !Array.isArray(mesh.material)) {
        matName = mesh.material.name;
      }
    });
    expect(matName).toBe('HeroMat');

    disposeObject3D(loaded.root);
  });

  it('loads a .zip containing a .dae Collada mesh', async () => {
    const zipBytes = zipSync({
      'mesh/triangle.dae': strToU8(createMinimalColladaXml('Y_UP')),
    });

    const loaded = await loadModelFromBytes(zipBytes, 'zip', 'collada-bundle.zip');
    expect(loaded.format).toBe('zip');

    const { analysis } = analyzeLoadedModel(loaded, {
      filename: 'collada-bundle.zip',
      fileSizeBytes: zipBytes.byteLength,
    });
    expect(analysis.triangleCount).toBe(1);
    expect(analysis.meshCount).toBe(1);

    disposeObject3D(loaded.root);
  });
});
