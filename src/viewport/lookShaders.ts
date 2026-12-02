import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { LookState, SsaoSettings } from '../doc/types';
import { type LookMaterialCache, withLookOverrides } from './lookMaterials';

export function pickRenderTargetType(gl: THREE.WebGLRenderer): THREE.TextureDataType {
  if (
    gl.extensions.has('EXT_color_buffer_float') ||
    gl.extensions.has('EXT_color_buffer_half_float')
  ) {
    return THREE.HalfFloatType;
  }
  return THREE.UnsignedByteType;
}

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export class NormalDepthPass {
  readonly renderTarget: THREE.WebGLRenderTarget;
  readonly depthTexture: THREE.DepthTexture;

  constructor(width = 1, height = 1) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedInt248Type);
    this.depthTexture.format = THREE.DepthStencilFormat;
    this.depthTexture.minFilter = THREE.NearestFilter;
    this.depthTexture.magFilter = THREE.NearestFilter;

    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      stencilBuffer: true,
      depthTexture: this.depthTexture,
    });
  }

  get normalTex(): THREE.Texture {
    return this.renderTarget.texture;
  }

  get depthTex(): THREE.DepthTexture {
    return this.depthTexture;
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (this.renderTarget.width !== w || this.renderTarget.height !== h) {
      this.renderTarget.setSize(w, h);
    }
  }

  render(
    gl: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    cache: LookMaterialCache,
    look: LookState,
    opts?: {
      hideBackdrops?: boolean;
      isolateObjectId?: string | null;
      isolation?: 'occluded' | 'full';
      holdoutSubjects?: boolean;
    },
  ): void {
    const prevTarget = gl.getRenderTarget();
    const prevClearColor = gl.getClearColor(new THREE.Color());
    const prevClearAlpha = gl.getClearAlpha();
    const prevAutoClear = gl.autoClear;

    try {
      gl.setRenderTarget(this.renderTarget);
      gl.autoClear = true;
      gl.setClearColor(new THREE.Color(0.5, 0.5, 1.0), 0.0);
      gl.clear(true, true, true);

      withLookOverrides(
        scene,
        look,
        cache,
        {
          hideHelpers: true,
          hideBackdrops: opts?.hideBackdrops,
          forceNormalPass: true,
          overrideBackground: null,
          isolateObjectId: opts?.isolateObjectId,
          isolation: opts?.isolation,
          holdoutSubjects: opts?.holdoutSubjects,
        },
        () => {
          gl.render(scene, camera);
        },
      );
    } finally {
      gl.setRenderTarget(prevTarget);
      gl.setClearColor(prevClearColor, prevClearAlpha);
      gl.autoClear = prevAutoClear;
    }
  }

  dispose(): void {
    this.depthTexture.dispose();
    this.renderTarget.dispose();
  }
}

