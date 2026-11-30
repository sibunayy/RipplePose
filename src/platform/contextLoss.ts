/** How long a lost WebGL context gets to come back before the app offers a reload. */
export const CONTEXT_RESTORE_TIMEOUT_MS = 3000;

/**
 * Watches a canvas for WebGL context loss. On loss it calls `preventDefault()` (otherwise the
 * browser never restores the context), then `onLost`. `onRestored` follows a restore; `onStuck`
 * fires when none arrives within CONTEXT_RESTORE_TIMEOUT_MS. Returns a function that stops it.
 *
 * A restore ends the watch: the caller replaces the canvas (see retireRestoredRenderer), and a
 * loss it forces on the old one while retiring it must not read as a new loss.
 */
export function watchContextLoss(
  canvas: HTMLCanvasElement,
  onLost: () => void,
  onRestored: () => void,
  onStuck?: () => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const lost = (e: Event) => {
    e.preventDefault();
    clear();
    if (onStuck) timer = setTimeout(onStuck, CONTEXT_RESTORE_TIMEOUT_MS);
    onLost();
  };
  const stop = () => {
    clear();
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
  };
  const restored = () => {
    stop();
    onRestored();
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  return stop;
}

/** The part of three's WebGLRenderer the helpers below use. */
export interface ContextOwner {
  getContext(): { isContextLost(): boolean };
  forceContextLoss(): void;
}

/**
 * Makes `renderer.forceContextLoss()` skip a context that is already lost. R3F calls it whenever a
 * canvas unmounts, and losing a lost context is an INVALID_OPERATION ("context already lost").
 */
export function guardContextLoss<T extends ContextOwner>(renderer: T): T {
  const force = renderer.forceContextLoss.bind(renderer);
  renderer.forceContextLoss = () => {
    if (!renderer.getContext().isContextLost()) force();
  };
  return renderer;
}

/**
 * Retires a renderer whose context has just been restored, before its canvas is replaced.
 *
 * Everything it uploaded died with the lost context, yet its buffers, VAOs and textures still hold
 * those handles, and disposing them (unmount cleanups) would delete them on the restored context:
 * "INVALID_OPERATION: delete: object does not belong to this context". On a lost context the same
 * deletes are silent no-ops, so the old context is lost again, for good, first.
 */
export function retireRestoredRenderer(renderer: ContextOwner): void {
  if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
}
