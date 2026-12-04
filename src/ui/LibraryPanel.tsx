import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Quat, Vec3 } from '../doc/types';
import { characterIn } from '../doc/types';
import {
  deleteCustomPoseWithStatus,
  loadCustomPoses,
  loadFavouritePoseIds,
  MAX_POSE_NAME,
  saveCustomPoseWithStatus,
  saveFavouritePoseIds,
  type CustomPose,
} from '../persist/poseLibrary';
import {
  ALL_POSES,
  getPoseThumbnailUrl,
  POSE_CATEGORIES,
  renderPoseThumbnailSvg,
  type PoseCategory,
  type PosePreset,
} from '../poses';
import { getCachedThumbnail, requestPoseThumbnail } from '../poses/renderThumbnails';
import type { HumanBone } from '../rig/humanBones';
import { clampPose } from '../rig/jointLimits';
import { applyHandPose, blendPoses } from '../rig/poseOps';
import { useScene } from '../store/sceneStore';
import { getViewportBridge } from '../viewport/viewportBridge';
import { CloseIcon, PlusIcon, SearchIcon, StarIcon, TrashIcon } from './icons';
import { notify } from './notify';

type FilterId = 'all' | 'favourites' | 'saved' | PoseCategory;

interface FilterChip {
  id: FilterId;
  label: string;
}

const FILTER_CHIPS: readonly FilterChip[] = [
  { id: 'all', label: 'All' },
  { id: 'favourites', label: 'Favourites' },
  { id: 'saved', label: 'Saved' },
  ...POSE_CATEGORIES,
];

interface BlendSnapshot {
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
}

interface BlendTarget {
  id: string;
  name: string;
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
  exact?: boolean;
}

interface PoseItem {
  id: string;
  name: string;
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
  thumbnail: string;
  handOnly: boolean;
  isCustom: boolean;
  searchText: string;
  category?: PoseCategory;
  /** MakeHuman's own poses: applied as they are, past the joint limits (see PosePreset.source) */
  exact?: boolean;
}

const THUMB_BACKDROP = 'radial-gradient(circle at 50% 42%, #2a2d35 0%, #181a20 100%)';
/** Rendered 3D cutouts survive card re-mounts (filtering, tab switches) without a flash. */
const poseThumbMemo = new Map<string, string>();

function lookupCachedPoseThumb(poseId: string): string | null {
  return (
    poseThumbMemo.get(poseId) ??
    getCachedThumbnail(`pose:v1:${poseId}`) ??
    getCachedThumbnail(`pose:${poseId}`)
  );
}

/**
 * A rim-lit 3D cutout of a pose on a calm studio backdrop. Renders lazily once the card nears the
 * viewport; the flat silhouette shows dimmed while loading and in full if WebGL is unavailable.
 */