const SSAO_FRAG = /* glsl */ `
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uIsOrtho;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uOrthoHeight;
uniform float uRadius;
uniform float uIntensity;
uniform vec2 uFullUvOffset;
uniform vec2 uFullUvScale;
uniform vec2 uTilePixelOrigin;
varying vec2 vUv;

float linearizeDepth(float d, float nearClip, float farClip, float isOrtho) {
  if (isOrtho > 0.5) {
    return mix(nearClip, farClip, d);
  }
  return (nearClip * farClip) / max(0.0001, farClip - d * (farClip - nearClip));
}

float ign(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy)));
}

vec3 reconstructViewPos(vec2 uv, float viewZ) {
  vec2 fullUv = uFullUvOffset + uv * uFullUvScale;
  vec2 ndc = fullUv * 2.0 - 1.0;
  if (uIsOrtho > 0.5) {
    float halfH = uOrthoHeight * 0.5;
    float halfW = halfH * uAspect;
    return vec3(ndc.x * halfW, ndc.y * halfH, -viewZ);
  }
  return vec3(ndc.x * uTanHalfFov * uAspect * viewZ, ndc.y * uTanHalfFov * viewZ, -viewZ);
}

vec2 projectToUv(vec3 viewPos) {
  vec2 fullUv;
  if (uIsOrtho > 0.5) {
    float halfH = max(0.0001, uOrthoHeight * 0.5);
    float halfW = max(0.0001, halfH * uAspect);
    fullUv = vec2(viewPos.x / halfW, viewPos.y / halfH) * 0.5 + 0.5;
  } else {
    float z = max(0.001, -viewPos.z);
    vec2 ndc = vec2(
      viewPos.x / (z * uTanHalfFov * uAspect),
      viewPos.y / (z * uTanHalfFov)
    );
    fullUv = ndc * 0.5 + 0.5;
  }
  return (fullUv - uFullUvOffset) / max(uFullUvScale, vec2(0.00001));
}

void main() {
  vec4 normSample = texture2D(tNormal, vUv);
  if (normSample.a < 0.05) {
    gl_FragColor = vec4(1.0);
    return;
  }

  float rawDepth = texture2D(tDepth, vUv).r;
  float viewZ = linearizeDepth(rawDepth, uCameraNear, uCameraFar, uIsOrtho);
  vec3 viewPos = reconstructViewPos(vUv, viewZ);
  vec3 normal = normalize(normSample.xyz * 2.0 - 1.0);

  vec3 upVec = abs(normal.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 tangent = normalize(cross(upVec, normal));
  vec3 bitangent = cross(normal, tangent);

  float randAngle = ign(gl_FragCoord.xy + uTilePixelOrigin) * 6.2831853;
  float bias = max(0.008, viewZ * 0.005);
  float occlusion = 0.0;

  for (int i = 0; i < 10; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / 10.0);
    float theta = fi * 2.3999632 + randAngle;
    float scale = mix(0.15, 1.0, (fi / 10.0) * (fi / 10.0));
    vec3 localDir = vec3(cos(theta) * r, sin(theta) * r, sqrt(max(0.05, 1.0 - r * r * 0.85)));
    vec3 worldOffset = (tangent * localDir.x + bitangent * localDir.y + normal * localDir.z) * (uRadius * scale);
    vec3 samplePos = viewPos + worldOffset;
    vec2 sampleUv = clamp(projectToUv(samplePos), 0.001, 0.999);

    float sampleRawD = texture2D(tDepth, sampleUv).r;
    float sampleDepth = linearizeDepth(sampleRawD, uCameraNear, uCameraFar, uIsOrtho);
    float sampleZ = -samplePos.z;
    float rangeCheck = smoothstep(0.0, 1.0, uRadius / max(0.0001, abs(viewZ - sampleDepth)));
    occlusion += (sampleDepth <= sampleZ - bias ? 1.0 : 0.0) * rangeCheck;
  }

  float ao = 1.0 - clamp((occlusion / 10.0) * uIntensity, 0.0, 1.0);
  gl_FragColor = vec4(vec3(ao), 1.0);
}
`;

