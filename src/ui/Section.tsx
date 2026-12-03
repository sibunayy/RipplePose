import { useId } from 'react';
import type { ReactNode } from 'react';
import { useUi } from './uiStore';

export interface SectionProps {
  /** Optional stable memory key; falls back to `testId ?? title`. */
  id?: string;
  /** Compact uppercase micro-title. */
  title: string;
  /** Optional muted value shown beside the title (e.g. the current preset). */
  badge?: string;
  /** Starts expanded; defaults to open. */
  defaultOpen?: boolean;
  /** Stable hook for tests. */
  testId?: string;
  children: ReactNode;
  /** Optional control pinned to the right of the header (outside the toggle button). */
  rightAction?: ReactNode;
}

/**
 * A hairline-separated, collapsible inspector section in the Apple Studio Warm Minimal style.
 * Remembers its open/closed state in `useUi` across tab switches; the header is always >= 44px.
 */
export function Section({
  id,
  title,
  badge,
  defaultOpen = true,
  testId,
  children,
  rightAction,
}: SectionProps) {
  const sectionKey = id ?? testId ?? title;
  const stored = useUi((s) => s.openSections[sectionKey]);
  const open = stored ?? defaultOpen;
  const bodyId = useId();

  return (
    <section
      className="rp-section"
      data-testid={testId}
      style={{
        borderTop: '1px solid var(--border)',
      }}
    >
      <div
        className="rp-section__header"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          minHeight: 44,
        }}
      >
        <button
          type="button"
          className="rp-section__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => useUi.getState().setSectionOpen(sectionKey, !open)}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 44,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '0 4px',
            margin: 0,
            border: 0,
            background: 'transparent',
            color: 'inherit',
            font: 'inherit',
            textAlign: 'left',
            cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          <span
            className="rp-section__chevron"
            aria-hidden="true"
            style={{
              display: 'inline-flex',
              flex: '0 0 auto',
              transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform var(--dur) var(--ease)',
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.9}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5.5 8 4.5 4.5L14.5 8" />
            </svg>
          </span>
          <span
            className="rp-section__title"
            style={{
              flex: '0 0 auto',
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.06em',
              lineHeight: 1.2,
              textTransform: 'uppercase',
            }}
          >
            {title}
          </span>
          {badge ? (
            <span
              className="rp-section__badge"
              style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 12,
                fontWeight: 500,
                lineHeight: 1.2,
              }}
            >
              {badge}
            </span>
          ) : null}
        </button>
        {rightAction ? (
          <div
            className="rp-section__action"
            style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center' }}
          >
            {rightAction}
          </div>
        ) : null}
      </div>
      {open ? (
        <div
          id={bodyId}
          className="rp-section__body"
          role="region"
          aria-label={title}
          style={{ paddingBottom: 12 }}
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}

export default Section;
