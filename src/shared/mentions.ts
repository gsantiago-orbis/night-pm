/**
 * Autocomplete for `@mentions` while typing. Pure functions (no DOM), so they can be tested on their own;
 * the text box that uses them is src/renderer/components/Tasks/MentionTextarea.tsx.
 */
import { findMentions, recipientKey } from './inbox';

/** The longest name worth matching while typing, so a stray `@` far back does not keep the list open. */
const MAX_QUERY = 40;

export interface MentionQuery {
  /** Index of the `@` in the text. */
  start: number;
  /** What was typed after the `@`, up to the caret. May contain spaces (`@Hanat Sa`). */
  query: string;
}

/**
 * The mention being typed at `caret`, or null. The `@` must start the text or follow something that is not a
 * word character (so `ana@contoso.com` is not a mention), and the text after it must stay on one line.
 */
export function mentionAt(text: string, caret: number): MentionQuery | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  const prev = at > 0 ? before[at - 1] : '';
  if (prev && /[\w@]/u.test(prev)) return null;
  const query = before.slice(at + 1);
  if (query.length > MAX_QUERY || /[\n\r@]/.test(query) || /\s\s/.test(query) || /^\s/.test(query)) return null;
  return { start: at, query };
}

/**
 * People whose name fits what was typed, best first: the name starts with it, then one of its words does,
 * then it appears anywhere. Each person once (by recipientKey). An empty query lists everyone, by name.
 */
export function suggestPeople(people: string[], query: string, limit = 8): string[] {
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const p of people) {
    const name = p.trim();
    const key = recipientKey(name);
    if (!name || !key || seen.has(key)) continue;
    seen.add(key);
    unique.push(name);
  }
  const rank = (name: string): number => {
    const n = name.toLowerCase();
    if (!q) return 0;
    if (n.startsWith(q)) return 0;
    if (n.split(/[\s._@-]+/).some((w) => w.startsWith(q))) return 1;
    return n.includes(q) ? 2 : -1;
  };
  return unique
    .map((name) => ({ name, r: rank(name) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((x) => x.name);
}

/** Replace the `@query` being typed with `@Name ` and return the new text and where the caret goes. */
export function applyMention(text: string, mention: MentionQuery, caret: number, name: string): { text: string; caret: number } {
  const insert = `@${name} `;
  const after = text.slice(caret).replace(/^ /, '');
  return { text: text.slice(0, mention.start) + insert + after, caret: mention.start + insert.length };
}

export interface TextPart {
  text: string;
  /** Set when this part is an @mention: the name as written. */
  mention?: string;
}

/**
 * Split text into plain parts and @mentions, using the same matching as the inbox (known names with spaces
 * first, then handles), so what is highlighted is exactly who gets told.
 */
export function splitMentions(text: string, roster: string[]): TextPart[] {
  const names = findMentions(text, roster);
  if (names.length === 0) return [{ text }];
  const sorted = [...names].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(^|[^\\w@])@(${sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-]|@\\w)`, 'giu');
  const parts: TextPart[] = [];
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = m.index + m[1].length;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: `@${m[2]}`, mention: m[2] });
    last = start + 1 + m[2].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