const SSAO_BLUR_FRAG = /* glsl */ `
uniform sampler2D tAo;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uIsOrtho;
varying vec2 vUv;

float linearizeDepth(float d, float nearClip, float farClip, float isOrtho) {
  if (isOrtho > 0.5) {
    return mix(nearClip, farClip, d);
  }
  return (nearClip * farClip) / max(0.0001, farClip - d * (farClip - nearClip));
}

void main() {
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  float centerD = linearizeDepth(texture2D(tDepth, vUv).r, uCameraNear, uCameraFar, uIsOrtho);
  float centerAo = texture2D(tAo, vUv).r;

  float totalWeight = 1.0;
  float totalAo = centerAo;
  float depthScale = 8.0 / max(centerD, 0.1);

  vec2 o0 = vec2(-1.5, 0.0) * texel;
  vec2 o1 = vec2(1.5, 0.0) * texel;
  vec2 o2 = vec2(0.0, -1.5) * texel;
  vec2 o3 = vec2(0.0, 1.5) * texel;

  float d0 = linearizeDepth(texture2D(tDepth, vUv + o0).r, uCameraNear, uCameraFar, uIsOrtho);
  float w0 = exp(-abs(d0 - centerD) * depthScale);
  totalAo += texture2D(tAo, vUv + o0).r * w0;
  totalWeight += w0;

  float d1 = linearizeDepth(texture2D(tDepth, vUv + o1).r, uCameraNear, uCameraFar, uIsOrtho);
  float w1 = exp(-abs(d1 - centerD) * depthScale);
  totalAo += texture2D(tAo, vUv + o1).r * w1;
  totalWeight += w1;

  float d2 = linearizeDepth(texture2D(tDepth, vUv + o2).r, uCameraNear, uCameraFar, uIsOrtho);
  float w2 = exp(-abs(d2 - centerD) * depthScale);
  totalAo += texture2D(tAo, vUv + o2).r * w2;
  totalWeight += w2;

  float d3 = linearizeDepth(texture2D(tDepth, vUv + o3).r, uCameraNear, uCameraFar, uIsOrtho);
  float w3 = exp(-abs(d3 - centerD) * depthScale);
  totalAo += texture2D(tAo, vUv + o3).r * w3;
  totalWeight += w3;

  float ao = totalAo / max(0.0001, totalWeight);
  gl_FragColor = vec4(vec3(ao), 1.0);
}
`;

export interface SsaoTileInfo {
  fullUvOffset: [number, number];
  fullUvScale: [number, number];
  tilePixelOrigin: [number, number];
}

export class SsaoPass {
  private readonly aoRT: THREE.WebGLRenderTarget;
  private readonly blurRT: THREE.WebGLRenderTarget;
  private readonly aoMaterial: THREE.ShaderMaterial;
  private readonly blurMaterial: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private fullRes: boolean;

