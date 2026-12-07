import { describe, it, expect, vi } from 'vitest';
import { restoreActiveProject } from '../main/startup-project';

describe('restoreActiveProject', () => {
  it('reopens a saved project that is still a project, and leaves the setting alone', async () => {
    const forget = vi.fn();
    expect(await restoreActiveProject('/p/demo', async () => true, forget)).toBe('/p/demo');
    expect(forget).not.toHaveBeenCalled();
  });
  it('forgets a saved path that is no longer a project, and clears it from the settings', async () => {
    const forget = vi.fn();
    expect(await restoreActiveProject('/p/gone', async () => false, forget)).toBeNull();
    expect(forget).toHaveBeenCalledTimes(1);
  });
  it('treats a check that throws as not a project', async () => {
    const forget = vi.fn();
    expect(await restoreActiveProject('/p/x', async () => { throw new Error('EACCES'); }, forget)).toBeNull();
    expect(forget).toHaveBeenCalledTimes(1);
  });
  it('does nothing when nothing was saved', async () => {
    const forget = vi.fn();
    const check = vi.fn(async () => true);
    expect(await restoreActiveProject('', check, forget)).toBeNull();
    expect(await restoreActiveProject(undefined, check, forget)).toBeNull();
    expect(check).not.toHaveBeenCalled();
    expect(forget).not.toHaveBeenCalled();
  });
});
