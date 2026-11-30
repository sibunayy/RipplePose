import { beforeEach, describe, expect, it } from 'vitest';
import { pickNotice } from '../../src/ui/Notice';
import { notify, useNotice } from '../../src/ui/notify';

const shown = () => pickNotice(useNotice.getState());

describe('update notice', () => {
  beforeEach(() => useNotice.setState({ message: undefined, action: undefined, sticky: false, update: undefined }));

  it('survives later notices and returns after they go', () => {
    useNotice.getState().showUpdate('New version available — Reload', { label: 'Reload', run: () => {} });
    expect(shown()?.message).toContain('New version available');
    notify('Saving is unavailable in this browser mode.');
    expect(shown()?.message).toContain('Saving is unavailable');
    expect(useNotice.getState().update).toBeDefined();
    useNotice.getState().dismiss();
    const s = shown()!;
    expect(s.message).toContain('New version available');
    expect(s.action?.label).toBe('Reload');
    expect(s.sticky).toBe(true);
  });

  it('is gone once dismissed', () => {
    useNotice.getState().showUpdate('New version available — Reload', { label: 'Reload', run: () => {} });
    useNotice.getState().dismissUpdate();
    expect(shown()).toBeNull();
  });
});