  constructor(width = 1, height = 1, fullRes = false) {
    this.fullRes = fullRes;
    const scale = fullRes ? 1 : 0.5;
    const hw = Math.max(1, Math.floor(width * scale));
    const hh = Math.max(1, Math.floor(height * scale));

    const rtOpts: THREE.RenderTargetOptions = {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.aoRT = new THREE.WebGLRenderTarget(hw, hh, rtOpts);
    this.blurRT = new THREE.WebGLRenderTarget(hw, hh, rtOpts);

    this.aoMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tNormal: { value: null },
        tDepth: { value: null },
        uResolution: { value: new THREE.Vector2(hw, hh) },
        uCameraNear: { value: 0.1 },
        uCameraFar: { value: 100.0 },
        uIsOrtho: { value: 0.0 },
        uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(50) * 0.5) },
        uAspect: { value: 1.0 },
        uOrthoHeight: { value: 4.0 },
        uRadius: { value: 0.3 },
        uIntensity: { value: 0.5 },
        uFullUvOffset: { value: new THREE.Vector2(0, 0) },
        uFullUvScale: { value: new THREE.Vector2(1, 1) },
        uTilePixelOrigin: { value: new THREE.Vector2(0, 0) },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SSAO_FRAG,
      depthWrite: false,
      depthTest: false,
    });

    this.blurMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tAo: { value: null },
        tDepth: { value: null },
        uResolution: { value: new THREE.Vector2(hw, hh) },
        uCameraNear: { value: 0.1 },
        uCameraFar: { value: 100.0 },
        uIsOrtho: { value: 0.0 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SSAO_BLUR_FRAG,
      depthWrite: false,
      depthTest: false,
    });

    this.quad = new FullScreenQuad(this.aoMaterial);
  }

  get texture(): THREE.Texture {
    return this.blurRT.texture;
  }

  setSize(width: number, height: number, fullRes?: boolean): void {
    if (fullRes !== undefined) {
      this.fullRes = fullRes;
    }
    const scale = this.fullRes ? 1 : 0.5;
    const hw = Math.max(1, Math.floor(width * scale));
    const hh = Math.max(1, Math.floor(height * scale));
    if (this.aoRT.width !== hw || this.aoRT.height !== hh) {
      this.aoRT.setSize(hw, hh);
      this.blurRT.setSize(hw, hh);
      (this.aoMaterial.uniforms.uResolution!.value as THREE.Vector2).set(hw, hh);
      (this.blurMaterial.uniforms.uResolution!.value as THREE.Vector2).set(hw, hh);
    }
  }

  render(
    gl: THREE.WebGLRenderer,
    normalDepth: NormalDepthPass,
    camera: THREE.Camera,
    ssaoSettings: SsaoSettings,
    tileInfo?: SsaoTileInfo,
  ): THREE.Texture {
    const isOrtho = (camera as THREE.OrthographicCamera).isOrthographicCamera ? 1.0 : 0.0;
    const near = (camera as THREE.PerspectiveCamera).near ?? 0.1;
    const far = (camera as THREE.PerspectiveCamera).far ?? 100.0;

    const aoU = this.aoMaterial.uniforms;
    aoU.tNormal!.value = normalDepth.normalTex;
    aoU.tDepth!.value = normalDepth.depthTex;
    aoU.uCameraNear!.value = near;
    aoU.uCameraFar!.value = far;
    aoU.uIsOrtho!.value = isOrtho;
    aoU.uRadius!.value = ssaoSettings.radius;
    aoU.uIntensity!.value = ssaoSettings.intensity;

    if (tileInfo) {
      (aoU.uFullUvOffset!.value as THREE.Vector2).set(tileInfo.fullUvOffset[0], tileInfo.fullUvOffset[1]);
      (aoU.uFullUvScale!.value as THREE.Vector2).set(tileInfo.fullUvScale[0], tileInfo.fullUvScale[1]);
      (aoU.uTilePixelOrigin!.value as THREE.Vector2).set(tileInfo.tilePixelOrigin[0], tileInfo.tilePixelOrigin[1]);
    } else {
      (aoU.uFullUvOffset!.value as THREE.Vector2).set(0, 0);
      (aoU.uFullUvScale!.value as THREE.Vector2).set(1, 1);
      (aoU.uTilePixelOrigin!.value as THREE.Vector2).set(0, 0);
    }

    if (isOrtho > 0.5) {
      const ortho = camera as THREE.OrthographicCamera;
      const orthoH = Math.abs(ortho.top - ortho.bottom) / Math.max(0.0001, ortho.zoom);
      const orthoW = Math.abs(ortho.right - ortho.left) / Math.max(0.0001, ortho.zoom);
      aoU.uOrthoHeight!.value = orthoH;
      aoU.uAspect!.value = orthoW / Math.max(0.0001, orthoH);
    } else {
      const persp = camera as THREE.PerspectiveCamera;
      const effectiveFov = THREE.MathUtils.degToRad(persp.fov) / Math.max(0.0001, persp.zoom);
      aoU.uTanHalfFov!.value = Math.tan(effectiveFov * 0.5);
      aoU.uAspect!.value = persp.aspect || 1.0;
    }

    const blurU = this.blurMaterial.uniforms;
    blurU.tAo!.value = this.aoRT.texture;
    blurU.tDepth!.value = normalDepth.depthTex;
    blurU.uCameraNear!.value = near;
    blurU.uCameraFar!.value = far;
    blurU.uIsOrtho!.value = isOrtho;

    const prevTarget = gl.getRenderTarget();
    const prevAutoClear = gl.autoClear;
    try {
      gl.autoClear = true;
      gl.setRenderTarget(this.aoRT);
      this.quad.material = this.aoMaterial;
      this.quad.render(gl);

      gl.setRenderTarget(this.blurRT);
      this.quad.material = this.blurMaterial;
      this.quad.render(gl);
    } finally {
      gl.setRenderTarget(prevTarget);
      gl.autoClear = prevAutoClear;
    }

    return this.blurRT.texture;
  }

  dispose(): void {
    this.quad.dispose();
    this.aoMaterial.dispose();
    this.blurMaterial.dispose();
    this.aoRT.dispose();
    this.blurRT.dispose();
  }
}

