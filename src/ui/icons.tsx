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

/** A figure with a plus: add another character to the scene. */
export const IconAddFigure = () => (
  <Svg>
    <circle cx="10" cy="5.5" r="2.5" />
    <path d="M5.5 20v-3a4.5 4.5 0 0 1 4.5-4.5h0.5" />
    <path d="M18 13.5v6" />
    <path d="M15 16.5h6" />
  </Svg>
);

/** Two overlapping figures: duplicate the active character. */
export const IconDuplicateFigure = () => (
  <Svg>
    <circle cx="9" cy="6" r="2.5" />
    <path d="M4.5 19.5v-2.7a4.5 4.5 0 0 1 4.5-4.5h0.4" />
    <path d="M14 11h5.5a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H14a1 1 0 0 1-1-1V12a1 1 0 0 1 1-1z" />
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

/** Corner focus brackets framing a single centered figure: Frame Subject. */
export const IconFrameSubject = () => (
  <Svg>
    <path d="M4 8.5V4h4.5" />
    <path d="M15.5 4H20v4.5" />
    <path d="M20 15.5V20h-4.5" />
    <path d="M8.5 20H4v-4.5" />
    <circle cx="12" cy="9.2" r="2.1" />
    <path d="M8.2 17a3.8 3.8 0 0 1 7.6 0" />
  </Svg>
);

/** Wide framing brackets around multiple scene objects: Frame All. */
export const IconFrameAll = () => (
  <Svg>
    <path d="M3.5 7.5V3.5h4" />
    <path d="M16.5 3.5h4v4" />
    <path d="M20.5 16.5v4h-4" />
    <path d="M7.5 20.5h-4v-4" />
    <circle cx="8.8" cy="10" r="1.7" />
    <path d="M6 16a2.8 2.8 0 0 1 5.6 0" />
    <rect x="13.8" y="9.5" width="4.2" height="6.2" rx="1" />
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

/**
 * Dense inspector icons: 20px grid at 20px, same 1.75px round stroke as the shell set,
 * so they sit comfortably in tab bars, action grids and pose cards.
 */
function Glyph({ children, ...rest }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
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

/** Two linked joints: the drag target that moves a hand or foot. */
export const IkIcon = () => (
  <Glyph>
    <circle cx="6.4" cy="13.6" r="2.4" />
    <circle cx="13.6" cy="6.4" r="2.4" />
    <path d="m8.2 11.8 3.6-3.6" />
  </Glyph>
);

/** Rotation rings: rotate one joint on its own. */
export const FkIcon = () => (
  <Glyph>
    <path d="M15.4 6.6A6 6 0 1 0 16 10" />
    <path d="m12.6 7.5 3-.9-.9-3" />
    <circle cx="10" cy="10" r="1.4" />
  </Glyph>
);

/** Pushpin: hold a limb where it is. */
export const PinIcon = () => (
  <Glyph>
    <path d="M7.2 3.9h5.6" />
    <path d="M8.4 3.9v4.4L6.2 11h7.6l-2.2-2.7V3.9" />
    <path d="M10 11v5.2" />
  </Glyph>
);

/** Mirror a pose across the body's centre line. */
export const MirrorIcon = () => (
  <Glyph>
    <path d="M10 3.4v13.2" />
    <path d="M8 6.6 3.6 13.4H8z" />
    <path d="M12 6.6l4.4 6.8H12z" />
  </Glyph>
);

export const CopyIcon = () => (
  <Glyph>
    <rect x="3.6" y="3.6" width="9" height="9" rx="2" />
    <rect x="7.4" y="7.4" width="9" height="9" rx="2" />
  </Glyph>
);

export const PasteIcon = () => (
  <Glyph>
    <path d="M7.6 4.4H5.6A1.6 1.6 0 0 0 4 6v10.4A1.6 1.6 0 0 0 5.6 18h8.8a1.6 1.6 0 0 0 1.6-1.6V6a1.6 1.6 0 0 0-1.6-1.6h-2" />
    <rect x="7.6" y="2.6" width="4.8" height="3.6" rx="1.2" />
  </Glyph>
);

/** Counterclockwise refresh: reset the limb or the whole pose. */
export const ResetIcon = () => (
  <Glyph>
    <path d="M3.4 3.8v3.7h3.8" />
    <path d="M3.9 12.1A6.25 6.25 0 1 0 5.5 5.7L3.4 7.5" />
  </Glyph>
);

export const HandIcon = () => (
  <Glyph>
    <path d="M15 9V5a1.7 1.7 0 0 0-3.4 0" />
    <path d="M11.6 8.3V3.4a1.7 1.7 0 0 0-3.4 0v1.7" />
    <path d="M8.2 8.8V5a1.7 1.7 0 0 0-3.4 0v6.7" />
    <path d="M15 6.7a1.7 1.7 0 0 1 3.4 0V12a6.6 6.6 0 0 1-6.6 6.6h-1.6c-2.3 0-3.7-.7-4.9-2L2.3 13.6a1.7 1.7 0 0 1 2.4-2.4L6.8 13.3" />
  </Glyph>
);

export const LibraryIcon = () => (
  <Glyph>
    <rect x="3.5" y="3.5" width="5.6" height="5.6" rx="1.4" />
    <rect x="10.9" y="3.5" width="5.6" height="5.6" rx="1.4" />
    <rect x="3.5" y="10.9" width="5.6" height="5.6" rx="1.4" />
    <rect x="10.9" y="10.9" width="5.6" height="5.6" rx="1.4" />
  </Glyph>
);

export const PoseIcon = () => (
  <Glyph>
    <circle cx="10" cy="3.9" r="1.9" />
    <path d="M10 5.8v5.2" />
    <path d="M5.7 8.6 10 5.9l4.3 2.7" />
    <path d="m6.9 16.7 3.1-5.7 3.1 5.7" />
  </Glyph>
);

/** Body sliders: three tracks with their knobs. */
export const BodyIcon = () => (
  <Glyph>
    <path d="M3.5 5.6h2.6" />
    <path d="M9.9 5.6h6.6" />
    <circle cx="8" cy="5.6" r="1.9" />
    <path d="M3.5 10h6.6" />
    <path d="M13.9 10h2.6" />
    <circle cx="12" cy="10" r="1.9" />
    <path d="M3.5 14.4h1.2" />
    <path d="M8.5 14.4h8" />
    <circle cx="6.6" cy="14.4" r="1.9" />
  </Glyph>
);

const STAR_PATH = 'M10 3.4 11.8 8 16.7 8.2 12.9 11.3 14.1 16.1 10 13.4 5.9 16.1 7.2 11.3 3.3 8.2 8.2 8z';

/** Favourite star; `filled` marks the starred state. */
export const StarIcon = ({ filled = false }: { filled?: boolean }) => (
  <Glyph fill={filled ? 'currentColor' : 'none'}>
    <path d={STAR_PATH} />
  </Glyph>
);

export const PlusIcon = () => (
  <Glyph>
    <path d="M10 4.4v11.2" />
    <path d="M4.4 10h11.2" />
  </Glyph>
);

export const TrashIcon = () => (
  <Glyph>
    <path d="M4 6h12" />
    <path d="M8 6V4.4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6" />
    <path d="m5.7 6 .8 9.8a1.5 1.5 0 0 0 1.5 1.4h4a1.5 1.5 0 0 0 1.5-1.4L14.3 6" />
    <path d="M8.6 9v4.6" />
    <path d="M11.4 9v4.6" />
  </Glyph>
);

export const SearchIcon = () => (
  <Glyph>
    <circle cx="9" cy="9" r="5.4" />
    <path d="m13.1 13.1 4.1 4.1" />
  </Glyph>
);

/** Floor contact: an arrow settling onto the ground line. */
export const FloorIcon = () => (
  <Glyph>
    <path d="M10 3.4v8.2" />
    <path d="m7.6 9.4 2.4 2.4 2.4-2.4" />
    <path d="M3 15.2h14" />
    <path d="M5.4 17.8h3.2" />
    <path d="M11.4 17.8h3.2" />
  </Glyph>
);

/** Joint limits: the permitted swing angle at a joint. */
export const LimitsIcon = () => (
  <Glyph>
    <path d="M5 15.5h11" />
    <path d="M5 15.5 12.3 7.1" />
    <path d="M12 15.5A7 7 0 0 1 9.5 10.1" />
  </Glyph>
);

/* ---------- Scene tab: outliner, transforms, props, environments ---------- */

/** Stacked layers: the Scene tab and its outliner. */
export const SceneIcon = () => (
  <Glyph>
    <path d="m10 2.9 6.4 3.3-6.4 3.3-6.4-3.3z" />
    <path d="m3.6 9.9 6.4 3.3 6.4-3.3" />
    <path d="m3.6 13.3 6.4 3.3 6.4-3.3" />
  </Glyph>
);

/** Visible eye: the object is drawn. */
export const EyeIcon = () => (
  <Glyph>
    <path d="M2.3 10S5.1 5.4 10 5.4 17.7 10 17.7 10 14.9 14.6 10 14.6 2.3 10 2.3 10z" />
    <circle cx="10" cy="10" r="2.2" />
  </Glyph>
);

/** Slashed eye: the object is hidden. */
export const EyeOffIcon = () => (
  <Glyph>
    <path d="M3.4 7.2A13.4 13.4 0 0 1 10 5.4c4.9 0 7.7 4.6 7.7 4.6a13.4 13.4 0 0 1-2.3 2.8" />
    <path d="M14.3 13.6a8.7 8.7 0 0 1-4.3 1C5.1 14.6 2.3 10 2.3 10a13.4 13.4 0 0 1 2.2-2.7" />
    <path d="m4 4 12 12" />
  </Glyph>
);

/** Closed padlock: the object is locked. */
export const LockIcon = () => (
  <Glyph>
    <rect x="4.5" y="8.7" width="11" height="7.7" rx="2" />
    <path d="M7.1 8.7V7a2.9 2.9 0 0 1 5.8 0v1.7" />
    <path d="M10 12v1.3" />
  </Glyph>
);

/** Open padlock: the object is unlocked. */
export const UnlockIcon = () => (
  <Glyph>
    <rect x="4.5" y="8.7" width="11" height="7.7" rx="2" />
    <path d="M7.1 8.7V7a2.9 2.9 0 0 1 5.6-1.1" />
    <path d="M10 12v1.3" />
  </Glyph>
);

/** Grouped brackets: several objects filed under one parent. */
export const GroupIcon = () => (
  <Glyph>
    <path d="M7.2 3.6H4.6a1 1 0 0 0-1 1v10.8a1 1 0 0 0 1 1h2.6" />
    <path d="M12.8 3.6h2.6a1 1 0 0 1 1 1v10.8a1 1 0 0 1-1 1h-2.6" />
    <rect x="7.5" y="7.2" width="5" height="5.6" rx="1.2" />
  </Glyph>
);

/** Brackets pushed apart: take the group's children back out. */
export const UngroupIcon = () => (
  <Glyph>
    <path d="M6.4 3.8H4.8a1.2 1.2 0 0 0-1.2 1.2v10a1.2 1.2 0 0 0 1.2 1.2h1.6" />
    <path d="M13.6 3.8h1.6a1.2 1.2 0 0 1 1.2 1.2v10a1.2 1.2 0 0 1-1.2 1.2h-1.6" />
    <path d="M7.4 10h5.2" />
    <path d="m9 8.4-1.6 1.6L9 11.6" />
    <path d="m11 8.4 1.6 1.6L11 11.6" />
  </Glyph>
);

/** Chain link: snap a prop to a joint. */
export const AttachIcon = () => (
  <Glyph>
    <path d="M8.6 11.4a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-1.1 1.1" />
    <path d="M11.4 8.6a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l1.1-1.1" />
  </Glyph>
);

/** Broken link: leave the prop where it looks. */
export const DetachIcon = () => (
  <Glyph>
    <path d="M8.8 11.2 7.4 12.6a2.7 2.7 0 0 1-3.8-3.8l1.4-1.4" />
    <path d="M11.2 8.8 12.6 7.4a2.7 2.7 0 0 1 3.8 3.8l-1.4 1.4" />
  </Glyph>
);

/** A 3D cube: a prop object. */
export const CubeIcon = () => (
  <Glyph>
    <path d="m10 2.8 6.2 3.4v7.6L10 17.2 3.8 13.8V6.2z" />
    <path d="m3.8 6.2 6.2 3.4 6.2-3.4" />
    <path d="M10 9.6v7.6" />
  </Glyph>
);

/** Paw print: an animal object. */
export const PawIcon = () => (
  <Glyph>
    <ellipse cx="4.9" cy="7.5" rx="1.2" ry="1.6" />
    <ellipse cx="8.3" cy="5.7" rx="1.2" ry="1.6" />
    <ellipse cx="11.7" cy="5.7" rx="1.2" ry="1.6" />
    <ellipse cx="15.1" cy="7.5" rx="1.2" ry="1.6" />
    <path d="M10 9.7c2.3 0 4.2 1.6 4.2 3.2S12.3 16 10 16s-4.2-1.5-4.2-3.1S7.7 9.7 10 9.7z" />
  </Glyph>
);

/** Framed landscape: the scene's backdrop. */
export const BackdropIcon = () => (
  <Glyph>
    <rect x="3" y="3.8" width="14" height="12.4" rx="2" />
    <path d="m5.4 13.6 3.1-3.6 2.1 2.3 1.9-2.2 2.1 3.5" />
    <circle cx="12.9" cy="7.6" r="1.1" />
  </Glyph>
);

/** Pencil: rename an object in place. */
export const EditIcon = () => (
  <Glyph>
    <path d="M4.6 15.4 5.4 12 13.2 4.2a1.6 1.6 0 0 1 2.3 0l.3.3a1.6 1.6 0 0 1 0 2.3L8 14.6z" />
    <path d="m11.9 5.5 2.6 2.6" />
  </Glyph>
);

/* ---------- Studio tab: lighting & camera ---------- */

/** Studio lamp + rays: the Studio inspector tab. */
export const StudioIcon = () => (
  <Glyph>
    <circle cx="10" cy="10" r="3.2" />
    <path d="M10 3v2" />
    <path d="M10 15v2" />
    <path d="M3 10h2" />
    <path d="M15 10h2" />
    <path d="m5.1 5.1 1.4 1.4" />
    <path d="m13.5 13.5 1.4 1.4" />
    <path d="m14.9 5.1-1.4 1.4" />
    <path d="m6.5 13.5-1.4 1.4" />
  </Glyph>
);

/** Sun: directional light and Light sub-tab. */
export const SunIcon = () => (
  <Glyph>
    <circle cx="10" cy="10" r="3.5" />
    <path d="M10 2.8v1.8" />
    <path d="M10 15.4v1.8" />
    <path d="M2.8 10h1.8" />
    <path d="M15.4 10h1.8" />
    <path d="m4.9 4.9 1.3 1.3" />
    <path d="m13.8 13.8 1.3 1.3" />
    <path d="m15.1 4.9-1.3 1.3" />
    <path d="m6.2 13.8-1.3 1.3" />
  </Glyph>
);

/** Camera body + lens: Camera sub-tab and shot controls. */
export const CameraIcon = () => (
  <Glyph>
    <path d="M3.2 7.2a1.6 1.6 0 0 1 1.6-1.6h2l1.2-1.8h4l1.2 1.8h2a1.6 1.6 0 0 1 1.6 1.6v7.6a1.6 1.6 0 0 1-1.6 1.6H4.8a1.6 1.6 0 0 1-1.6-1.6z" />
    <circle cx="10" cy="11" r="2.7" />
  </Glyph>
);

/** Light wand / sparkle: Drag-to-Light CTA. */
export const WandLightIcon = () => (
  <Glyph>
    <path d="m4 16 8.2-8.2" />
    <path d="M13.5 3.2v2.6" />
    <path d="M12.2 4.5h2.6" />
    <path d="M16.4 8.2v2" />
    <path d="M15.4 9.2h2" />
    <path d="M9.8 4.4v1.8" />
    <path d="M8.9 5.3h1.8" />
  </Glyph>
);

/** Reticle / target: Tap-to-Focus CTA. */
export const TargetFocusIcon = () => (
  <Glyph>
    <circle cx="10" cy="10" r="5.5" />
    <circle cx="10" cy="10" r="1.6" />
    <path d="M10 2.5v2" />
    <path d="M10 15.5v2" />
    <path d="M2.5 10h2" />
    <path d="M15.5 10h2" />
  </Glyph>
);

/** Bookmark ribbon: saved camera views. */
export const BookmarkIcon = () => (
  <Glyph>
    <path d="M5.5 3.6h9a1 1 0 0 1 1 1v12.2L10 13.5l-5.5 3.3V4.6a1 1 0 0 1 1-1z" />
  </Glyph>
);

/** Isometric cube frame: Orthographic projection. */
export const OrthoIcon = () => (
  <Glyph>
    <path d="m10 3 6 3.5v7L10 17l-6-3.5v-7z" />
    <path d="m4 6.5 6 3.5 6-3.5" />
    <path d="M10 10v7" />
  </Glyph>
);

/* ---------- Phase 5 Look: styling, export & confirmation ---------- */

/** Painter's palette with a sparkle: the Look sub-tab and its style presets. */
export const LookIcon = () => (
  <Glyph>
    <path d="M10 3.2a6.8 6.8 0 1 0 0 13.6 1.9 1.9 0 0 0 1.5-3.1 1.7 1.7 0 0 1 1.3-2.8h1.6a2.4 2.4 0 0 0 2.4-2.4A6.6 6.6 0 0 0 10 3.2z" />
    <circle cx="6.7" cy="8.2" r="0.9" />
    <circle cx="9.7" cy="6.4" r="0.9" />
    <circle cx="13.1" cy="7.6" r="0.9" />
  </Glyph>
);

/** Framed photo with a down arrow: save the shot as a PNG. */
export const ExportPngIcon = () => (
  <Glyph>
    <path d="M3.4 5.8a1.8 1.8 0 0 1 1.8-1.8h9.6a1.8 1.8 0 0 1 1.8 1.8v8.4a1.8 1.8 0 0 1-1.8 1.8H5.2a1.8 1.8 0 0 1-1.8-1.8z" />
    <path d="m4.4 12.6 2.7-3 2.1 2.3 1.8-2 2.6 3.2" />
    <circle cx="11.9" cy="7.4" r="1.1" />
    <path d="M10 12.4v4.8" />
    <path d="m8 15.4 2 2 2-2" />
  </Glyph>
);

/** A crisp tick: confirms a saved preset or a completed export. */
export const CheckIcon = () => (
  <Glyph>
    <path d="m4.6 10.4 3.4 3.4 7.4-7.6" />
  </Glyph>
);

/* ---------- Phase 6 Save & Export: projects, layers, transfers ---------- */

/** Folder holding a small 2×2 grid: the Projects browser. */
export const ProjectsIcon = () => (
  <Glyph>
    <path d="M3.2 6.1a1.5 1.5 0 0 1 1.5-1.5h3l1.4 1.7h6.2a1.5 1.5 0 0 1 1.5 1.5v6.6a1.5 1.5 0 0 1-1.5 1.5H4.7a1.5 1.5 0 0 1-1.5-1.5z" />
    <rect x="6.2" y="9.4" width="3" height="3" rx=".7" />
    <rect x="10.8" y="9.4" width="3" height="3" rx=".7" />
  </Glyph>
);

/** Stacked layers with an upward share arrow: open the layered Export dialog. */
export const ExportLayersIcon = () => (
  <Glyph>
    <path d="m10 3.1 5.8 3-5.8 3-5.8-3z" />
    <path d="m4.2 9.1 5.8 3 5.8-3" />
    <path d="M10 13.2v4.6" />
    <path d="m7.8 15.4 2.2-2.2 2.2 2.2" />
  </Glyph>
);

/** Downward arrow into a tray: download a file. */
export const DownloadIcon = () => (
  <Glyph>
    <path d="M10 3.4v8.2" />
    <path d="m6.9 8.5 3.1 3.1 3.1-3.1" />
    <path d="M3.6 13.4v1.9a1.4 1.4 0 0 0 1.4 1.4h10a1.4 1.4 0 0 0 1.4-1.4v-1.9" />
  </Glyph>
);

/** Upward arrow from a tray: upload a file. */
export const UploadIcon = () => (
  <Glyph>
    <path d="M10 11.6V3.4" />
    <path d="m6.9 6.5 3.1-3.1 3.1 3.1" />
    <path d="M3.6 13.4v1.9a1.4 1.4 0 0 0 1.4 1.4h10a1.4 1.4 0 0 0 1.4-1.4v-1.9" />
  </Glyph>
);

/** Crisp × : dismiss a dialog or panel. */
export const CloseIcon = () => (
  <Glyph>
    <path d="m5.4 5.4 9.2 9.2" />
    <path d="m14.6 5.4-9.2 9.2" />
  </Glyph>
);

/* ---------- Phase 7 Import & Auto-Rig: model import, rigging, weight painting ---------- */

/** A 3D box with an arrow pointing in: import a custom model. */
export const ImportModelIcon = () => (
  <Glyph>
    <path d="m4.2 6.5 5.8-3.1 5.8 3.1v7L10 16.6l-5.8-3.2z" />
    <path d="m4.2 6.5 5.8 3.1 5.8-3.1" />
    <path d="M10 9.6v3.4" />
    <path d="m8.6 11 1.4 1.4 1.4-1.4" />
  </Glyph>
);

/** Stick figure with joint pins: auto-rig a model. */
export const AutoRigIcon = () => (
  <Glyph>
    <circle cx="10" cy="3.9" r="1.7" />
    <path d="M10 5.6v5.4" />
    <path d="M6.6 8.1 10 6.2l3.4 1.9" />
    <path d="m7.2 16.4 2.8-5.4 2.8 5.4" />
    <circle cx="10" cy="11" r="1.1" />
  </Glyph>
);

/** Artist's paint brush: weight painting. */
export const WeightBrushIcon = () => (
  <Glyph>
    <path d="m14.6 3.5 1.9 1.9-7.8 7.8-2.6.7.7-2.6z" />
    <path d="M12.4 5.7 14.3 7.6" />
    <path d="M6.1 13.9c-1.5.1-2.5 1.1-2.6 2.6 1.5-.1 2.5-1.1 2.6-2.6z" />
  </Glyph>
);

/* ---------- Phase 8 Polish: settings, help, theme, shortcuts, welcome ---------- */

/** Eight-tooth precision cog with a hub: open Settings. */
export const SettingsIcon = () => (
  <Glyph strokeWidth={1.6}>
    <path d="M15.69 8.10 L18.10 8.72 L18.10 11.28 L15.69 11.90 L15.37 12.68 L16.63 14.82 L14.82 16.63 L12.68 15.37 L11.90 15.69 L11.28 18.10 L8.72 18.10 L8.10 15.69 L7.32 15.37 L5.18 16.63 L3.37 14.82 L4.63 12.68 L4.31 11.90 L1.90 11.28 L1.90 8.72 L4.31 8.10 L4.63 7.32 L3.37 5.18 L5.18 3.37 L7.32 4.63 L8.10 4.31 L8.72 1.90 L11.28 1.90 L11.90 4.31 L12.68 4.63 L14.82 3.37 L16.63 5.18 L15.37 7.32 Z" />
    <circle cx="10" cy="10" r="2.75" />
  </Glyph>
);

/** Lightning bolt: the Work (fast) preview toggle. */
export const IconWorkFast = () => (
  <Glyph>
    <path d="M11 2.5 4.5 11h5l-1 6.5L15.5 9h-5l.5-6.5z" />
  </Glyph>
);

/** Right-sidebar panel toggle with a divider: open or close the inspect drawer. */
export const IconInspectDrawer = () => (
  <Glyph>
    <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
    <path d="M12.5 3.5v13" />
  </Glyph>
);

/** Circled question mark: open Help. */
export const HelpIcon = () => (
  <Glyph>
    <circle cx="10" cy="10" r="7.2" />
    <path d="M7.9 7.9a2.2 2.2 0 0 1 4.3.7c0 1.5-2.2 1.8-2.2 3.3" />
    <path d="M10 14.4h.01" />
  </Glyph>
);

/** Crescent moon: switch to the dark appearance. */
export const MoonIcon = () => (
  <Glyph>
    <path d="M16.2 12.6A6.6 6.6 0 0 1 7.4 3.8a6.9 6.9 0 1 0 8.8 8.8z" />
  </Glyph>
);

/** Display screen on a stand: follow the system appearance. */
export const MonitorIcon = () => (
  <Glyph>
    <rect x="2.9" y="3.9" width="14.2" height="9.4" rx="1.8" />
    <path d="M10 13.3v2.8" />
    <path d="M7 16.1h6" />
  </Glyph>
);

/** Keyboard with key caps: the shortcuts list. */
export const KeyboardIcon = () => (
  <Glyph>
    <rect x="2.6" y="5.4" width="14.8" height="9.2" rx="2" />
    <path d="M5.2 8.3h.01" />
    <path d="M7.9 8.3h.01" />
    <path d="M10.6 8.3h.01" />
    <path d="M13.3 8.3h.01" />
    <path d="M5.2 11h.01" />
    <path d="M7.9 11h4.2" />
    <path d="M14.8 11h.01" />
    <path d="M7 13.6h6" />
  </Glyph>
);

/** Pointing hand: the Touch & Pencil guide. */
export const TouchIcon = () => (
  <Glyph>
    <path d="M8.2 10.2V4.6a1.6 1.6 0 0 1 3.2 0v4.4" />
    <path d="M11.4 9V7.6a1.5 1.5 0 0 1 3 0v2.2" />
    <path d="M14.4 9.9a1.5 1.5 0 0 1 2.9.4v2.6a5.4 5.4 0 0 1-5.4 5.4h-1.3a4.6 4.6 0 0 1-3.4-1.5l-2.9-3.4a1.5 1.5 0 0 1 2.3-1.9l1.6 1.8" />
  </Glyph>
);

/** Three sparkles: the welcome tour. */
export const SparklesIcon = () => (
  <Glyph>
    <path d="M8.4 3.2 9.5 6.4 12.7 7.5 9.5 8.6 8.4 11.8 7.3 8.6 4.1 7.5 7.3 6.4z" />
    <path d="M14.6 9.6 15.3 11.6 17.3 12.3 15.3 13 14.6 15 13.9 13 11.9 12.3 13.9 11.6z" />
    <path d="M5.1 14.2 5.6 15.7 7.1 16.2 5.6 16.7 5.1 18.2 4.6 16.7 3.1 16.2 4.6 15.7z" />
  </Glyph>
);

/* ---------- Phase 12 Context-First Inspector icons ---------- */

/** Standing figure silhouette: Selected tab when a character is active. */
export const FigureIcon = () => (
  <Glyph>
    <circle cx="10" cy="4.2" r="2" />
    <path d="M6.4 9.2c1.1-.8 2.3-1.2 3.6-1.2s2.5.4 3.6 1.2" />
    <path d="M10 8v4.6" />
    <path d="m7.3 17 2.7-4.4 2.7 4.4" />
  </Glyph>
);

/** Crisp isometric studio cube: Selected tab when a prop is active. */
export const PropCubeIcon = () => (
  <Glyph>
    <path d="m10 3 6 3.3v7.4L10 17l-6-3.3V6.3z" />
    <path d="m4 6.3 6 3.3 6-3.3" />
    <path d="M10 9.6V17" />
  </Glyph>
);

/** Three horizontal adjustment sliders: Shape / proportions controls. */
export const SlidersIcon = () => (
  <Glyph>
    <path d="M3.5 5.5h3" />
    <path d="M10.1 5.5h6.4" />
    <circle cx="8.3" cy="5.5" r="1.8" />
    <path d="M3.5 10h6.4" />
    <path d="M13.5 10h3" />
    <circle cx="11.7" cy="10" r="1.8" />
    <path d="M3.5 14.5h2" />
    <path d="M9.1 14.5h7.4" />
    <circle cx="7.3" cy="14.5" r="1.8" />
  </Glyph>
);

/** Minimalist wardrobe hanger with subtle sparkle: Style (Hair / Clothes / Wearables). */
export const SparkleWardrobeIcon = () => (
  <Glyph>
    <path d="M10 6.8a1.6 1.6 0 1 0-1.6-1.6" />
    <path d="M10 6.8 3.6 12.2a1.1 1.1 0 0 0 .7 1.9h11.4a1.1 1.1 0 0 0 .7-1.9z" />
    <path d="M15.4 3.4v2.4" />
    <path d="M14.2 4.6h2.4" />
  </Glyph>
);

/** Four-way move arrows: Transform / Move sub-tab. */
export const MoveArrowsIcon = () => (
  <Glyph>
    <path d="M10 3.2v13.6" />
    <path d="M3.2 10h13.6" />
    <path d="m7.8 5.4 2.2-2.2 2.2 2.2" />
    <path d="m7.8 14.6 2.2 2.2 2.2-2.2" />
    <path d="m5.4 7.8-2.2 2.2 2.2 2.2" />
    <path d="m14.6 7.8 2.2 2.2-2.2 2.2" />
  </Glyph>
);

/** Stacked layers: Scene → Layers outliner. */
export const LayersIcon = () => (
  <Glyph>
    <path d="m10 3.2 6.2 3.2-6.2 3.2-6.2-3.2z" />
    <path d="m3.8 10 6.2 3.2 6.2-3.2" />
    <path d="m3.8 13.4 6.2 3.2 6.2-3.2" />
  </Glyph>
);

/** Circled plus: Scene → Add objects. */
export const PlusCircleIcon = () => (
  <Glyph>
    <circle cx="10" cy="10" r="6.8" />
    <path d="M10 6.8v6.4" />
    <path d="M6.8 10h6.4" />
  </Glyph>
);

/** Studio cyclorama backdrop & horizon: Scene → Stage. */
export const BackdropStageIcon = () => (
  <Glyph>
    <path d="M3.6 14.6V6.2a2 2 0 0 1 2-2h8.8a2 2 0 0 1 2 2v8.4" />
    <path d="M2.8 15.8h14.4" />
    <path d="M6.4 12.2c1.2-1 2.4-1.5 3.6-1.5s2.4.5 3.6 1.5" />
  </Glyph>
);

