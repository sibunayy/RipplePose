import { useEffect, useState } from 'react';
import { mhPerf } from '../makehuman/client';

/**
 * Developer-only readout of the MakeHuman engine (dev server, or any build with `?perf`): how long
 * the last body took in the worker and on the main thread, and what the target cache holds.
 * Never shown to artists.
 */
export function MakeHumanPerfPanel() {
  const [p, setP] = useState({ ...mhPerf });
  useEffect(() => {
    const t = setInterval(() => setP({ ...mhPerf }), 250);
    return () => clearInterval(t);
  }, []);
  const ms = (v: number) => `${v.toFixed(1)} ms`;
  const rows: [string, string][] = [
    ['engine', ms(p.lastEngineMs)],
    ['round trip', ms(p.lastRoundTripMs)],
    ['main thread (body)', `${ms(p.lastMainMs)} (max ${ms(p.maxMainMs)})`],
    ['main thread (clothes)', `${ms(p.lastGarmentMs)} (max ${ms(p.maxGarmentMs)})`],
    ['targets in stack', String(p.lastStack)],
    ['cache', `${p.cachedTargets} targets, ${(p.cachedBytes / 1048576).toFixed(1)} MB`],
    ['downloaded', `${(p.bytesFetched / 1048576).toFixed(1)} MB`],
    ['runs / dropped', `${p.runs} / ${p.dropped}`],
    ['start-up', ms(p.initMs)],
  ];
  return (
    <div
      data-testid="mh-perf-panel"
      style={{
        position: 'fixed',
        left: 8,
        bottom: 8,
        zIndex: 1000,
        padding: '6px 8px',
        font: '11px/1.4 ui-monospace, monospace',
        color: '#e8e6e3',
        background: 'rgba(0,0,0,0.7)',
        borderRadius: 6,
        pointerEvents: 'none',
      }}
    >
      <div style={{ fontWeight: 600 }}>MakeHuman engine</div>
      {rows.map(([k, v]) => (
        <div key={k}>
          {k}: {v}
        </div>
      ))}
    </div>
  );
}

export const showMakeHumanPerf = (): boolean => new URLSearchParams(location.search).has('perf');