export const StyleEdgeShader = {
  name: 'StyleEdgeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tAo: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 100.0 },
    uIsOrtho: { value: 0.0 },
    uMode: { value: 0 },
    uThickness: { value: 1.2 },
    uSensitivity: { value: 0.55 },
    uInkColor: { value: new THREE.Color('#111216') },
    uPaperColor: { value: new THREE.Color('#f7f4ec') },
    uEdgeStrength: { value: 0.7 },
    uAoIntensity: { value: 0.0 },
    uDepthNear: { value: 0.5 },
    uDepthFar: { value: 12.0 },
    uTransparent: { value: 0.0 },
  },
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tAo;
uniform vec2 uResolution;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uIsOrtho;
uniform int uMode;
uniform float uThickness;
uniform float uSensitivity;
uniform vec3 uInkColor;
uniform vec3 uPaperColor;
uniform float uEdgeStrength;
uniform float uAoIntensity;
uniform float uDepthNear;
uniform float uDepthFar;
uniform float uTransparent;
varying vec2 vUv;

float linearizeDepth(float d, float nearClip, float farClip, float isOrtho) {
  if (isOrtho > 0.5) {
    return mix(nearClip, farClip, d);
  }
  return (nearClip * farClip) / max(0.0001, farClip - d * (farClip - nearClip));
}

