import { useEffect, useRef, useState } from 'react';
import type { Quat } from '../doc/types';
import { HAND_PRESETS, getPoseThumbnailUrl } from '../poses';
import { getCachedThumbnail, requestHandThumbnail } from '../poses/renderThumbnails';
import type { HumanBone } from '../rig/humanBones';
import { useScene } from '../store/sceneStore';
import { applyHandPresetToCharacter } from './actions';
import { ResetIcon } from './icons';

type HandSide = 'left' | 'right' | 'both';

const THUMB_BACKDROP = 'radial-gradient(circle at 50% 42%, #2a2d35 0%, #181a20 100%)';
/** Rendered 3D cutouts survive card re-mounts without a flash. */
const handThumbMemo = new Map<string, string>();

function lookupCachedHandThumb(presetId: string): string | null {
  return (
    handThumbMemo.get(presetId) ??
    getCachedThumbnail(`hand:v1:${presetId}`) ??
    getCachedThumbnail(`hand:${presetId}`)
  );
}

/**
 * A rim-lit 3D cutout of a hand preset on a calm studio backdrop. Renders lazily when the card
 * nears the viewport; the flat drawing shows dimmed while loading, and in full without WebGL.
 */
function Hand3DThumb({
  presetId,
  pose,
  fallbackSrc,
}: {
  presetId: string;
  pose: Partial<Record<HumanBone, Quat>>;
  fallbackSrc?: string;
}) {
  const [url, setUrl] = useState<string | null>(() => lookupCachedHandThumb(presetId));
  const [failed, setFailed] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const poseRef = useRef(pose);
  poseRef.current = pose;

  useEffect(() => {
    const cached = lookupCachedHandThumb(presetId);
    if (cached) {
      setUrl(cached);
      return;
    }
    setUrl(null);
    setFailed(false);
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    const load = () => {
      void requestHandThumbnail(presetId, poseRef.current).then((result) => {
        if (cancelled) return;
        if (result) {
          handThumbMemo.set(presetId, result);
          setUrl(result);
        } else {
          setFailed(true);
        }
      });
    };
    if (typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          load();
        }
      },
      { rootMargin: '120px' },
    );
    observer.observe(host);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [presetId]);

  return (
    <div
      ref={hostRef}
      className="hand-thumb3d"
      data-ready={url ? 'true' : undefined}
      style={{ position: 'relative', width: '100%', height: '100%', background: THUMB_BACKDROP }}
    >
      {fallbackSrc && !url && (
        <img
          src={fallbackSrc}
          alt=""
          decoding="async"
          style={{ position: 'absolute', inset: 0, opacity: failed ? 1 : 0.3 }}
        />
      )}
      {url && <img className="pose-thumb-img" src={url} alt="" loading="lazy" decoding="async" />}
    </div>
  );
}

const SIDE_OPTIONS: { value: HandSide; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'both', label: 'Both' },
  { value: 'right', label: 'Right' },
];

/** Hand preset controls shared by the landscape side panel and compact bottom sheet. */
export function HandsPanel() {
  const targetId = useScene((s) => s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0]);
  const [side, setSide] = useState<HandSide>('both');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  if (!targetId) {
    return <p className="panel-empty">No character in the scene.</p>;
  }

  const chooseSide = (i: number) => {
    const idx = (i + SIDE_OPTIONS.length) % SIDE_OPTIONS.length;
    setSide(SIDE_OPTIONS[idx]!.value);
    tabRefs.current[idx]?.focus();
  };
  const currentIdx = SIDE_OPTIONS.findIndex((o) => o.value === side);

  return (
    <div className="hands-controls" style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <section className="control-section" aria-label="Target hand" style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <div
          className="hand-side-tabs"
          role="radiogroup"
          aria-label="Target hand"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
              e.preventDefault();
              chooseSide(currentIdx + 1);
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
              e.preventDefault();
              chooseSide(currentIdx - 1);
            }
          }}
        >
          {SIDE_OPTIONS.map((opt, i) => (
            <button
              key={opt.value}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={side === opt.value}
              tabIndex={side === opt.value ? 0 : -1}
              className="hand-side-tab"
              data-testid={`hand-side-${opt.value}`}
              onClick={() => setSide(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          data-testid="reset-hand-btn"
          onClick={() => applyHandPresetToCharacter({}, side, targetId)}
        >
          <ResetIcon />
          <span>Reset hand</span>
        </button>
      </section>

      <section aria-label="Hand presets">
        <div className="pose-grid">
          {HAND_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="pose-card"
              data-testid={`hand-preset-${preset.id}`}
              onClick={() => applyHandPresetToCharacter(preset.pose, side, targetId)}
            >
              <div className="pose-card-preview">
                <Hand3DThumb
                  presetId={preset.id}
                  pose={preset.pose}
                  fallbackSrc={getPoseThumbnailUrl(preset.id, preset.pose, preset.rootOffset, true)}
                />
              </div>
              <span className="pose-card-name">{preset.name}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
