import { useEffect, useId, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useScene } from '../store/sceneStore';

export interface RangeSliderProps {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
  onReset: () => void;
  /** Name of the undo step a drag records. */
  historyName: string;
  ends?: [string, string];
  testId?: string;
  valueTestId?: string;
  /** Visually compact row (detail lists). */
  dense?: boolean;
  /** Screen-reader name when the visible label is short (e.g. "Left"). */
  ariaLabel?: string;
}

export function formatSliderValue(min: number, v: number): string {
  const n = Math.round(v * 100);
  if (min < 0) return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
  return String(n);
}

const DOUBLE_TAP_MS = 350;

/**
 * The studio's slider: a drag is one undo step (beginEdit → edit… → commitEdit, ended only by the
 * pointer that started it), double-tapping the label or pressing Delete resets it, and the filled
 * part of the track runs from the slider's zero.
 */
export function RangeSlider({ label, min, max, value, onChange, onReset, historyName, ends, testId, valueTestId, dense, ariaLabel }: RangeSliderProps) {
  const inputId = useId();
  const dragging = useRef(false);
  const lastLabelTap = useRef(0);
  const dragCleanup = useRef<(() => void) | null>(null);

  const endDrag = () => {
    dragCleanup.current?.();
    if (!dragging.current) return;
    dragging.current = false;
    useScene.getState().commitEdit(historyName);
  };
  useEffect(() => endDrag, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (dragging.current) return;
    dragging.current = true;
    useScene.getState().beginEdit();
    const pointerId = e.pointerId;
    const done = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      endDrag();
    };
    const cleanup = () => {
      window.removeEventListener('pointerup', done, true);
      window.removeEventListener('pointercancel', done, true);
      if (dragCleanup.current === cleanup) dragCleanup.current = null;
    };
    dragCleanup.current?.();
    dragCleanup.current = cleanup;
    window.addEventListener('pointerup', done, true);
    window.addEventListener('pointercancel', done, true);
  };

  const onLabelPointerDown = (e: ReactPointerEvent) => {
    const now = e.timeStamp;
    if (now - lastLabelTap.current < DOUBLE_TAP_MS) {
      lastLabelTap.current = 0;
      onReset();
    } else lastLabelTap.current = now;
  };

  const t = (x: number) => (x - min) / (max - min);
  const origin = min < 0 ? t(0) : 0;
  const lo = Math.min(origin, t(value));
  const hi = Math.max(origin, t(value));
  const at = (k: number) => `calc(14px + (100% - 28px) * ${k.toFixed(4)})`;
  const style = { '--fill-a': lo === 0 ? '0px' : at(lo), '--fill-b': at(hi) } as CSSProperties;
  const shown = formatSliderValue(min, value);

  return (
    <div className={dense ? 'slider-row slider-row--dense' : 'slider-row'}>
      <div className="slider-head">
        <label htmlFor={inputId} className="slider-label" title="Double-tap to reset" onPointerDown={onLabelPointerDown}>
          {label}
        </label>
        <output htmlFor={inputId} className="slider-value" data-testid={valueTestId}>
          {shown}
        </output>
      </div>
      <input
        id={inputId}
        className="slider"
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={value}
        style={style}
        aria-label={ariaLabel ?? label}
        aria-valuetext={ends ? `${shown} (${ends[0]} to ${ends[1]})` : shown}
        data-testid={testId}
        onPointerDown={onPointerDown}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        onKeyDown={(e) => {
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            onReset();
          }
        }}
      />
      {ends && (
        <div className="slider-ends" aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
    </div>
  );
}
