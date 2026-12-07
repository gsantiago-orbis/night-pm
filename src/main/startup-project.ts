/**
 * The project to reopen at launch. A saved selection that is no longer a project (the folder was
 * deleted or moved, or its project file is gone) is forgotten: the app opens with no project and
 * the stale path is cleared from the settings so it is not re-checked on every launch.
 */
export async function restoreActiveProject(
  saved: string | undefined,
  isProject: (dir: string) => Promise<boolean>,
  forget: () => void,
): Promise<string | null> {
  if (!saved) return null;
  if (await isProject(saved).catch(() => false)) return saved;
  forget();
  return null;
}
