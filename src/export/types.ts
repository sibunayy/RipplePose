export type ExportMode = 'image' | 'psd' | 'zip';
export type ImageFormat = 'png' | 'jpg';
export type ExportScale = 1 | 2 | 4;
export type LayerIsolationMode = 'occluded' | 'full';
export type PsdBlendMode = 'pass through' | 'normal' | 'multiply';

export const EXPORT_PASS_IDS = [
  'line-art',
  'shadows',
  'ao',
  'lighting',
  'depth',
  'normals',
  'colour-id',
] as const;

export type ExportPassId = (typeof EXPORT_PASS_IDS)[number];

export interface ExportPassMeta {
  label: string;
  psdBlendMode: 'normal' | 'multiply';
  defaultHiddenInPsd: boolean;
  description: string;
}

export const EXPORT_PASS_META: Record<ExportPassId, ExportPassMeta> = {
  'line-art': {
    label: 'Line Art',
    psdBlendMode: 'multiply',
    defaultHiddenInPsd: false,
    description: 'Clean ink contour lines for multiply compositing.',
  },
  shadows: {
    label: 'Shadows',
    psdBlendMode: 'multiply',
    defaultHiddenInPsd: false,
    description: 'Shadow-only shading pass for multiply compositing.',
  },
  ao: {
    label: 'Ambient Occlusion',
    psdBlendMode: 'multiply',
    defaultHiddenInPsd: false,
    description: 'Soft contact and crevice darkening.',
  },
  lighting: {
    label: 'Lighting',
    psdBlendMode: 'normal',
    defaultHiddenInPsd: true,
    description: 'Direct lighting contribution isolated from surface colour.',
  },
  depth: {
    label: 'Depth',
    psdBlendMode: 'normal',
    defaultHiddenInPsd: true,
    description: 'Linearised camera depth map (near white, far black).',
  },
  normals: {
    label: 'Normals',
    psdBlendMode: 'normal',
    defaultHiddenInPsd: true,
    description: 'Surface normal vectors encoded in RGB.',
  },
  'colour-id': {
    label: 'Colour ID',
    psdBlendMode: 'normal',
    defaultHiddenInPsd: true,
    description: 'Flat per-object ID colours for quick selection.',
  },
};

export interface ExportOptions {
  mode: ExportMode;
  format: ImageFormat;
  jpgQuality: number;
  scale: ExportScale;
  transparent: boolean;
  isolation: LayerIsolationMode;
  passes: ExportPassId[];
  projectName?: string;
}

export function createDefaultExportOptions(): ExportOptions {
  return {
    mode: 'image',
    format: 'png',
    jpgQuality: 0.92,
    scale: 1,
    transparent: false,
    isolation: 'occluded',
    passes: [],
  };
}

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'encoding' | 'packaging' | 'done';
  current: number;
  total: number;
  label: string;
}

export interface ExportCallbacks {
  onProgress?: (progress: ExportProgress) => void;
  signal?: AbortSignal;
}

export interface ExportMemoryEstimate {
  width: number;
  height: number;
  layerRgbaMB: number;
  estimatedPeakMB: number;
  level: 'ok' | 'warn' | 'blocked';
  reason?: string;
  safeFit?: {
    scale: ExportScale;
    width: number;
    height: number;
  };
}

export type ExportLayerNode =
  | {
      kind: 'folder';
      id: string;
      name: string;
      children: ExportLayerNode[];
    }
  | {
      kind: 'backdrop';
      id: string;
      name: string;
    }
  | {
      kind: 'object';
      id: string;
      objectId: string;
      name: string;
    }
  | {
      kind: 'pass';
      id: string;
      passId: ExportPassId;
      name: string;
      blendMode: 'normal' | 'multiply';
      hidden: boolean;
      targetObjectId?: string;
      targetBackdrop?: boolean;
      clipping?: boolean;
    };

export interface ColourIdLegendEntry {
  objectId: string;
  name: string;
  kind: string;
  hex: string;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  layerCount: number;
  colourIdLegend?: ColourIdLegendEntry[];
}

export interface TileSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  padLeft: number;
  padTop: number;
  padRight: number;
  padBottom: number;
  paddedX: number;
  paddedY: number;
  paddedWidth: number;
  paddedHeight: number;
  fullUvOffset: [number, number];
  fullUvScale: [number, number];
}

export interface TrimmedRgbaLayer {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
