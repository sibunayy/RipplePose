import type { SceneDoc, SceneObject } from '../doc/types';
import {
  EXPORT_PASS_META,
  type ColourIdLegendEntry,
  type ExportLayerNode,
  type ExportPassId,
} from './types';

export const BACKDROP_PASS_IDS = new Set<ExportPassId>([
  'shadows',
  'ao',
  'lighting',
  'depth',
  'normals',
]);

const CLIPPED_PASS_ORDER: ExportPassId[] = [
  'colour-id',
  'normals',
  'depth',
  'lighting',
  'ao',
  'shadows',
];

function hslToHex(hDeg: number, sPct: number, lPct: number): string {
  const h = ((hDeg % 360) + 360) % 360;
  const s = Math.max(0, Math.min(100, sPct)) / 100;
  const l = Math.max(0, Math.min(100, lPct)) / 100;

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (h < 60) {
    r1 = c;
    g1 = x;
  } else if (h < 120) {
    r1 = x;
    g1 = c;
  } else if (h < 180) {
    g1 = c;
    b1 = x;
  } else if (h < 240) {
    g1 = x;
    b1 = c;
  } else if (h < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  const toHex = (v: number): string =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');

  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`;
}

/**
 * Curated deterministic high-contrast colour palette using golden-angle HSL spacing
 * so adjacent objects remain visually distinct in Colour ID passes.
 */
export function colourIdForIndex(index: number): string {
  const i = Math.max(0, Math.floor(index));
  const hue = (i * 137.508 + 18) % 360;
  const sat = i % 2 === 0 ? 84 : 72;
  const light = i % 3 === 0 ? 54 : i % 3 === 1 ? 62 : 46;
  return hslToHex(hue, sat, light);
}

function isObjectEffectivelyVisible(doc: SceneDoc, obj: SceneObject): boolean {
  let curr: SceneObject | undefined = obj;
  const visited = new Set<string>();
  while (curr) {
    if (!curr.visible) return false;
    if (!curr.parentId || visited.has(curr.id)) break;
    visited.add(curr.id);
    curr = doc.objects[curr.parentId];
  }
  return true;
}

/**
 * Assigns deterministic Colour ID hex codes to all visible non-group objects in `doc.order`.
 */
export function buildColourIdMap(doc: SceneDoc): {
  map: Map<string, string>;
  legend: ColourIdLegendEntry[];
} {
  const map = new Map<string, string>();
  const legend: ColourIdLegendEntry[] = [];
  let idx = 0;

  for (const id of doc.order) {
    const obj = doc.objects[id];
    if (!obj || obj.kind === 'group') continue;
    if (!isObjectEffectivelyVisible(doc, obj)) continue;

    const hex = colourIdForIndex(idx++);
    map.set(obj.id, hex);
    legend.push({
      objectId: obj.id,
      name: obj.name,
      kind: obj.kind,
      hex,
    });
  }

  return { map, legend };
}

interface SortableNodeEntry {
  node: ExportLayerNode;
  depth: number;
  orderIndex: number;
}

/**
 * Builds the visual **top-to-bottom** export layer tree:
 * 1. Visible objects & non-empty `GroupObject` folders sorted front-to-back (lowest depth first),
 *    wrapping any object with requested passes in a per-object folder containing `Line Art`
 *    (unclipped at top), clipped passes (`clipping: true`), and the base object layer at bottom.
 * 2. `"Backdrop"` at the bottom (only when `!opts.transparent`), wrapped in a `"Backdrop"` folder
 *    with clipped backdrop passes when applicable.
 */
export function buildExportLayerTree(
  doc: SceneDoc,
  opts: {
    transparent: boolean;
    passes: ExportPassId[];
    objectDepths: Map<string, number>;
  },
): ExportLayerNode[] {
  const result: ExportLayerNode[] = [];

  const passSet = new Set(opts.passes);
  const hasLineArt = passSet.has('line-art');
  const clippedObjectPasses = CLIPPED_PASS_ORDER.filter((p) => passSet.has(p));
  const hasObjectPasses = hasLineArt || clippedObjectPasses.length > 0;

  const childrenByParent = new Map<string, string[]>();
  const rootIds: string[] = [];
  const orderIndexMap = new Map<string, number>();

  doc.order.forEach((id, idx) => {
    orderIndexMap.set(id, idx);
    const obj = doc.objects[id];
    if (!obj || !obj.visible) return;

    const parent = obj.parentId ? doc.objects[obj.parentId] : undefined;
    if (parent && parent.kind === 'group') {
      const list = childrenByParent.get(parent.id) ?? [];
      list.push(id);
      childrenByParent.set(parent.id, list);
    } else {
      rootIds.push(id);
    }
  });

  function buildSubtree(ids: string[], visited: Set<string>): SortableNodeEntry[] {
    const entries: SortableNodeEntry[] = [];

    for (const id of ids) {
      if (visited.has(id)) continue;
      const obj = doc.objects[id];
      if (!obj || !obj.visible) continue;
      visited.add(id);

      const orderIndex = orderIndexMap.get(id) ?? 0;

      if (obj.kind === 'group') {
        const childIds = childrenByParent.get(obj.id) ?? [];
        const childEntries = buildSubtree(childIds, visited);
        if (childEntries.length === 0) continue;

        let minDepth = Number.POSITIVE_INFINITY;
        for (const c of childEntries) {
          if (c.depth < minDepth) minDepth = c.depth;
        }

        entries.push({
          node: {
            kind: 'folder',
            id: `group:${obj.id}`,
            name: obj.name,
            children: childEntries.map((c) => c.node),
          },
          depth: minDepth,
          orderIndex,
        });
      } else {
        const depth = opts.objectDepths.get(obj.id) ?? Number.POSITIVE_INFINITY;
        const baseNode: ExportLayerNode = {
          kind: 'object',
          id: `object:${obj.id}`,
          objectId: obj.id,
          name: obj.name,
        };

        if (!hasObjectPasses) {
          entries.push({
            node: baseNode,
            depth,
            orderIndex,
          });
        } else {
          const children: ExportLayerNode[] = [];
          if (hasLineArt) {
            const meta = EXPORT_PASS_META['line-art'];
            children.push({
              kind: 'pass',
              id: `pass:${obj.id}:line-art`,
              passId: 'line-art',
              name: meta.label,
              blendMode: meta.psdBlendMode,
              hidden: meta.defaultHiddenInPsd,
              targetObjectId: obj.id,
              clipping: false,
            });
          }
          for (const passId of clippedObjectPasses) {
            const meta = EXPORT_PASS_META[passId];
            children.push({
              kind: 'pass',
              id: `pass:${obj.id}:${passId}`,
              passId,
              name: meta.label,
              blendMode: meta.psdBlendMode,
              hidden: meta.defaultHiddenInPsd,
              targetObjectId: obj.id,
              clipping: true,
            });
          }
          children.push(baseNode);

          entries.push({
            node: {
              kind: 'folder',
              id: `object-group:${obj.id}`,
              name: obj.name,
              children,
            },
            depth,
            orderIndex,
          });
        }
      }
    }

    entries.sort((a, b) => {
      if (a.depth !== b.depth) return a.depth - b.depth;
      return a.orderIndex - b.orderIndex;
    });

    return entries;
  }

  const visited = new Set<string>();
  const sceneEntries = buildSubtree(rootIds, visited);
  for (const entry of sceneEntries) {
    result.push(entry.node);
  }

  if (!opts.transparent) {
    const backdropPasses = clippedObjectPasses.filter((p) => BACKDROP_PASS_IDS.has(p));
    const backdropLeaf: ExportLayerNode = {
      kind: 'backdrop',
      id: 'backdrop',
      name: 'Backdrop',
    };

    if (backdropPasses.length === 0) {
      result.push(backdropLeaf);
    } else {
      result.push({
        kind: 'folder',
        id: 'backdrop-group',
        name: 'Backdrop',
        children: [
          ...backdropPasses.map((passId): ExportLayerNode => {
            const meta = EXPORT_PASS_META[passId];
            return {
              kind: 'pass',
              id: `pass:backdrop:${passId}`,
              passId,
              name: meta.label,
              blendMode: meta.psdBlendMode,
              hidden: meta.defaultHiddenInPsd,
              targetBackdrop: true,
              clipping: true,
            };
          }),
          backdropLeaf,
        ],
      });
    }
  }

  return result;
}

/**
 * Strips filesystem-unsafe characters and collapses whitespace for clean ZIP/file names.
 */
export function sanitizeFilenameSegment(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');

  return cleaned.length > 0 ? cleaned : 'layer';
}

/**
 * Flattens a visual top-to-bottom `ExportLayerNode[]` tree into numbered, collision-free
 * ZIP file paths (e.g. `01_Extra_Passes/01_Line_Art.png`, `02_Backdrop.png`).
 */
export function flattenLayerTreeForZip(
  nodes: ExportLayerNode[],
): Array<{ node: Exclude<ExportLayerNode, { kind: 'folder' }>; zipPath: string }> {
  const output: Array<{ node: Exclude<ExportLayerNode, { kind: 'folder' }>; zipPath: string }> = [];

  function walk(list: ExportLayerNode[], prefix: string): void {
    const padWidth = Math.max(2, String(list.length).length);
    list.forEach((node, idx) => {
      const num = String(idx + 1).padStart(padWidth, '0');
      const seg = `${num}_${sanitizeFilenameSegment(node.name)}`;
      if (node.kind === 'folder') {
        walk(node.children, prefix ? `${prefix}/${seg}` : seg);
      } else {
        const zipPath = prefix ? `${prefix}/${seg}.png` : `${seg}.png`;
        output.push({ node, zipPath });
      }
    });
  }

  walk(nodes, '');
  return output;
}
