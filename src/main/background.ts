/**
 * Reminders only work while the app is running. "Keep running in the background" makes that true after a
 * restart (start at login, hidden) and after the window is closed (Windows and Linux keep the app in the
 * tray; macOS keeps it in the dock as usual).
 */

export const HIDDEN_FLAG = '--hidden';

/** Settings for `app.setLoginItemSettings`. */
export function loginItemOptions(enabled: boolean): { openAtLogin: boolean; openAsHidden: boolean; args: string[] } {
  return { openAtLogin: enabled, openAsHidden: enabled, args: enabled ? [HIDDEN_FLAG] : [] };
}

/**
 * True when the app was started by its login item and should not pop a window in the user's face.
 * Windows passes the flag; macOS only says it was opened at login, which counts only while the setting is on.
 */
export function startedHidden(argv: readonly string[], openedAtLoginInBackground: boolean): boolean {
  return openedAtLoginInBackground || argv.includes(HIDDEN_FLAG);
}

/** Whether closing the last window should quit. macOS never does; elsewhere only when not running in the background. */
export function quitWhenWindowsClosed(platform: string, runInBackground: boolean): boolean {
  return platform !== 'darwin' && !runInBackground;
}
