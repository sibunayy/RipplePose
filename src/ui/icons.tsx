import type { ReactNode, SVGProps } from 'react';

/**
 * RipplePose icon set: 24px grid, 1.75px round stroke, `currentColor`, no fills.
 * Authored here so every icon shares one weight and corner style.
 */
function Svg({ children, ...rest }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconSelect = () => (
  <Svg>
    <path d="M6 4.5 18 11l-5.4 1.6L9.8 18z" />
  </Svg>
);

export const IconRotate = () => (
  <Svg>
    <path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3" />
    <path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3" />
    <path d="M17.6 3.4v3.4h-3.4" />
    <path d="M6.4 20.6v-3.4h3.4" />
    <circle cx="12" cy="12" r="1.6" />
  </Svg>
);

export const IconUndo = () => (
  <Svg>
    <path d="M8.5 13.5 4 9l4.5-4.5" />
    <path d="M4 9h10a5.5 5.5 0 0 1 0 11h-3" />
  </Svg>
);

export const IconRedo = () => (
  <Svg>
    <path d="M15.5 13.5 20 9l-4.5-4.5" />
    <path d="M20 9H10a5.5 5.5 0 0 0 0 11h3" />
  </Svg>
);

export const IconFrame = () => (
  <Svg>
    <path d="M4 8.5V4h4.5" />
    <path d="M15.5 4H20v4.5" />
    <path d="M20 15.5V20h-4.5" />
    <path d="M8.5 20H4v-4.5" />
    <circle cx="12" cy="12" r="2.5" />
  </Svg>
);

export const IconFocus = () => (
  <Svg>
    <path d="M14 4h6v6" />
    <path d="m20 4-6 6" />
    <path d="M10 20H4v-6" />
    <path d="m4 20 6-6" />
  </Svg>
);

export const IconExitFocus = () => (
  <Svg>
    <path d="M4 14h6v6" />
    <path d="m4 20 6-6" />
    <path d="M20 10h-6V4" />
    <path d="m20 4-6 6" />
  </Svg>
);

export const IconBody = () => (
  <Svg>
    <circle cx="12" cy="4.75" r="2" />
    <path d="M6 9.5 12 8l6 1.5" />
    <path d="M12 8v6.5" />
    <path d="m9 20.5 3-6 3 6" />
  </Svg>
);

export const IconClose = () => (
  <Svg>
    <path d="m6.5 6.5 11 11" />
    <path d="m17.5 6.5-11 11" />
  </Svg>
);

export const IconPanelClose = () => (
  <Svg>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path d="M14.5 4.5v15" />
    <path d="m8 10 2 2-2 2" />
  </Svg>
);

export const IconReset = () => (
  <Svg>
    <path d="M4 4.5V9h4.5" />
    <path d="M4.7 14.5A7.5 7.5 0 1 0 6.6 6.8L4 9" />
  </Svg>
);
