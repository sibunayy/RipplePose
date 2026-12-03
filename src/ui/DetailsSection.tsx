import { useEffect, useMemo, useState } from 'react';
import { characterIn } from '../doc/types';
import { MH_PACK_URL } from '../makehuman/client';
import { buildDetailGroups, detailKey, detailWrites, type DetailGroup, type DetailSlider } from '../makehuman/detailCatalogue';
import type { Side, TargetCatalogue } from '../makehuman/modifiers';
import { useScene } from '../store/sceneStore';
import { ResetIcon } from './icons';
import { RangeSlider } from './RangeSlider';

/*
 * MakeHuman's detail sliders (MPFB's Model panel: face, head, torso, limbs, asymmetry), grouped for
 * a small screen. Values live in `body.details` under "section/name[:side]"; 0 is never stored.
 */

let catalogue: Promise<DetailGroup[]> | null = null;
function loadGroups(): Promise<DetailGroup[]> {
  catalogue ??= fetch(`${MH_PACK_URL}target.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`target.json ${r.status}`);
      return r.json() as Promise<TargetCatalogue>;
    })
    .then(buildDetailGroups)
    .catch((e: unknown) => {
      catalogue = null;
      throw e;
    });
  return catalogue;
}

function writeDetails(id: string, writes: [string, number][]): void {
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    for (const [k, v] of writes) {
      if (Math.abs(v) < 1e-9) delete o.body.details[k];
      else o.body.details[k] = v;
    }
  });
}

function sliderKeys(s: DetailSlider): string[] {
  return s.sided ? [detailKey(s.section, s.name, 'left'), detailKey(s.section, s.name, 'right')] : [detailKey(s.section, s.name)];
}

function DetailRow({ id, s, symmetry }: { id: string; s: DetailSlider; symmetry: boolean }) {
  const sides: Side[] = s.sided ? ['left', 'right'] : ['unsided'];
  const values = useScene((st) => {
    const det = characterIn(st.doc, id)?.body.details;
    return sides.map((side) => det?.[detailKey(s.section, s.name, side)] ?? 0).join(',');
  })
    .split(',')
    .map(Number);
  const linked = s.sided && s.opposed && symmetry;
  const shown: Side[] = linked ? ['left'] : sides;
  return (
    <div className="detail-row" data-testid={`detail-${s.section}-${s.name}`}>
      {shown.map((side) => {
        const v = values[sides.indexOf(side)] ?? 0;
        const label = side === 'unsided' || linked ? s.label + (linked ? ' (both)' : '') : `${s.label} · ${side === 'left' ? 'L' : 'R'}`;
        return (
          <RangeSlider
            key={side}
            dense
            label={label}
            ariaLabel={side === 'unsided' || linked ? s.label : `${s.label}, ${side}`}
            min={s.min}
            max={1}
            value={v}
            ends={s.ends}
            testId={`detail-slider-${s.section}-${s.name}${side === 'unsided' ? '' : '-' + side}`}
            historyName={`Detail: ${s.label}`}
            onChange={(nv) => writeDetails(id, detailWrites(s, side, nv, symmetry))}
            onReset={() => writeDetails(id, detailWrites(s, side, 0, symmetry))}
          />
        );
      })}
    </div>
  );
}

export function DetailsSection({ id }: { id: string }) {
  const [groups, setGroups] = useState<DetailGroup[] | null>(null);
  const [error, setError] = useState(false);
  const [groupId, setGroupId] = useState('measure');
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [symmetry, setSymmetry] = useState(true);
  const [changedOnly, setChangedOnly] = useState(false);
  const details = useScene((s) => characterIn(s.doc, id)?.body.details);

  useEffect(() => {
    let live = true;
    loadGroups().then(
      (g) => live && setGroups(g),
      () => live && setError(true),
    );
    return () => {
      live = false;
    };
  }, []);

  const changedCount = details ? Object.keys(details).length : 0;
  const isChanged = (s: DetailSlider) => sliderKeys(s).some((k) => details?.[k] !== undefined);

  const visible = useMemo(() => {
    if (!groups) return [];
    const q = query.trim().toLowerCase();
    if (q || changedOnly) {
      const all = groups.flatMap((g) => g.sections.flatMap((sec) => sec.sliders.map((s) => ({ s, where: `${g.label} › ${sec.label}` }))));
      return all.filter(({ s, where }) => (!q || `${s.label} ${where}`.toLowerCase().includes(q)) && (!changedOnly || isChanged(s)));
    }
    const g = groups.find((x) => x.id === groupId) ?? groups[0]!;
    const sec = g.sections.find((x) => x.id === sectionId) ?? g.sections[0]!;
    return sec.sliders.map((s) => ({ s, where: '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, query, changedOnly, groupId, sectionId, details]);

  if (error) return <p className="panel-hint">Detail sliders could not load. Check your connection and reopen this section.</p>;
  if (!groups) return <p className="panel-hint">Loading detail sliders…</p>;

  const group = groups.find((x) => x.id === groupId) ?? groups[0]!;
  const section = group.sections.find((x) => x.id === sectionId) ?? group.sections[0]!;
  const searching = query.trim() !== '' || changedOnly;

  const resetSection = () => {
    const keys = searching ? visible.flatMap(({ s }) => sliderKeys(s)) : section.sliders.flatMap(sliderKeys);
    writeDetails(
      id,
      keys.map((k) => [k, 0]),
    );
  };

  return (
    <div className="details-panel" data-testid="details-panel">
      <input
        type="search"
        className="details-search"
        placeholder="Search (e.g. nose)"
        aria-label="Search detail sliders"
        data-testid="details-search"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      <div className="details-toggles">
        <label className="details-toggle">
          <input type="checkbox" checked={symmetry} data-testid="details-mirror" onChange={(e) => setSymmetry(e.currentTarget.checked)} />
          <span>Mirror left/right</span>
        </label>
        <label className="details-toggle">
          <input type="checkbox" checked={changedOnly} data-testid="details-changed-only" onChange={(e) => setChangedOnly(e.currentTarget.checked)} />
          <span>Changed only ({changedCount})</span>
        </label>
      </div>
      {!searching && (
        <>
          <div className="pose-chips" role="tablist" aria-label="Detail area">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                role="tab"
                className="pose-chip"
                aria-selected={g.id === group.id}
                data-testid={`details-group-${g.id}`}
                onClick={() => {
                  setGroupId(g.id);
                  setSectionId(null);
                }}
              >
                {g.label}
              </button>
            ))}
          </div>
          {group.sections.length > 1 && (
            <div className="pose-chips" role="tablist" aria-label={`${group.label} part`}>
              {group.sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  className="pose-chip"
                  aria-selected={sec.id === section.id}
                  data-testid={`details-section-${sec.id}`}
                  onClick={() => setSectionId(sec.id)}
                >
                  {sec.label}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div className="details-head">
        <span className="details-count">{searching ? `${visible.length} sliders` : `${section.label} · ${section.sliders.length} sliders`}</span>
        <button type="button" className="btn btn-quiet studio-head-btn" data-testid="details-reset" onClick={resetSection}>
          <ResetIcon />
          <span>{searching ? 'Reset these' : `Reset ${section.label}`}</span>
        </button>
      </div>
      <div className="details-list">
        {visible.length === 0 && <p className="panel-hint">{changedOnly ? 'No details changed yet.' : 'No sliders match.'}</p>}
        {visible.map(({ s, where }) => (
          <div key={`${s.section}/${s.name}`}>
            {where && <div className="details-where">{where}</div>}
            <DetailRow id={id} s={s} symmetry={symmetry} />
          </div>
        ))}
      </div>
    </div>
  );
}