float computeEdge(vec2 uv, out float centerDepth, out float centerAlpha) {
  vec2 stepUv = uThickness / max(uResolution, vec2(1.0));

  vec4 cNorm = texture2D(tNormal, uv);
  centerAlpha = cNorm.a;
  centerDepth = linearizeDepth(texture2D(tDepth, uv).r, uCameraNear, uCameraFar, uIsOrtho);

  vec4 sTL = texture2D(tNormal, uv + vec2(-stepUv.x,  stepUv.y));
  vec4 sT  = texture2D(tNormal, uv + vec2(      0.0,  stepUv.y));
  vec4 sTR = texture2D(tNormal, uv + vec2( stepUv.x,  stepUv.y));
  vec4 sL  = texture2D(tNormal, uv + vec2(-stepUv.x,       0.0));
  vec4 sR  = texture2D(tNormal, uv + vec2( stepUv.x,       0.0));
  vec4 sBL = texture2D(tNormal, uv + vec2(-stepUv.x, -stepUv.y));
  vec4 sB  = texture2D(tNormal, uv + vec2(      0.0, -stepUv.y));
  vec4 sBR = texture2D(tNormal, uv + vec2( stepUv.x, -stepUv.y));

  float dTL = linearizeDepth(texture2D(tDepth, uv + vec2(-stepUv.x,  stepUv.y)).r, uCameraNear, uCameraFar, uIsOrtho);
  float dT  = linearizeDepth(texture2D(tDepth, uv + vec2(      0.0,  stepUv.y)).r, uCameraNear, uCameraFar, uIsOrtho);
  float dTR = linearizeDepth(texture2D(tDepth, uv + vec2( stepUv.x,  stepUv.y)).r, uCameraNear, uCameraFar, uIsOrtho);
  float dL  = linearizeDepth(texture2D(tDepth, uv + vec2(-stepUv.x,       0.0)).r, uCameraNear, uCameraFar, uIsOrtho);
  float dR  = linearizeDepth(texture2D(tDepth, uv + vec2( stepUv.x,       0.0)).r, uCameraNear, uCameraFar, uIsOrtho);
  float dBL = linearizeDepth(texture2D(tDepth, uv + vec2(-stepUv.x, -stepUv.y)).r, uCameraNear, uCameraFar, uIsOrtho);
  float dB  = linearizeDepth(texture2D(tDepth, uv + vec2(      0.0, -stepUv.y)).r, uCameraNear, uCameraFar, uIsOrtho);
  float dBR = linearizeDepth(texture2D(tDepth, uv + vec2( stepUv.x, -stepUv.y)).r, uCameraNear, uCameraFar, uIsOrtho);

  float gxD = -dTL - 2.0 * dL - dBL + dTR + 2.0 * dR + dBR;
  float gyD = -dTL - 2.0 * dT - dTR + dBL + 2.0 * dB + dBR;
  float gradD = length(vec2(gxD, gyD));

  vec3 nC  = normalize(cNorm.xyz * 2.0 - 1.0);
  float grazing = 1.0 + (1.0 - abs(nC.z)) * 6.0;
  float normGradD = gradD / (max(centerDepth, 0.1) * grazing);

  vec3 nTL = sTL.xyz * 2.0 - 1.0;
  vec3 nT  = sT.xyz  * 2.0 - 1.0;
  vec3 nTR = sTR.xyz * 2.0 - 1.0;
  vec3 nL  = sL.xyz  * 2.0 - 1.0;
  vec3 nR  = sR.xyz  * 2.0 - 1.0;
  vec3 nBL = sBL.xyz * 2.0 - 1.0;
  vec3 nB  = sB.xyz  * 2.0 - 1.0;
  vec3 nBR = sBR.xyz * 2.0 - 1.0;

  vec3 gxN = -nTL - 2.0 * nL - nBL + nTR + 2.0 * nR + nBR;
  vec3 gyN = -nTL - 2.0 * nT - nTR + nBL + 2.0 * nB + nBR;
  float gradN = length(gxN) + length(gyN);

  float gxA = -sTL.a - 2.0 * sL.a - sBL.a + sTR.a + 2.0 * sR.a + sBR.a;
  float gyA = -sTL.a - 2.0 * sT.a - sTR.a + sBL.a + 2.0 * sB.a + sBR.a;
  float gradA = length(vec2(gxA, gyA));

  float sens = clamp(uSensitivity, 0.05, 1.0);
  float depthThresh = mix(0.28, 0.035, sens);
  float normThresh = mix(1.4, 0.35, sens);

  float edgeD = smoothstep(depthThresh * 0.5, depthThresh * 1.5, normGradD);
  float edgeN = smoothstep(normThresh * 0.5, normThresh * 1.5, gradN);
  float edgeA = smoothstep(0.25, 0.9, gradA);

  float fgAny = clamp(centerAlpha + edgeA, 0.0, 1.0);
  return clamp(max(max(edgeD, edgeN), edgeA) * fgAny, 0.0, 1.0);
}

