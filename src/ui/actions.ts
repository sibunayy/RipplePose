import { useScene } from '../store/sceneStore';
import { getViewportBridge } from '../viewport/viewportBridge';

/** Shared by the tool rail, bottom toolbar and keyboard shortcuts. */
export const frameCharacter = (): boolean => getViewportBridge()?.frame() ?? false;
export const undo = () => useScene.getState().undo();
export const redo = () => useScene.getState().redo();

const isApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
/** Shortcut hint for tooltips, e.g. mod('Z') → "⌘Z" or "Ctrl+Z". */
export const mod = (key: string, shift = false) =>
  isApple ? `${shift ? '⇧' : ''}⌘${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`;
