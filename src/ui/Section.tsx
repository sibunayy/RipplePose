import { useId, useState } from 'react';
import type { ReactNode } from 'react';

export interface SectionProps {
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
 * A hairline-separated, collapsible inspector section in the compact Apple/Procreate style.
 * The whole header is a >=44px button; the chevron rotates smoothly as the body opens.
 */
export function Section({
  title,
  badge,
  defaultOpen = true,
  testId,
  children,
  rightAction,
}: SectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();

  return (
    <section
      className="rp-section"
      data-testid={testId}
      style={{
        borderTop: '1px solid color-mix(in srgb, currentColor 14%, transparent)',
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
          onClick={() => setOpen((value) => !value)}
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
              transition: 'transform 160ms ease',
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
              letterSpacing: '0.07em',
              lineHeight: 1.2,
              textTransform: 'uppercase',
              opacity: 0.92,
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
                opacity: 0.55,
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
