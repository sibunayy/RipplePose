import { useScene } from '../store/sceneStore';
import { CustomCharacter } from './CustomCharacter';
import { Mannequin } from './Mannequin';

/** Dispatches between the built-in parametric Mannequin and an imported CustomCharacter. */
export function CharacterFigure({ objectId }: { objectId: string }) {
  const hasCustomAsset = useScene((s) => {
    const o = s.doc.objects[objectId];
    return o?.kind === 'character' && Boolean(o.customAsset);
  });

  return hasCustomAsset ? <CustomCharacter objectId={objectId} /> : <Mannequin objectId={objectId} />;
}
