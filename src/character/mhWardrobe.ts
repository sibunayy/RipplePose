/*
 * The figure's clothes, shoes, hat and hair: MakeHuman garments (built by scripts/mh-clothes from
 * CC0 .mhclo files) fitted to the live body exactly as MPFB fits them (src/makehuman/proxy.ts),
 * then given the body's style proportions and skinned to its skeleton. The body faces a garment
 * covers are hidden (MPFB's delete groups). Glasses and the cape are RipplePose's own procedural
 * pieces (wardrobe.ts / clothing.ts).
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import * as THREE from 'three';
import { CLOTHING_SUITS, type ClothingBottom, type ClothingOuter, type ClothingShoes, type ClothingTop, type HairStyle, type HeldItem } from '../doc/types';
import { DEFAULT_HAIR_COLOR, DEFAULT_WEARABLES } from '../doc/defaults';
import { parseGarment, type Garment } from '../makehuman/garment';
import { fitProxy } from '../makehuman/proxy';
import { bakeLikeBody, type BindData } from './applyBody';
import { buildCapeMesh, refitCapeMesh } from './clothing';
import { buildGlassesWearable, refitGlassesWearable } from './glasses';

export type WardrobeSlot = 'top' | 'bottom' | 'shoes' | 'outer' | 'hair' | 'hat' | 'glasses' | 'held';

export interface WardrobeSelection {
  top: ClothingTop;
  bottom: ClothingBottom;
  shoes: ClothingShoes;
  outer: ClothingOuter;
  hair: HairStyle;
  hat: boolean;
  glasses: boolean;
  held?: HeldItem;
}

export interface WardrobeColors {
  clothing: string;
  shoes: string;
  hair: string;
  hat: string;
  glasses: string;
}

/** What a fit needs from the body: its full hm08 shape and bind data (for style proportions). */
export interface BodyFitContext {
  mhPositions: Float32Array | undefined;
  bind: BindData;
}

interface Entry {
  slot: WardrobeSlot;
  id: string;
  mesh: THREE.SkinnedMesh;
  garment?: Garment;
  rest?: Float32Array<ArrayBuffer>;
}

export interface WardrobeInstance {
  group: THREE.Group;
  entries: Entry[];
  meshes: THREE.SkinnedMesh[];
  /** hm08 body vertices hidden by the worn garments (union) */
  hidden: Set<number>;
}

const cache = new Map<string, Promise<Garment>>();

export function wardrobeUrl(id: string): string {
  return `${import.meta.env.BASE_URL ?? '/'}models/wardrobe/${id}.bin.gz`;
}