void main() {
  if (uMode == 0) {
    vec4 base = texture2D(tDiffuse, vUv);
    float fg = texture2D(tNormal, vUv).a;
    if (uAoIntensity > 0.001) {
      float ao = texture2D(tAo, vUv).r;
      base.rgb *= mix(1.0, ao, clamp(uAoIntensity, 0.0, 1.5) * fg);
    }
    float outA = uTransparent > 0.5 ? fg : base.a;
    gl_FragColor = vec4(base.rgb, outA);
    return;
  }

  float centerDepth = 0.0;
  float centerAlpha = 0.0;

  if (uMode == 3) {
    centerAlpha = texture2D(tNormal, vUv).a;
    centerDepth = linearizeDepth(texture2D(tDepth, vUv).r, uCameraNear, uCameraFar, uIsOrtho);
    float normD = clamp((centerDepth - uDepthNear) / max(0.001, uDepthFar - uDepthNear), 0.0, 1.0);
    float val = (1.0 - normD) * centerAlpha;
    float outA = uTransparent > 0.5 ? centerAlpha : 1.0;
    gl_FragColor = vec4(vec3(val), outA);
    return;
  }

  float edge = computeEdge(vUv, centerDepth, centerAlpha);

  if (uMode == 1) {
    if (uTransparent > 0.5) {
      gl_FragColor = vec4(uInkColor, edge);
    } else {
      gl_FragColor = vec4(mix(uPaperColor, uInkColor, edge), 1.0);
    }
    return;
  }

  // uMode == 2 (toon-edges)
  vec4 base = texture2D(tDiffuse, vUv);
  if (uAoIntensity > 0.001) {
    float ao = texture2D(tAo, vUv).r;
    base.rgb *= mix(1.0, ao, clamp(uAoIntensity, 0.0, 1.5) * centerAlpha);
  }
  gl_FragColor = vec4(mix(base.rgb, uInkColor, edge * uEdgeStrength), base.a);
}
`,
};

export const FinishShader = {
  name: 'FinishShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tMask: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uSharpen: { value: 0.0 },
    uChromaticAberration: { value: 0.0 },
    uTemperature: { value: 0.0 },
    uTint: { value: 0.0 },
    uSaturation: { value: 1.0 },
    uContrast: { value: 1.0 },
    uLift: { value: 0.0 },
    uGain: { value: 1.0 },
    uVignette: { value: 0.0 },
    uGrain: { value: 0.0 },
    uTime: { value: 0.0 },
    uUseAlphaMask: { value: 0.0 },
    uFullUvOffset: { value: new THREE.Vector2(0, 0) },
    uFullUvScale: { value: new THREE.Vector2(1, 1) },
    uTilePixelOrigin: { value: new THREE.Vector2(0, 0) },
  },
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tMask;
uniform vec2 uResolution;
uniform float uSharpen;
uniform float uChromaticAberration;
uniform float uTemperature;
uniform float uTint;
uniform float uSaturation;
uniform float uContrast;
uniform float uLift;
uniform float uGain;
uniform float uVignette;
uniform float uGrain;
uniform float uTime;
uniform float uUseAlphaMask;
uniform vec2 uFullUvOffset;
uniform vec2 uFullUvScale;
uniform vec2 uTilePixelOrigin;
varying vec2 vUv;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  vec2 fullUv = uFullUvOffset + vUv * uFullUvScale;
  vec4 center = texture2D(tDiffuse, vUv);
  vec3 col = center.rgb;

  // 1. Clamped 3x3 CAS-lite sharpen
  if (uSharpen > 0.001) {
    vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
    vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
    vec3 e = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
    vec3 w = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
    vec3 minC = min(col, min(min(n, s), min(e, w)));
    vec3 maxC = max(col, max(max(n, s), max(e, w)));
    vec3 avg = (n + s + e + w) * 0.25;
    vec3 sharp = col + (col - avg) * (uSharpen * 1.4);
    col = clamp(sharp, minC, maxC);
  }

  // 2. Radial chromatic aberration
  if (uChromaticAberration > 0.001) {
    vec2 fromCenter = fullUv - 0.5;
    float dist = length(fromCenter);
    vec2 dir = dist > 0.0001 ? fromCenter / dist : vec2(0.0);
    vec2 offset = (dir * dist * uChromaticAberration * 0.012) / max(uFullUvScale, vec2(0.00001));
    float r = texture2D(tDiffuse, clamp(vUv + offset, 0.0, 1.0)).r;
    float b = texture2D(tDiffuse, clamp(vUv - offset, 0.0, 1.0)).b;
    col = vec3(r, col.g, b);
  }

  // 3. White balance + lift/gain/contrast/saturation grading
  col.r += uTemperature * 0.08;
  col.b -= uTemperature * 0.08;
  col.g += uTint * 0.06;

  col = col * uGain + vec3(uLift);
  col = (col - 0.5) * uContrast + 0.5;
  float y = luma(col);
  col = mix(vec3(y), col, uSaturation);
  col = max(col, vec3(0.0));

  // 4. Radial vignette
  if (uVignette > 0.001) {
    vec2 d = (fullUv - 0.5) * 1.41421356;
    float vig = 1.0 - smoothstep(0.35, 1.25, length(d)) * clamp(uVignette, 0.0, 1.0) * 0.85;
    col *= vig;
  }

  // 5. Luma-weighted monochrome film grain
  if (uGrain > 0.001) {
    float noise = hash12(gl_FragCoord.xy + uTilePixelOrigin + vec2(uTime * 13.7, uTime * 7.3)) - 0.5;
    float midWeight = 1.0 - abs(clamp(luma(col), 0.0, 1.0) * 2.0 - 1.0) * 0.4;
    col += vec3(noise * uGrain * 0.14 * midWeight);
  }

  // 6. Alpha preservation / masking
  float outAlpha = uUseAlphaMask > 0.5 ? texture2D(tMask, vUv).a : center.a;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(outAlpha, 0.0, 1.0));
}
`,
};

