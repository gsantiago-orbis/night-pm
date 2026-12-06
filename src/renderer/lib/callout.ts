/** GitHub-style alert markers: `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`. */
export const CALLOUT_MARKER = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\n?/i;

export type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

/** The callout kind a blockquote's leading text declares, or null for an ordinary quote. */
export function parseCalloutKind(text: string): CalloutKind | null {
  const match = CALLOUT_MARKER.exec(text);
  return match ? (match[1].toLowerCase() as CalloutKind) : null;
}