async function inflate(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf; // already inflated by the server
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export function loadGarment(id: string): Promise<Garment> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(wardrobeUrl(id))
      .then((r) => {
        if (!r.ok) throw new Error(`wardrobe ${id}: HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then(inflate)
      .then(parseGarment);
    cache.set(id, p);
    p.catch(() => cache.delete(id));
  }
  return p;
}

export function hasAnyWardrobeItems(s: WardrobeSelection): boolean {
  return s.top !== 'none' || s.bottom !== 'none' || s.shoes !== 'none' || s.outer !== 'none' || s.hair !== 'none' || s.hat || s.glasses || (s.held ?? 'none') !== 'none';
}

function colorFor(slot: WardrobeSlot, c: WardrobeColors): string {
  if (slot === 'hair') return c.hair || DEFAULT_HAIR_COLOR;
  if (slot === 'hat') return c.hat || DEFAULT_WEARABLES.hatColor!;
  if (slot === 'glasses') return c.glasses || DEFAULT_WEARABLES.glassesColor!;
  if (slot === 'shoes') return c.shoes;
  return c.clothing;
}

const textureCache = new Map<string, THREE.Texture>();

/** A garment's picture (the .webp next to its .bin.gz); shared by every figure wearing it. */
function garmentTexture(file: string): THREE.Texture {
  let t = textureCache.get(file);
  if (!t) {
    t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL ?? '/'}models/wardrobe/${file}`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    textureCache.set(file, t);
  }
  return t;
}

function material(slot: WardrobeSlot, color: string, zDepth: number, texture?: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: texture ? '#ffffff' : color,
    map: texture ? garmentTexture(texture) : null,
    roughness: slot === 'hair' ? 0.62 : slot === 'shoes' ? 0.5 : 0.72,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  // MakeHuman's z_depth orders layers (skin < underwear < clothes < coats < hair): outer layers win
  // where they touch, instead of flickering.
  m.polygonOffset = true;
  m.polygonOffsetFactor = -zDepth / 25;
  m.polygonOffsetUnits = -zDepth / 25;
  return m;
}

/** Fits one garment to the body: MPFB's fit, then the body's style proportions. */
function fitEntry(e: Entry, ctx: BodyFitContext): void {
  const g = e.garment;
  if (!g || !ctx.mhPositions) return;
  const geo = e.mesh.geometry;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  e.rest = fitProxy(g, ctx.mhPositions, e.rest);
  const si = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const sw = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
  if (!bakeLikeBody(ctx.bind, e.rest, si.array as Uint16Array, sw.array as Float32Array, pos.array as Float32Array)) {
    (pos.array as Float32Array).set(e.rest);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

function garmentMesh(g: Garment, slot: WardrobeSlot, body: THREE.SkinnedMesh, color: string, objectId?: string): THREE.SkinnedMesh {
  const n = g.vertexCount;
  const boneIndex = new Map(body.skeleton.bones.map((b, i) => [b.name, i]));
  const map = g.header.bones.map((name) => {
    const i = boneIndex.get(name);
    if (i === undefined) throw new Error(`wardrobe ${g.header.id}: the skeleton has no bone ${name}`);
    return i;
  });
  const skinIndex = new Uint16Array(n * 4);
  for (let i = 0; i < n * 4; i++) skinIndex[i] = g.skinWeight[i] ? map[g.skinIndex[i]!]! : 0;
  const geo = new THREE.BufferGeometry();
  geo.setIndex(new THREE.BufferAttribute(g.index, 1));
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(g.skinWeight.slice(), 4));
  if (g.uv) geo.setAttribute('uv', new THREE.BufferAttribute(g.uv.slice(), 2));
  const mesh = new THREE.SkinnedMesh(geo, material(slot, color, g.header.zDepth, g.header.texture));
  mesh.name = `wardrobe_${g.header.id}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.userData.lookRole = 'subject';
  mesh.userData.wardrobeSlot = slot;
  mesh.userData.clothingPart = slot;
  if (objectId) mesh.userData.sceneObjectId = objectId;
  return mesh;
}

/** One garment as a skinned mesh fitted to the body and bound to its skeleton. */
export function fittedGarment(
  g: Garment,
  slot: WardrobeSlot,
  id: string,
  body: THREE.SkinnedMesh,
  color: string,
  ctx: BodyFitContext,
  objectId?: string,
): { slot: WardrobeSlot; id: string; mesh: THREE.SkinnedMesh; garment: Garment; rest?: Float32Array<ArrayBuffer> } {
  const e: Entry = { slot, id, mesh: garmentMesh(g, slot, body, color, objectId), garment: g };
  fitEntry(e, ctx);
  e.mesh.bind(body.skeleton, body.bindMatrix);
  return e as Entry & { garment: Garment };
}

export async function buildWardrobeInstance(
  body: THREE.SkinnedMesh,
  sel: WardrobeSelection,
  colors: WardrobeColors,
  ctx: BodyFitContext,
  objectId?: string,
): Promise<WardrobeInstance> {
  const group = new THREE.Group();
  group.name = 'wardrobe_root';
  group.userData.lookRole = 'subject';
  if (objectId) group.userData.sceneObjectId = objectId;
  const requests: [WardrobeSlot, string][] = [];
  if (sel.top !== 'none') requests.push(['top', sel.top]);
  const suit = (CLOTHING_SUITS as readonly string[]).includes(sel.top);
  if (sel.bottom !== 'none' && !suit) requests.push(['bottom', sel.bottom]);
  if (sel.shoes !== 'none') requests.push(['shoes', sel.shoes]);
  if (sel.hair !== 'none') requests.push(['hair', sel.hair]);
  if (sel.hat) requests.push(['hat', 'hat']);
  if (sel.held && sel.held !== 'none') requests.push(['held', sel.held]);
  const settled = await Promise.allSettled(requests.map(([, id]) => loadGarment(id)));
  const entries: Entry[] = [];
  const hidden = new Set<number>();
  settled.forEach((res, i) => {
    const [slot, id] = requests[i]!;
    if (res.status !== 'fulfilled') {
      console.warn(`RipplePose: failed to load wardrobe item ${id}`, res.reason);
      return;
    }
    const g = res.value;
    const e = fittedGarment(g, slot, id, body, colorFor(slot, colors), ctx, objectId);
    const mesh = e.mesh;
    for (const v of g.deleteVerts) hidden.add(v);
    entries.push(e);
    group.add(mesh);
  });
  if (sel.outer === 'cape') {
    const cape = buildCapeMesh(body, colors.clothing, objectId);
    if (cape) {
      entries.push({ slot: 'outer', id: 'cape', mesh: cape });
      group.add(cape);
    }
  }
  if (sel.glasses) {
    const glasses = buildGlassesWearable(
      body,
      colors.glasses || DEFAULT_WEARABLES.glassesColor!,
      objectId,
      ctx.bind.bakes[0]?.src.basePos as Float32Array<ArrayBuffer> | undefined,
      body.geometry.getAttribute('position')?.array as Float32Array<ArrayBuffer> | undefined,
    );
    entries.push({ slot: 'glasses', id: 'glasses', mesh: glasses });
    group.add(glasses);
  }
  return { group, entries, meshes: entries.map((e) => e.mesh), hidden };
}

/** Refits every garment after the body was re-baked (new shape or proportions). */
export function refitWardrobeInstance(inst: WardrobeInstance | null, body: THREE.SkinnedMesh, ctx: BodyFitContext): void {
  if (!inst) return;
  for (const e of inst.entries) {
    if (e.garment) fitEntry(e, ctx);
    else if (e.slot === 'outer') refitCapeMesh(e.mesh, body);
    else if (e.slot === 'glasses') refitGlassesWearable(e.mesh, body, ctx.bind.bakes[0]?.src.basePos);
    e.mesh.bind(body.skeleton, body.bindMatrix);
  }
}

export function syncWardrobeBindMatrix(inst: WardrobeInstance | null, body: THREE.SkinnedMesh): void {
  if (!inst) return;
  for (const e of inst.entries) {
    if (e.mesh.skeleton !== body.skeleton || !e.mesh.bindMatrix.equals(body.bindMatrix)) e.mesh.bind(body.skeleton, body.bindMatrix);
  }
}

export function updateWardrobeColors(inst: WardrobeInstance | null, colors: WardrobeColors): void {
  if (!inst) return;
  for (const e of inst.entries) {
    const m = e.mesh.material;
    if (m instanceof THREE.MeshStandardMaterial && !m.map) m.color.set(colorFor(e.slot, colors));
  }
}

export function disposeWardrobeGroup(group: THREE.Object3D): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) m?.dispose(); // textures are shared (textureCache) and stay
  });
}

/**
 * The body's triangles minus those touching a hidden vertex (MPFB's MASK modifier removes every
 * face with a masked vertex). `full` is the body's complete index, `renderToMh` maps render
 * vertices to hm08 vertices.
 */
export function maskedBodyIndex(full: ArrayLike<number>, renderToMh: ArrayLike<number>, hidden: ReadonlySet<number>): Uint32Array {
  if (hidden.size === 0) return Uint32Array.from(full);
  const out: number[] = [];
  for (let t = 0; t < full.length; t += 3) {
    const a = full[t]!, b = full[t + 1]!, c = full[t + 2]!;
    if (hidden.has(renderToMh[a]!) || hidden.has(renderToMh[b]!) || hidden.has(renderToMh[c]!)) continue;
    out.push(a, b, c);
  }
  return Uint32Array.from(out);
}
