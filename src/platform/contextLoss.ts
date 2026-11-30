/** How long a lost WebGL context gets to come back before the app offers a reload. */
export const CONTEXT_RESTORE_TIMEOUT_MS = 3000;

/**
 * Watches a canvas for WebGL context loss. On loss it calls `preventDefault()` (otherwise the
 * browser never restores the context), then `onLost`. `onRestored` follows a restore; `onStuck`
 * fires when none arrives within CONTEXT_RESTORE_TIMEOUT_MS. Returns a function that stops it.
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
  const restored = () => {
    clear();
    onRestored();
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  return () => {
    clear();
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
  };
}
