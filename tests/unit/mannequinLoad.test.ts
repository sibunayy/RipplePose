import { afterEach, describe, expect, it, vi } from 'vitest';
import { useNotice } from '../../src/ui/notify';

const loadMakeHuman = vi.fn();
vi.mock('../../src/makehuman/client', () => ({ loadMakeHuman: () => loadMakeHuman() }));

describe('loadMannequin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useNotice.getState().dismiss();
  });

  it('does not cache a failure: the next call starts the engine again', async () => {
    const { MANNEQUIN_LOAD_ERROR, loadMannequin } = await import('../../src/character/mannequinAsset');
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const engine = { initMs: 1 };
    loadMakeHuman.mockRejectedValueOnce(new Error('HTTP 503')).mockResolvedValueOnce(engine);

    await expect(loadMannequin()).rejects.toThrow('HTTP 503');
    // A genuine failure is logged and shown to the artist.
    expect(err).toHaveBeenCalled();
    expect(useNotice.getState().message).toBe(MANNEQUIN_LOAD_ERROR);

    await Promise.resolve(); // let the cache reset run
    await expect(loadMannequin()).resolves.toBe(engine);
    expect(loadMakeHuman).toHaveBeenCalledTimes(2);
    // Success is cached.
    await loadMannequin();
    expect(loadMakeHuman).toHaveBeenCalledTimes(2);
  });
});
