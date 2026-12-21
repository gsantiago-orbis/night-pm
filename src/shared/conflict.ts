import type { Task, TaskComment, TaskLink, TaskScope } from './tasks';

/**
 * Sync tools (SharePoint, OneDrive) keep both copies when two people edit the same
 * file at once, leaving two task files with the same id. These helpers show what differs
 * and build one task from the user's choices.
 */

export type ConflictKey =
  | 'title' | 'status' | 'assignee' | 'createdBy' | 'priority' | 'due' | 'remind' | 'repeat' | 'parent'
  | 'tags' | 'blockedBy' | 'links' | 'body' | 'comments';

export type FieldKind = 'scalar' | 'list' | 'text';

export const CONFLICT_FIELDS: ReadonlyArray<{ key: ConflictKey; label: string; kind: FieldKind }> = [
  { key: 'title', label: 'Title', kind: 'scalar' },
  { key: 'status', label: 'Status', kind: 'scalar' },
  { key: 'assignee', label: 'Assignee', kind: 'scalar' },
  { key: 'createdBy', label: 'Created by', kind: 'scalar' },
  { key: 'priority', label: 'Priority', kind: 'scalar' },
  { key: 'due', label: 'Due date', kind: 'scalar' },
  { key: 'remind', label: 'Reminder', kind: 'scalar' },
  { key: 'repeat', label: 'Repeats', kind: 'scalar' },
  { key: 'parent', label: 'Subtask of', kind: 'scalar' },
  { key: 'tags', label: 'Tags', kind: 'list' },
  { key: 'blockedBy', label: 'Waits for', kind: 'list' },
  { key: 'links', label: 'Links', kind: 'list' },
  { key: 'comments', label: 'Comments', kind: 'list' },
  { key: 'body', label: 'Notes', kind: 'text' },
];

/** Which version to take for a field: A (the kept file), B (the duplicate), or both (lists only). */
export type Pick = 'a' | 'b' | 'both';
export type Picks = Partial<Record<ConflictKey, Pick>>;

export interface FieldDiff {
  key: ConflictKey;
  label: string;
  kind: FieldKind;
  a: string;
  b: string;
}

/** The two files that share one id. A is the file the app shows today; B is the copy the sync tool left. */
export interface TaskConflict {
  scope: TaskScope;
  id: string;
  a: Task;
  b: Task;
}

const linkLine = (l: TaskLink) => (l.title ? `${l.title} (${l.url})` : l.url);
const commentLine = (c: TaskComment) => `${c.by || 'someone'} ${c.at.slice(0, 16).replace('T', ' ')}: ${c.text}`;

/** The text shown for one field. Lists are one entry per line, in a stable order so equal sets compare equal. */
export function fieldText(task: Task, key: ConflictKey): string {
  switch (key) {
    case 'tags': return [...task.tags].sort().join('\n');
    case 'blockedBy': return [...task.blockedBy].sort().join('\n');
    case 'links': return task.links.map(linkLine).sort().join('\n');
    case 'comments': return task.comments.map(commentLine).sort().join('\n');
    case 'body': return task.body.trim();
    default: return String(task[key] ?? '');
  }
}

/** Only the fields whose values differ. An empty result means the two files say the same thing. */
export function diffVersions(a: Task, b: Task): FieldDiff[] {
  return CONFLICT_FIELDS.flatMap((f) => {
    const [x, y] = [fieldText(a, f.key), fieldText(b, f.key)];
    return x === y ? [] : [{ ...f, a: x, b: y }];
  });
}

/** Default choices: lists keep everything from both; anything else comes from the version edited last. */
export function suggestPicks(a: Task, b: Task): Record<ConflictKey, Pick> {
  const newer: Pick = b.updated > a.updated ? 'b' : 'a';
  return Object.fromEntries(CONFLICT_FIELDS.map((f) => [f.key, f.kind === 'list' ? 'both' : newer])) as Record<ConflictKey, Pick>;
}

const union = <T,>(x: T[], y: T[], key: (v: T) => string): T[] => {
  const seen = new Set<string>();
  return [...x, ...y].filter((v) => {
    const k = key(v);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/**
 * One task from the two versions. Fields not mentioned in `picks` follow `suggestPicks`; "both" on a
 * single-value field falls back to the newer version. The result keeps A's file name and id.
 */
export function mergeVersions(a: Task, b: Task, picks: Picks, now: string): Task {
  const chosen = { ...suggestPicks(a, b), ...picks };
  const from = (key: ConflictKey, kind: FieldKind): Pick => {
    const p = chosen[key];
    return p === 'both' && kind !== 'list' ? suggestPicks(a, b)[key] : p;
  };
  const merged: Task = { ...a };
  for (const f of CONFLICT_FIELDS) {
    const p = from(f.key, f.kind);
    if (f.kind === 'list') {
      if (f.key === 'tags') merged.tags = p === 'a' ? a.tags : p === 'b' ? b.tags : union(a.tags, b.tags, (t) => t);
      else if (f.key === 'blockedBy') merged.blockedBy = p === 'a' ? a.blockedBy : p === 'b' ? b.blockedBy : union(a.blockedBy, b.blockedBy, (t) => t);
      else if (f.key === 'links') merged.links = p === 'a' ? a.links : p === 'b' ? b.links : union(a.links, b.links, (l) => l.url);
      else merged.comments = (p === 'a' ? a.comments : p === 'b' ? b.comments : union(a.comments, b.comments, (c) => `${c.at}|${c.by}|${c.text}`)).slice().sort((x, y) => x.at.localeCompare(y.at));
    } else {
      const src = p === 'b' ? b : a;
      (merged as unknown as Record<string, unknown>)[f.key] = src[f.key];
    }
  }
  const statusSource = from('status', 'scalar') === 'b' ? b : a;
  merged.created = [a.created, b.created].filter(Boolean).sort()[0] ?? a.created;
  merged.rank = a.rank ?? b.rank;
  merged.extra = { ...b.extra, ...a.extra };
  merged.updated = now;
  merged.completed = merged.status === 'done' ? statusSource.completed || a.completed || b.completed || now : '';
  return merged;
}
