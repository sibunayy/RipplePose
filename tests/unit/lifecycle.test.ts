import { afterEach, describe, expect, it, vi } from 'vitest';
import { UNLOAD_GRACE_MS, isAbortLike, quietOnUnload, setPageUnloading } from '../../src/lifecycle';

const settled = async (p: Promise<unknown>) => {
  let done = false;
  p.then(
    () => (done = true),
    () => (done = true),
  );
  await vi.advanceTimersByTimeAsync(UNLOAD_GRACE_MS + 50);
  return done;
};

describe('quietOnUnload', () => {
  afterEach(() => {
    setPageUnloading(false);
    vi.useRealTimers();
  });

  it('passes values through', async () => {
    await expect(quietOnUnload(Promise.resolve(3), () => {})).resolves.toBe(3);
  });

  it('reports and rethrows a genuine failure', async () => {
    const onFailure = vi.fn();
    const err = new Error('HTTP 500');
    await expect(quietOnUnload(Promise.reject(err), onFailure)).rejects.toBe(err);
    expect(onFailure).toHaveBeenCalledWith(err);
  });

  it('a failure while the page unloads never settles and reports nothing', async () => {
    vi.useFakeTimers();
    setPageUnloading(true);
    const onFailure = vi.fn();
    const p = quietOnUnload(Promise.reject(new TypeError('Load failed')), onFailure);
    expect(await settled(p)).toBe(false);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('an abort that arrives just before the unload events is still benign', async () => {
    vi.useFakeTimers();
    const onFailure = vi.fn();
    const p = quietOnUnload(Promise.reject(new TypeError('Load failed')), onFailure);
    setTimeout(() => setPageUnloading(true), 10); // pagehide lands during the grace period
    expect(await settled(p)).toBe(false);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('an abort with no unload is a real failure', async () => {
    vi.useFakeTimers();
    const onFailure = vi.fn();
    const p = quietOnUnload(Promise.reject(new TypeError('Failed to fetch')), onFailure);
    p.catch(() => {});
    expect(await settled(p)).toBe(true);
    expect(onFailure).toHaveBeenCalledOnce();
  });

  it('recognises each engine’s abort wording', () => {
    expect(isAbortLike(new TypeError('Load failed'))).toBe(true);
    expect(isAbortLike(new TypeError('Failed to fetch'))).toBe(true);
    expect(isAbortLike(new DOMException('The operation was aborted.', 'AbortError'))).toBe(true);
    expect(isAbortLike(new Error('HTTP 404'))).toBe(false);
  });
});
