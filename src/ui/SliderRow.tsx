import { useId, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

const DOUBLE_TAP_MS = 350;

export interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** The value a reset returns to. Without it there is no reset. */
  defaultValue?: number;
  /** Where the track fill starts. Defaults to 0 for signed ranges, otherwise the left end. */
  origin?: number;
  /** How the value reads on the right (default: the number, trimmed to 2 decimals). */
  format?: (value: number) => string;
  /** Called on every input change. */
  onChange: (value: number) => void;
  /** Called when a drag starts (open an undo transaction here). */
  onBegin?: () => void;
  /** Called when the drag ends or is cancelled (commit the undo transaction here). */
  onCommit?: () => void;
  /** Muted captions under the track's two ends, e.g. ['Slim', 'Broad']. */
  ends?: readonly [string, string];
  disabled?: boolean;
  /** `data-testid` of the range input. */
  testId?: string;
  /** `data-testid` of the value readout. */
  valueTestId?: string;
  className?: string;
}

const fmt = (v: number) => `${Math.round(v * 100) / 100}`;

/**
 * A compact inline slider row: label left, value right, a slim filled track right below them. The
 * range keeps a full 44px touch zone for finger or Apple Pencil. Double-tap the label, tap the
 * value once it has changed, or press Delete to reset to `defaultValue`.
 */
export function SliderRow({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue,
  origin,
  format = fmt,
  onChange,
  onBegin,
  onCommit,
  ends,
  disabled,
  testId,
  valueTestId,
  className,
}: SliderRowProps) {
  const inputId = useId();
  const lastLabelTap = useRef(0);
  const dragCleanup = useRef<(() => void) | null>(null);

  // a disabled slider offers no reset (its value is not the user's to change right now)
  const canReset = defaultValue !== undefined && !disabled;
  const changed = canReset && Math.abs(value - defaultValue) > 1e-6;
  const reset = () => {
    if (!canReset) return;
    onBegin?.();
    onChange(defaultValue);
    onCommit?.();
  };

  const onPointerDown = () => {
    onBegin?.();
    const done = () => {
      window.removeEventListener('pointerup', done, true);
      window.removeEventListener('pointercancel', done, true);
      if (dragCleanup.current === done) dragCleanup.current = null;
      onCommit?.();
    };
    dragCleanup.current?.();
    dragCleanup.current = done;
    window.addEventListener('pointerup', done, true);
    window.addEventListener('pointercancel', done, true);
  };

  const onLabelPointerDown = (e: ReactPointerEvent) => {
    if (!canReset) return;
    if (e.timeStamp - lastLabelTap.current < DOUBLE_TAP_MS) {
      lastLabelTap.current = 0;
      reset();
    } else {
      lastLabelTap.current = e.timeStamp;
    }
  };

  // Fill runs from the neutral point to the value. Stops follow the thumb's centre, which
  // travels 14px...(width - 14px) because the thumb element is 28px wide.
  const t = (x: number) => (max === min ? 0 : (x - min) / (max - min));
  const neutral = origin ?? (min < 0 ? 0 : min);
  const lo = Math.min(t(neutral), t(value));
  const hi = Math.max(t(neutral), t(value));
  const at = (k: number) => `calc(14px + (100% - 28px) * ${k.toFixed(4)})`;
  const style = { '--fill-a': lo <= 0 ? '0px' : at(lo), '--fill-b': at(hi) } as CSSProperties;

  const text = format(value);

  return (
    <div className={`slider-row${className ? ` ${className}` : ''}`}>
      <div className="slider-head">
        <label
          htmlFor={inputId}
          className="slider-label"
          title={canReset ? 'Double-tap to reset' : undefined}
          onPointerDown={onLabelPointerDown}
        >
          {label}
        </label>
        {changed ? (
          <button
            type="button"
            className="slider-value"
            aria-label={`Reset ${label} (now ${text})`}
            title="Tap to reset"
            data-testid={valueTestId}
            onClick={reset}
          >
            {text}
          </button>
        ) : (
          <output htmlFor={inputId} className="slider-value" data-testid={valueTestId}>
            {text}
          </output>
        )}
      </div>
      <input
        id={inputId}
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={style}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={ends ? `${text} (${ends[0]} to ${ends[1]})` : text}
        data-testid={testId}
        onPointerDown={onPointerDown}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        onKeyDown={(e) => {
          if (canReset && (e.key === 'Delete' || e.key === 'Backspace')) {
            e.preventDefault();
            reset();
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

export default SliderRow;