export const DofShader = {
  name: 'DofShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 100.0 },
    uIsOrtho: { value: 0.0 },
    uFocusDistance: { value: 3.0 },
    uAperture: { value: 0.016 },
    uRolloff: { value: 0.5 },
    uMaxBlur: { value: 12.0 },
  },
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uIsOrtho;
uniform float uFocusDistance;
uniform float uAperture;
uniform float uRolloff;
uniform float uMaxBlur;
varying vec2 vUv;

float linearizeDepth(float d, float nearClip, float farClip, float isOrtho) {
  if (isOrtho > 0.5) {
    return mix(nearClip, farClip, d);
  }
  return (nearClip * farClip) / max(0.0001, farClip - d * (farClip - nearClip));
}

float computeCoc(float z) {
  float r = clamp(uRolloff, 0.0, 1.0);
  float plateau = mix(0.03, 0.35, r) * max(0.5, uFocusDistance * 0.25);
  float distFromFocus = max(0.0, abs(z - uFocusDistance) - plateau);
  float transitionRange = mix(0.25, 2.2, r) * max(0.6, uFocusDistance * 0.35);
  return clamp(distFromFocus / max(0.05, transitionRange), 0.0, 1.0) * clamp(uAperture * 30.0, 0.0, 1.0);
}

void main() {
  vec4 centerColor = texture2D(tDiffuse, vUv);
  if (uAperture <= 0.0001 || uMaxBlur <= 0.001) {
    gl_FragColor = centerColor;
    return;
  }

  float centerZ = linearizeDepth(texture2D(tDepth, vUv).r, uCameraNear, uCameraFar, uIsOrtho);
  float centerCoc = computeCoc(centerZ);

  vec3 acc = centerColor.rgb;
  float wSum = 1.0;

  if (centerCoc > 0.001) {
    vec2 texel = 1.0 / max(uResolution, vec2(1.0));
    float diskRadius = centerCoc * uMaxBlur;

    for (int i = 0; i < 16; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / 16.0);
      float theta = fi * 2.39996323;
      vec2 offset = vec2(cos(theta), sin(theta)) * (r * diskRadius) * texel;
      vec2 tapUv = clamp(vUv + offset, vec2(0.001), vec2(0.999));

      float tapZ = linearizeDepth(texture2D(tDepth, tapUv).r, uCameraNear, uCameraFar, uIsOrtho);
      float tapCoc = computeCoc(tapZ);

      float w = 1.0;
      if (tapZ > centerZ + 0.02) {
        float bgReject = 1.0 - smoothstep(0.01, 0.08, tapZ - centerZ);
        w *= mix(bgReject, 1.0, smoothstep(0.05, 0.25, centerCoc));
      } else if (tapZ < centerZ - 0.02) {
        w *= tapCoc;
      }

      if (w > 0.0001) {
        acc += texture2D(tDiffuse, tapUv).rgb * w;
        wSum += w;
      }
    }
  }

  gl_FragColor = vec4(acc / max(wSum, 1e-4), centerColor.a);
}
`,
};