function Pose3DThumb({
  pose,
  poseId,
  rootOffset,
  fallbackSrc,
}: {
  pose: Partial<Record<HumanBone, Quat>>;
  poseId: string;
  rootOffset?: Vec3;
  fallbackSrc?: string;
}) {
  const [url, setUrl] = useState<string | null>(() => lookupCachedPoseThumb(poseId));
  const [failed, setFailed] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const poseRef = useRef({ pose, rootOffset });
  poseRef.current = { pose, rootOffset };

  useEffect(() => {
    const cached = lookupCachedPoseThumb(poseId);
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
      void requestPoseThumbnail(poseId, poseRef.current.pose, poseRef.current.rootOffset).then((result) => {
        if (cancelled) return;
        if (result) {
          poseThumbMemo.set(poseId, result);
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
      { rootMargin: '300px' },
    );
    observer.observe(host);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [poseId]);

  return (
    <div
      ref={hostRef}
      className="pose-thumb3d"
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

function clonePose(pose: Partial<Record<HumanBone, Quat>>): Partial<Record<HumanBone, Quat>> {
  const out: Partial<Record<HumanBone, Quat>> = {};
  for (const [bone, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
    if (q) out[bone] = [q[0], q[1], q[2], q[3]];
  }
  return out;
}

function customToItem(p: CustomPose): PoseItem {
  const thumbnail =
    p.thumbnail ||
    getPoseThumbnailUrl(`custom:${p.id}`, p.pose, p.rootOffset, false);
  return {
    id: p.id,
    name: p.name,
    pose: p.pose,
    rootOffset: p.rootOffset,
    thumbnail,
    handOnly: false,
    isCustom: true,
    searchText: `${p.name} saved custom`.toLowerCase(),
  };
}

function presetToItem(p: PosePreset): PoseItem {
  return {
    id: p.id,
    name: p.name,
    pose: p.pose,
    rootOffset: p.rootOffset,
    thumbnail: getPoseThumbnailUrl(p.id, p.pose, p.rootOffset, Boolean(p.handOnly)),
    handOnly: Boolean(p.handOnly),
    isCustom: false,
    searchText: `${p.name} ${p.category} ${p.tags.join(' ')}`.toLowerCase(),
    category: p.category,
    ...(p.source ? { exact: true } : {}),
  };
}

export function LibraryPanel() {
  const targetId = useScene((s) => s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0]);

  const [customPoses, setCustomPoses] = useState<CustomPose[]>([]);
  const [favIds, setFavIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<FilterId>('all');

  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saving, setSaving] = useState(false);

  const [blendMode, setBlendMode] = useState(false);
  const [blendTarget, setBlendTarget] = useState<BlendTarget | null>(null);
  const [blendAmount, setBlendAmount] = useState(0.5);
  const blendAmountRef = useRef(0.5);
  const blendBaseRef = useRef<BlendSnapshot | null>(null);
  const blendStepCountRef = useRef(0);
  const dragBeginRevRef = useRef(0);
  const blendDraggingRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refreshLibrary = () => {
      void Promise.all([loadCustomPoses(), loadFavouritePoseIds()]).then(([custom, favs]) => {
        if (cancelled) return;
        setCustomPoses(custom);
        setFavIds(favs);
      });
    };
    refreshLibrary();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshLibrary();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const undoBlendSteps = () => {
    while (blendStepCountRef.current > 0) {
      useScene.getState().undo();
      blendStepCountRef.current -= 1;
    }
  };

  const endBlendDrag = () => {
    dragCleanupRef.current?.();
    if (!blendDraggingRef.current) return;
    blendDraggingRef.current = false;
    const hadPatches = useScene.getState().revision > dragBeginRevRef.current;
    useScene.getState().commitEdit('Blend pose');
    if (hadPatches) blendStepCountRef.current += 1;
  };

  useEffect(() => endBlendDrag, []);

  // Reset blend session if the active character changes.
  useEffect(() => {
    endBlendDrag();
    blendBaseRef.current = null;
    blendStepCountRef.current = 0;
    blendAmountRef.current = 0.5;
    setBlendTarget(null);
    setBlendAmount(0.5);
  }, [targetId]);

  const favSet = useMemo(() => new Set(favIds), [favIds]);
  const presetItems = useMemo(() => ALL_POSES.map(presetToItem), []);
  const customItems = useMemo(() => customPoses.map(customToItem), [customPoses]);

  const filteredItems = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matchesQuery = (item: PoseItem) =>
      tokens.length === 0 || tokens.every((t) => item.searchText.includes(t));

    let pool: PoseItem[];
    if (category === 'saved') {
      pool = customItems;
    } else if (category === 'favourites') {
      pool = [...customItems, ...presetItems].filter((item) => favSet.has(item.id));
    } else if (category === 'all') {
      pool = [...customItems, ...presetItems];
    } else {
      pool = presetItems.filter((item) => item.category === category);
    }

    return pool.filter(matchesQuery);
  }, [category, customItems, favSet, presetItems, query]);

  if (!targetId) {
    return <p className="panel-empty">No character in the scene.</p>;
  }

  const applyBlendAt = (base: BlendSnapshot, target: BlendTarget, t: number) => {
    useScene.getState().edit((d) => {
      const char = characterIn(d, targetId);
      if (!char) return;
      const blended = blendPoses(
        { pose: base.pose, rootOffset: base.rootOffset },
        { pose: target.pose, rootOffset: target.rootOffset },
        t,
        { clampLimits: d.posing.jointLimits && !target.exact },
      );
      char.pose = blended.pose;
      char.poseRootOffset = blended.rootOffset;
      char.pins = {};
      char.ikPoles = {};
    });
  };

  const handleToggleBlendMode = () => {
    if (blendMode) {
      endBlendDrag();
      blendBaseRef.current = null;
      blendStepCountRef.current = 0;
      blendAmountRef.current = 0.5;
      setBlendTarget(null);
      setBlendAmount(0.5);
      setBlendMode(false);
    } else {
      setSaveOpen(false);
      setBlendMode(true);
    }
  };

  const handleApplyBlend = () => {
    endBlendDrag();
    blendBaseRef.current = null;
    blendStepCountRef.current = 0;
    blendAmountRef.current = 0.5;
    setBlendTarget(null);
    setBlendAmount(0.5);
    setBlendMode(false);
  };

  const handleCancelBlend = () => {
    dragCleanupRef.current?.();
    if (blendDraggingRef.current) {
      blendDraggingRef.current = false;
      useScene.getState().cancelEdit();
    }
    undoBlendSteps();
    blendBaseRef.current = null;
    blendAmountRef.current = 0.5;
    setBlendTarget(null);
    setBlendAmount(0.5);
    setBlendMode(false);
  };

  const handleBlendPointerDown = (e: ReactPointerEvent) => {
    if (blendDraggingRef.current) return;
    dragCleanupRef.current?.();
    undoBlendSteps();
    dragBeginRevRef.current = useScene.getState().revision;
    blendDraggingRef.current = true;
    useScene.getState().beginEdit();
    if (blendBaseRef.current && blendTarget) {
      applyBlendAt(blendBaseRef.current, blendTarget, blendAmountRef.current);
    }
    const pointerId = e.pointerId;
    const done = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      endBlendDrag();
    };
    const cleanup = () => {
      window.removeEventListener('pointerup', done, true);
      window.removeEventListener('pointercancel', done, true);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointerup', done, true);
    window.addEventListener('pointercancel', done, true);
  };

  const handleBlendChange = (t: number) => {
    const clamped = Math.max(0, Math.min(1, t));
    blendAmountRef.current = clamped;
    setBlendAmount(clamped);
    if (!blendBaseRef.current || !blendTarget) return;
    if (!blendDraggingRef.current) {
      undoBlendSteps();
      const revBefore = useScene.getState().revision;
      applyBlendAt(blendBaseRef.current, blendTarget, clamped);
      if (useScene.getState().revision > revBefore) blendStepCountRef.current = 1;
      return;
    }
    applyBlendAt(blendBaseRef.current, blendTarget, clamped);
  };

  const handleSelectCard = (item: PoseItem) => {
    if (blendMode) {
      if (item.handOnly) {
        notify('Choose a full-body pose to blend');
        return;
      }
      const doc = useScene.getState().doc;
      const char = characterIn(doc, targetId);
      if (!char) return;
      if (!blendBaseRef.current) {
        blendBaseRef.current = {
          pose: clonePose(char.pose),
          rootOffset: [char.poseRootOffset[0], char.poseRootOffset[1], char.poseRootOffset[2]],
        };
      } else {
        undoBlendSteps();
      }
      const nextTarget: BlendTarget = {
        id: item.id,
        name: item.name,
        pose: item.pose,
        rootOffset: item.rootOffset,
        ...(item.exact ? { exact: true } : {}),
      };
      setBlendTarget(nextTarget);
      blendAmountRef.current = 0.5;
      setBlendAmount(0.5);
      const revBefore = useScene.getState().revision;
      applyBlendAt(blendBaseRef.current, nextTarget, 0.5);
      if (useScene.getState().revision > revBefore) blendStepCountRef.current = 1;
      return;
    }

    useScene.getState().edit((d) => {
      const char = characterIn(d, targetId);
      if (!char) return;
      if (item.handOnly) {
        const nextPose = applyHandPose(char.pose, item.pose, 'both');
        char.pose = d.posing.jointLimits ? clampPose(nextPose) : nextPose;
      } else {
        char.pose = d.posing.jointLimits && !item.exact ? clampPose(item.pose) : clonePose(item.pose);
        char.poseRootOffset = [item.rootOffset[0], item.rootOffset[1], item.rootOffset[2]];
        char.pins = {};
        char.ikPoles = {};
      }
    });
  };

  const handleToggleFav = (id: string) => {
    const next = favSet.has(id) ? favIds.filter((f) => f !== id) : [...favIds, id];
    setFavIds(next);
    void saveFavouritePoseIds(next);
  };

  const handleDeleteCustom = async (id: string) => {
    const res = await deleteCustomPoseWithStatus(id);
    setCustomPoses(res.poses);
    if (favSet.has(id)) {
      const nextFavs = favIds.filter((f) => f !== id);
      setFavIds(nextFavs);
      void saveFavouritePoseIds(nextFavs);
    }
    if (blendTarget?.id === id) {
      handleCancelBlend();
    }
    notify(res.ok ? 'Pose deleted' : (res.warning ?? 'Pose deleted for this session'));
  };

  const handleSaveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const char = characterIn(useScene.getState().doc, targetId);
    if (!char) return;
    setSaving(true);
    try {
      const captured = getViewportBridge()?.captureThumbnail(160, 200);
      const thumbnail =
        captured ??
        `data:image/svg+xml;utf8,${encodeURIComponent(
          renderPoseThumbnailSvg(char.pose, char.poseRootOffset, false),
        )}`;
      const res = await saveCustomPoseWithStatus({
        name: saveName.trim() || 'Untitled pose',
        pose: char.pose,
        rootOffset: char.poseRootOffset,
        thumbnail,
      });
      setCustomPoses(res.poses);
      setSaveName('');
      setSaveOpen(false);
      notify(res.ok ? 'Pose saved' : (res.warning ?? 'Could not save pose to device storage'));
    } finally {
      setSaving(false);
    }
  };

  const blendPercent = Math.round(blendAmount * 100);
  const blendSliderStyle = {
    '--fill-a': '0px',
    '--fill-b': `calc(14px + (100% - 28px) * ${blendAmount.toFixed(4)})`,
  } as CSSProperties;

  return (
    <div className="pose-library">
      <div className="pose-search-row">
        <span className="pose-search-icon" aria-hidden="true">
          <SearchIcon />
        </span>
        <input
          type="search"
          className="pose-search-input"
          aria-label="Search poses"
          placeholder="Search poses"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        {query !== '' && (
          <button
            type="button"
            className="pose-search-clear"
            aria-label="Clear search"
            data-testid="pose-search-clear"
            onClick={() => setQuery('')}
          >
            <CloseIcon />
          </button>
        )}
      </div>

      <div className="pose-action-row">
        <button
          type="button"
          className={saveOpen ? 'btn btn-accent' : 'btn'}
          data-testid="btn-save-pose"
          title="Save current pose"
          aria-expanded={saveOpen}
          aria-pressed={saveOpen}
          onClick={() => {
            setSaveOpen((v) => !v);
          }}
        >
          <PlusIcon />
          <span>Save Pose</span>
        </button>
        <button
          type="button"
          className={blendMode ? 'btn btn-accent' : 'btn'}
          data-testid="btn-pose-blend"
          aria-pressed={blendMode}
          onClick={handleToggleBlendMode}
        >
          Blend Poses
        </button>
      </div>

      {saveOpen && (
        <form className="save-pose-form" onSubmit={handleSaveSubmit}>
          <input
            type="text"
            className="save-pose-input"
            aria-label="Pose name"
            placeholder="Pose name"
            maxLength={MAX_POSE_NAME}
            value={saveName}
            onChange={(e) => setSaveName(e.currentTarget.value)}
            autoFocus
          />
          <div className="save-pose-actions">
            <button type="submit" className="btn btn-accent" disabled={saving}>
              Save
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setSaveOpen(false);
                setSaveName('');
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {blendMode && !blendTarget && (
        <p className="panel-hint" role="status">
          Tap any body pose below to blend it with the current pose.
        </p>
      )}

      {blendMode && blendTarget && (
        <div className="pose-blend-box" data-sticky="true" data-testid="pose-blend-box">
          <div className="pose-blend-head">
            <span className="pose-blend-title">Blend pose</span>
            <output className="pose-blend-value">{blendPercent}%</output>
          </div>
          <div className="pose-blend-labels">
            <span>Current → {blendTarget.name}</span>
          </div>
          <input
            type="range"
            className="slider"
            min={0}
            max={100}
            step={1}
            value={blendPercent}
            style={blendSliderStyle}
            aria-label="Blend amount"
            aria-valuetext={`${blendPercent}%`}
            data-testid="pose-blend-slider"
            onPointerDown={handleBlendPointerDown}
            onChange={(e) => handleBlendChange(Number(e.currentTarget.value) / 100)}
          />
          <div className="pose-blend-actions">
            <button type="button" className="btn btn-accent" onClick={handleApplyBlend}>
              Apply
            </button>
            <button type="button" className="btn btn-quiet" onClick={handleCancelBlend}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="pose-chips" role="group" aria-label="Pose categories">
        {FILTER_CHIPS.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="pose-chip"
            aria-pressed={category === chip.id}
            onClick={() => setCategory(chip.id)}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {filteredItems.length === 0 ? (
        <p className="panel-empty">
          {category === 'saved' && customItems.length === 0 && !query.trim()
            ? 'No saved poses yet. Tap + to save the current pose.'
            : category === 'favourites' && favIds.length === 0 && !query.trim()
              ? 'No favourite poses yet. Tap the star on any pose.'
              : 'No matching poses.'}
        </p>
      ) : (
        <div className="pose-grid">
          {filteredItems.map((item) => {
            const isFav = favSet.has(item.id);
            const isTarget = blendMode && blendTarget?.id === item.id;
            return (
              <div
                key={item.id}
                className="pose-card"
                data-active={isTarget || undefined}
                data-testid={`pose-card-${item.id}`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectCard(item)}
                  aria-label={blendMode ? `Blend toward ${item.name}` : item.name}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    width: '100%',
                    padding: 0,
                    border: 0,
                    background: 'transparent',
                    color: 'inherit',
                    font: 'inherit',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div className="pose-card-preview">
                    {item.isCustom || item.handOnly ? (
                      <img src={item.thumbnail} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <Pose3DThumb
                        pose={item.pose}
                        poseId={item.id}
                        rootOffset={item.rootOffset}
                        fallbackSrc={item.thumbnail}
                      />
                    )}
                  </div>
                  <span className="pose-card-name" style={{ paddingTop: 6 }} title={item.name}>
                    {item.name}
                  </span>
                </button>
                {item.isCustom && (
                  <button
                    type="button"
                    className="pose-card-delete"
                    aria-label={`Delete ${item.name}`}
                    title={`Delete ${item.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteCustom(item.id);
                    }}
                  >
                    <TrashIcon />
                  </button>
                )}
                <button
                  type="button"
                  className="pose-card-fav"
                  aria-label={`Favourite ${item.name}`}
                  aria-pressed={isFav}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleFav(item.id);
                  }}
                >
                  <StarIcon filled={isFav} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
