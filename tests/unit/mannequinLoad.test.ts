import { afterEach, describe, expect, it, vi } from 'vitest';
import { MANNEQUIN_LOAD_ERROR, loadRigManifest } from '../../src/character/mannequinAsset';
import { useNotice } from '../../src/ui/notify';

describe('loadRigManifest', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useNotice.getState().dismiss();
  });

  it('does not cache a failure: the next call fetches again', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('nope', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ bones: {} }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadRigManifest()).rejects.toThrow('HTTP 503');
    // A genuine failure is logged and shown to the artist.
    expect(err).toHaveBeenCalled();
    expect(useNotice.getState().message).toBe(MANNEQUIN_LOAD_ERROR);

    await Promise.resolve(); // let the cache reset run
    await expect(loadRigManifest()).resolves.toEqual({ bones: {} });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Success is cached.
    await loadRigManifest();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
