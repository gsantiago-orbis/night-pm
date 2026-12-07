import { describe, expect, it } from 'vitest';
import { HIDDEN_FLAG, loginItemOptions, quitWhenWindowsClosed, startedHidden } from '../main/background';

describe('running in the background', () => {
  it('registers a hidden login item only when switched on', () => {
    expect(loginItemOptions(true)).toEqual({ openAtLogin: true, openAsHidden: true, args: [HIDDEN_FLAG] });
    expect(loginItemOptions(false)).toEqual({ openAtLogin: false, openAsHidden: false, args: [] });
  });
  it('starts hidden when launched by the login item, and never otherwise', () => {
    expect(startedHidden(['app', HIDDEN_FLAG], false)).toBe(true);
    expect(startedHidden(['app'], true)).toBe(true);
    expect(startedHidden(['app'], false)).toBe(false);
  });
  it('closing the last window quits on Windows and Linux unless it runs in the background; macOS never quits', () => {
    expect(quitWhenWindowsClosed('win32', false)).toBe(true);
    expect(quitWhenWindowsClosed('linux', false)).toBe(true);
    expect(quitWhenWindowsClosed('win32', true)).toBe(false);
    expect(quitWhenWindowsClosed('linux', true)).toBe(false);
    expect(quitWhenWindowsClosed('darwin', false)).toBe(false);
    expect(quitWhenWindowsClosed('darwin', true)).toBe(false);
  });
});
