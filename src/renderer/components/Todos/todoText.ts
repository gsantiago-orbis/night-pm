/** Matches the 2-line clamp used by the collapsed preview. */
export const COLLAPSED_LINES = 2;
/** Roughly two lines of text-xs in a narrow list column; erring low only shows a harmless extra toggle. */
export const COLLAPSED_CHARS = 120;

/**
 * Deterministic overflow check (no DOM measurement, so it is stable in tests, SSR and while hidden):
 * long if the text has more lines than the clamp or is longer than about two wrapped lines.
 */
export function isLongDescription(text: string | undefined): boolean {
  const t = (text ?? '').trim();
  if (!t) return false;
  return t.split('\n').length > COLLAPSED_LINES || t.length > COLLAPSED_CHARS;
}
