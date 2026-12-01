import type { LightSpec } from '../doc/types';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Tanner Helland blackbody approximation, clamped to 1800–12000 K.
 * Returns sRGB components in [0, 1].
 */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  const k = Number.isFinite(kelvin) ? clamp(kelvin, 1800, 12000) : 5500;
  const temp = k / 100;

  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return [
    clamp(r, 0, 255) / 255,
    clamp(g, 0, 255) / 255,
    clamp(b, 0, 255) / 255,
  ];
}

function toHexByte(unit: number): string {
  return clamp(Math.round(unit * 255), 0, 255).toString(16).padStart(2, '0');
}

/** Converts a Kelvin color temperature (1800–12000 K) to lowercase `#rrggbb`. */
export function kelvinToHex(kelvin: number): string {
  const [r, g, b] = kelvinToRgb(kelvin);
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

/** Returns `light.color` if it is a valid `#rrggbb` hex override, else `kelvinToHex(light.kelvin)`. */
export function lightColorHex(light: Pick<LightSpec, 'kelvin' | 'color'>): string {
  if (typeof light.color === 'string' && HEX_COLOR_RE.test(light.color)) {
    return light.color.toLowerCase();
  }
  return kelvinToHex(light.kelvin);
}
