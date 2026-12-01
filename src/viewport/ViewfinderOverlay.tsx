import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { FrameSpec } from '../doc/types';
import { useScene } from '../store/sceneStore';
import {
  FRAME_PRESET_SIZES,
  computeHorizonLine,
  computeViewfinderRect,
} from './cameraMath';
import { getViewportBridge, onViewportFrame } from './viewportBridge';

/* -------------------------------------------------------------------------- */
/* Focus reticle pub/sub                                                       */
/* -------------------------------------------------------------------------- */

type FocusReticleListener = (x: number, y: number) => void;

const focusReticleListeners = new Set<FocusReticleListener>();

/**
 * Pulses an animated circular focus reticle at canvas CSS coordinates `(x, y)` for ~700ms.
 * Called by the viewport when Tap-to-Focus fires; decoupled so the gesture code never has to
 * know about React.
 */
export function pulseFocusReticle(x: number, y: number): void {
  for (const fn of focusReticleListeners) fn(x, y);
}

function subscribeFocusReticle(fn: FocusReticleListener): () => void {
  focusReticleListeners.add(fn);
  return () => {
    focusReticleListeners.delete(fn);
  };
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

const RETICLE_MS = 700;

const LINE_STROKE = 'rgba(255, 255, 255, 0.55)';
const LINE_STROKE_STRONG = 'rgba(255, 255, 255, 0.8)';
const LINE_STROKE_SAFE = 'rgba(255, 255, 255, 0.5)';

/** A readable label pill for the active framing preset, or null when there is nothing to show. */
function frameLabel(frame: FrameSpec): string | null {
  if (frame.preset === 'free') return null;
  if (frame.preset === 'custom') {
    return `${Math.round(frame.widthPx)}×${Math.round(frame.heightPx)}`;
  }
  const preset = FRAME_PRESET_SIZES[frame.preset];
  if (frame.preset === '16:9' || frame.preset === '1:1') {
    return `${preset.label} · ${preset.widthPx}×${preset.heightPx}`;
  }
  return preset.label;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* -------------------------------------------------------------------------- */
/* Component                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Viewfinder matte, frame border, composition overlays and live focus reticle drawn over the
 * canvas. Purely presentational and transparent to pointer events; the live horizon line is
 * updated by mutating SVG attributes from `onViewportFrame` (no React state per frame).
 */
export function ViewfinderOverlay() {
  const frame = useScene((s) => s.doc.camera.frame);
  const overlays = useScene((s) => s.doc.camera.overlays);

  const [size, setSize] = useState<{ width: number; height: number }>(
    () => getViewportBridge()?.getSize() ?? { width: 0, height: 0 },
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const horizonLineRef = useRef<SVGLineElement>(null);
  const horizonGroupRef = useRef<SVGGElement>(null);
  const vpRefs = useRef<Array<SVGGElement | null>>([]);
  const reticleRef = useRef<SVGGElement>(null);
  const reticleInnerRef = useRef<SVGGElement>(null);
  const reticleAnimRef = useRef<Animation | null>(null);

  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const clipId = `vf-clip-${uid}`;
  const shadowId = `vf-shadow-${uid}`;

  /* Canvas size: follow the frame bridge and the element's own box, without per-frame state. */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const apply = (w: number, h: number) => {
      if (w < 1 || h < 1) return;
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    const bridge = getViewportBridge();
    if (bridge) apply(bridge.getSize().width, bridge.getSize().height);
    apply(el.clientWidth, el.clientHeight);

    const ro = new ResizeObserver(() => apply(el.clientWidth, el.clientHeight));
    ro.observe(el);

    const off = onViewportFrame((_camera, frameSize) => apply(frameSize.width, frameSize.height));

    return () => {
      ro.disconnect();
      off();
    };
  }, []);

  /* Live horizon line + cardinal vanishing points, mutated directly for 60fps. */
  useEffect(
    () =>
      onViewportFrame((camera, frameSize) => {
        const group = horizonGroupRef.current;
        const line = horizonLineRef.current;
        if (!group || !line) return;
        if (!useScene.getState().doc.camera.overlays.horizon) return;
        if (frameSize.width < 1 || frameSize.height < 1) return;

        const result = computeHorizonLine(camera, frameSize);
        line.setAttribute('x1', String(result.x1));
        line.setAttribute('y1', String(result.y1));
        line.setAttribute('x2', String(result.x2));
        line.setAttribute('y2', String(result.y2));
        line.style.opacity = result.visible ? '0.9' : '0';

        for (let i = 0; i < 4; i++) {
          const g = vpRefs.current[i];
          if (!g) continue;
          const vp = result.visible ? result.vanishingPoints[i] : undefined;
          if (!vp) {
            g.style.opacity = '0';
            continue;
          }
          g.style.opacity = '1';
          g.setAttribute('transform', `translate(${vp.x} ${vp.y})`);
          const label = g.querySelector('text');
          if (label) label.textContent = vp.label;
        }
      }),
    [],
  );

  /* Focus reticle pulse. */
  useEffect(() => {
    const outer = reticleRef.current;
    const inner = reticleInnerRef.current;
    if (!outer || !inner) return () => {};

    return subscribeFocusReticle((x, y) => {
      outer.setAttribute('transform', `translate(${x} ${y})`);
      reticleAnimRef.current?.cancel();

      const frames: Keyframe[] = prefersReducedMotion()
        ? [
            { opacity: 1, transform: 'scale(1)' },
            { opacity: 1, transform: 'scale(1)', offset: 0.6 },
            { opacity: 0, transform: 'scale(1)' },
          ]
        : [
            { opacity: 1, transform: 'scale(0.55)' },
            { opacity: 1, transform: 'scale(1)', offset: 0.35 },
            { opacity: 0, transform: 'scale(1.2)' },
          ];

      reticleAnimRef.current = inner.animate(frames, {
        duration: RETICLE_MS,
        easing: 'ease-out',
        fill: 'forwards',
      });
    });
  }, []);

  const rect = useMemo(() => computeViewfinderRect(size, frame), [size, frame]);
  const label = frameLabel(frame);

  if (size.width < 1 || size.height < 1) {
    return <div ref={containerRef} data-testid="viewfinder-overlay" style={containerStyle} />;
  }

  const { x, y, width, height, letterboxed } = rect;
  const cx = x + width / 2;
  const cy = y + height / 2;

  const thirdsX = [x + width / 3, x + (width * 2) / 3];
  const thirdsY = [y + height / 3, y + (height * 2) / 3];
  const goldenX = [x + width * 0.381966, x + width * 0.618034];
  const goldenY = [y + height * 0.381966, y + height * 0.618034];

  const safe90 = { x: x + width * 0.05, y: y + height * 0.05, w: width * 0.9, h: height * 0.9 };
  const safe80 = { x: x + width * 0.1, y: y + height * 0.1, w: width * 0.8, h: height * 0.8 };

  const labelText = label ? label : '';
  const labelWidth = Math.max(48, labelText.length * 6.4 + 18);
  const labelHeight = 20;

  return (
    <div ref={containerRef} data-testid="viewfinder-overlay" style={containerStyle} aria-hidden="true">
      <svg
        width={size.width}
        height={size.height}
        viewBox={`0 0 ${size.width} ${size.height}`}
        preserveAspectRatio="none"
        style={svgStyle}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={x} y={y} width={width} height={height} />
          </clipPath>
          <filter id={shadowId} x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="0" stdDeviation="1.1" floodColor="#000000" floodOpacity="0.8" />
          </filter>
        </defs>

        {letterboxed && (
          <>
            <path
              d={`M0 0 H${size.width} V${size.height} H0 Z M${x} ${y} H${x + width} V${y + height} H${x} Z`}
              fillRule="evenodd"
              fill="rgba(0, 0, 0, 0.56)"
            />
            <rect
              data-testid="viewfinder-frame"
              data-rect={`${Math.round(x)},${Math.round(y)},${Math.round(width)},${Math.round(height)}`}
              x={x}
              y={y}
              width={width}
              height={height}
              fill="none"
              stroke="rgba(0, 0, 0, 0.55)"
              strokeWidth={3}
            />
            <rect
              x={x}
              y={y}
              width={width}
              height={height}
              fill="none"
              stroke="rgba(255, 255, 255, 0.9)"
              strokeWidth={1}
            />
            {label && (
              <g data-testid="viewfinder-label">
                <rect
                  x={x + 10}
                  y={y + 10}
                  width={labelWidth}
                  height={labelHeight}
                  rx={6}
                  fill="rgba(0, 0, 0, 0.55)"
                  stroke="rgba(255, 255, 255, 0.25)"
                  strokeWidth={1}
                />
                <text
                  x={x + 18}
                  y={y + 10 + labelHeight / 2}
                  dominantBaseline="central"
                  fill="rgba(255, 255, 255, 0.9)"
                  fontSize={11}
                  fontFamily="system-ui, -apple-system, sans-serif"
                  letterSpacing="0.02em"
                >
                  {labelText}
                </text>
              </g>
            )}
          </>
        )}

        <g clipPath={`url(#${clipId})`}>
          {overlays.thirds && (
            <g data-testid="overlay-thirds" filter={`url(#${shadowId})`}>
              {thirdsX.map((lx, i) => (
                <line key={`tx${i}`} x1={lx} y1={y} x2={lx} y2={y + height} stroke={LINE_STROKE} strokeWidth={1} />
              ))}
              {thirdsY.map((ly, i) => (
                <line key={`ty${i}`} x1={x} y1={ly} x2={x + width} y2={ly} stroke={LINE_STROKE} strokeWidth={1} />
              ))}
            </g>
          )}

          {overlays.golden && (
            <g data-testid="overlay-golden" filter={`url(#${shadowId})`}>
              {goldenX.map((lx, i) => (
                <line key={`gx${i}`} x1={lx} y1={y} x2={lx} y2={y + height} stroke={LINE_STROKE} strokeWidth={1} />
              ))}
              {goldenY.map((ly, i) => (
                <line key={`gy${i}`} x1={x} y1={ly} x2={x + width} y2={ly} stroke={LINE_STROKE} strokeWidth={1} />
              ))}
            </g>
          )}

          {overlays.center && (
            <g data-testid="overlay-center" filter={`url(#${shadowId})`}>
              <line x1={cx} y1={y} x2={cx} y2={y + height} stroke={LINE_STROKE} strokeWidth={1} />
              <line x1={x} y1={cy} x2={x + width} y2={cy} stroke={LINE_STROKE} strokeWidth={1} />
              <circle cx={cx} cy={cy} r={6} fill="none" stroke={LINE_STROKE_STRONG} strokeWidth={1} />
              <line x1={cx - 10} y1={cy} x2={cx - 4} y2={cy} stroke={LINE_STROKE_STRONG} strokeWidth={1} />
              <line x1={cx + 4} y1={cy} x2={cx + 10} y2={cy} stroke={LINE_STROKE_STRONG} strokeWidth={1} />
              <line x1={cx} y1={cy - 10} x2={cx} y2={cy - 4} stroke={LINE_STROKE_STRONG} strokeWidth={1} />
              <line x1={cx} y1={cy + 4} x2={cx} y2={cy + 10} stroke={LINE_STROKE_STRONG} strokeWidth={1} />
            </g>
          )}

          {overlays.safe && (
            <g data-testid="overlay-safe" filter={`url(#${shadowId})`}>
              <rect
                x={safe90.x}
                y={safe90.y}
                width={safe90.w}
                height={safe90.h}
                fill="none"
                stroke={LINE_STROKE_SAFE}
                strokeWidth={1}
                strokeDasharray="6 4"
              />
              <rect
                x={safe80.x}
                y={safe80.y}
                width={safe80.w}
                height={safe80.h}
                fill="none"
                stroke={LINE_STROKE_SAFE}
                strokeWidth={1}
                strokeDasharray="3 4"
              />
            </g>
          )}

          {overlays.horizon && (
            <g ref={horizonGroupRef} data-testid="overlay-horizon" filter={`url(#${shadowId})`}>
              <line
                ref={horizonLineRef}
                x1={0}
                y1={0}
                x2={0}
                y2={0}
                stroke={LINE_STROKE_STRONG}
                strokeWidth={1.5}
                style={{ opacity: 0 }}
              />
              {['+X', '-X', '+Z', '-Z'].map((initial, i) => (
                <g
                  key={initial}
                  ref={(el) => {
                    vpRefs.current[i] = el;
                  }}
                  style={{ opacity: 0 }}
                >
                  <circle r={4} fill="rgba(255, 255, 255, 0.15)" stroke="rgba(255, 255, 255, 0.85)" strokeWidth={1} />
                  <line x1={-7} y1={0} x2={-4} y2={0} stroke="rgba(255, 255, 255, 0.85)" strokeWidth={1} />
                  <line x1={4} y1={0} x2={7} y2={0} stroke="rgba(255, 255, 255, 0.85)" strokeWidth={1} />
                  <line x1={0} y1={-7} x2={0} y2={-4} stroke="rgba(255, 255, 255, 0.85)" strokeWidth={1} />
                  <line x1={0} y1={4} x2={0} y2={7} stroke="rgba(255, 255, 255, 0.85)" strokeWidth={1} />
                  <text x={8} y={-6} fill="rgba(255, 255, 255, 0.8)" fontSize={10} fontFamily="system-ui, sans-serif">
                    {initial}
                  </text>
                </g>
              ))}
            </g>
          )}
        </g>

        {/* Focus reticle: positioned by transform attribute, animated on the inner group. */}
        <g ref={reticleRef} data-testid="focus-reticle" style={{ opacity: 1 }}>
          <g ref={reticleInnerRef} style={{ opacity: 0 }}>
            <circle r={18} fill="none" stroke="rgba(0, 0, 0, 0.55)" strokeWidth={3} />
            <circle r={18} fill="none" stroke="rgba(255, 255, 255, 0.95)" strokeWidth={1.5} />
            <circle r={4} fill="rgba(255, 255, 255, 0.9)" stroke="rgba(0, 0, 0, 0.5)" strokeWidth={1} />
            <line x1={-26} y1={0} x2={-20} y2={0} stroke="rgba(255, 255, 255, 0.9)" strokeWidth={1.5} />
            <line x1={20} y1={0} x2={26} y2={0} stroke="rgba(255, 255, 255, 0.9)" strokeWidth={1.5} />
            <line x1={0} y1={-26} x2={0} y2={-20} stroke="rgba(255, 255, 255, 0.9)" strokeWidth={1.5} />
            <line x1={0} y1={20} x2={0} y2={26} stroke="rgba(255, 255, 255, 0.9)" strokeWidth={1.5} />
          </g>
        </g>
      </svg>
    </div>
  );
}

const containerStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  zIndex: 0,
};

const svgStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  pointerEvents: 'none',
  overflow: 'visible',
};
