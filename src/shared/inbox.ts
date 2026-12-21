/**
 * The inbox: who was @mentioned, and which links were added to whose tasks.
 * Pure data and pure functions only (no Node or DOM APIs), shared by the main process and the renderer.
 *
 * Storage lives in src/main/inbox/inbox-store.ts; see docs/ARCHITECTURE.md ("Inbox") for why it is one
 * immutable file per event and never a shared list.
 */
import { memberKey, type Task, type TaskLink, type TaskScope } from './tasks';

/**
 * - mention: someone wrote @you in a comment or the notes;
 * - assigned: a task was assigned to you;
 * - comment: someone commented on a task assigned to you or created by you (without @mentioning you);
 * - link: a link was added to a task assigned to you.
 */
export type InboxKind = 'mention' | 'assigned' | 'comment' | 'link';

export const INBOX_KINDS: readonly InboxKind[] = ['mention', 'assigned', 'comment', 'link'];

/** One event for one person, as written to `.inbox/<recipient>/items/<id>.json`. Never changed after delivery. */
export interface InboxEvent {
  /** Format version of the file. */
  v: 1;
  /** Deterministic: the same event delivered twice (two devices, a retry) is the same file. */
  id: string;
  kind: InboxKind;
  /** Display name of the person this is for, as written in the task (assignee or mention). */
  recipient: string;
  /** Who caused it: a comment's author, the user who saved, or the agent whose proposal was applied. Empty if unknown. */
  by: string;
  /** When it happened (the comment time or the save time), ISO 8601. */
  at: string;
  taskId: string;
  taskTitle: string;
  taskFile: string;
  scope: TaskScope;
  /** Where the text was: `comment` or `notes`. Absent for links and assignments. */
  where?: 'comment' | 'notes';
  /** A short piece of the text: around the mention, or the start of the comment. */
  excerpt?: string;
  /** The `at` of the comment, so the app can open the task at that comment. */
  commentAt?: string;
  /** The link that was added. Absent for mentions. */
  link?: TaskLink;
}

/** What the inbox shows: an event plus whether any of this person's devices has marked it read or archived it. */
export interface InboxItem extends InboxEvent {
  read: boolean;
  archived: boolean;
}

/** An event before it has an id (the main process hashes the fields to make one). */
export type InboxDraft = Omit<InboxEvent, 'v' | 'id'>;

/** Folder name for a person: `Hanat Samatar` -> `hanat-samatar`, `ana@contoso.com` -> `ana-contoso-com`. Empty if nothing usable is left. */
export function recipientKey(name: string): string {
  return memberKey(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

const EXCERPT = 160;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * People mentioned in `text`, as `@Name`. A name may have spaces (`@Hanat Samatar`), so known names from
 * `roster` are matched first, longest first, case-insensitive, and must end at a word boundary
 * (`@Ana` does not match inside `@Anabel`). Anything else that looks like `@handle` or `@user@host` is kept
 * as written. An `@` inside a word (an e-mail address in the text) is not a mention, nor is one in `code`.
 * Returns display names, each once, in the order they first appear.
 */
export function findMentions(text: string, roster: string[]): string[] {
  const names = [...new Set(roster.map((r) => r.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const prose = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const found: Array<{ at: number; name: string }> = [];
  const taken: Array<[number, number]> = [];
  const free = (from: number, to: number) => taken.every(([a, b]) => to <= a || from >= b);
  for (const name of names) {
    const re = new RegExp(`(^|[^\\w@])@${escapeRe(name)}(?![\\w-]|@\\w)`, 'giu');
    for (let m = re.exec(prose); m; m = re.exec(prose)) {
      const start = m.index + m[1].length;
      const end = start + 1 + name.length;
      if (!free(start, end)) continue;
      taken.push([start, end]);
      found.push({ at: start, name });
    }
  }
  const handle = /(^|[^\w@])@([\w][\w.-]*(?:@[\w-]+(?:\.[\w-]+)+)?)/gu;
  for (let m = handle.exec(prose); m; m = handle.exec(prose)) {
    const start = m.index + m[1].length;
    const raw = m[2].replace(/[.-]+$/, '');
    if (!raw || !free(start, start + 1 + raw.length)) continue;
    found.push({ at: start, name: raw });
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of found.sort((a, b) => a.at - b.at)) {
    const key = recipientKey(f.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(f.name);
  }
  return out;
}

/** The text around the first mention of `name`, on one line, at most ~160 characters. */
export function excerptAround(text: string, name: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = name ? flat.toLowerCase().indexOf(`@${name.toLowerCase()}`) : 0;
  if (flat.length <= EXCERPT) return flat;
  const start = Math.max(0, (at < 0 ? 0 : at) - 50);
  const piece = flat.slice(start, start + EXCERPT);
  return `${start > 0 ? '…' : ''}${piece}${start + EXCERPT < flat.length ? '…' : ''}`;
}

/** Everyone the board knows by name: assignees and comment authors, plus extra names (the user's own). */
export function rosterOf(tasks: Task[], extra: string[] = []): string[] {
  const names = new Map<string, string>();
  const add = (n: string) => {
    const key = recipientKey(n);
    if (key && !names.has(key)) names.set(key, n.trim());
  };
  for (const t of tasks) {
    add(t.assignee);
    add(t.createdBy);
    for (const c of t.comments) add(c.by);
  }
  extra.forEach(add);
  return [...names.values()];
}

const same = (a: string, b: string) => !!recipientKey(a) && recipientKey(a) === recipientKey(b);

/**
 * The inbox events one change to a task causes:
 * - a mention for each person `@named` in a new comment, or newly `@named` in the notes;
 * - an assignment for the new assignee, when a task is created for someone or handed to someone else;
 * - a comment event for the task's assignee and its creator for each new comment that does not @mention them;
 * - a link event for the task's assignee for each link that was not on the task before.
 * Nobody is told about their own action (`actor`, or a comment's own author), and nobody gets two events
 * for the same comment.
 */
export function inboxEventsFor(before: Task | null, after: Task, opts: { roster: string[]; actor: string; at: string }): InboxDraft[] {
  const base = { taskId: after.id, taskTitle: after.title, taskFile: after.file, scope: after.scope };
  const out: InboxDraft[] = [];
  const seen = new Set<string>();
  const push = (d: InboxDraft, dedupe: string) => {
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    out.push(d);
  };

  const owner = after.assignee.trim();
  if (owner && !same(owner, opts.actor) && (!before || !same(before.assignee, owner))) {
    push({ ...base, kind: 'assigned', recipient: owner, by: opts.actor, at: opts.at }, `a|${recipientKey(owner)}`);
  }

  const newComments = after.comments.slice(before?.comments.length ?? 0);
  for (const c of newComments) {
    const by = c.by || opts.actor;
    const at = c.at || opts.at;
    const mentioned = new Set<string>();
    for (const name of findMentions(c.text, opts.roster)) {
      mentioned.add(recipientKey(name));
      if (same(name, by)) continue;
      push({ ...base, kind: 'mention', recipient: name, by, at, where: 'comment', excerpt: excerptAround(c.text, name), commentAt: c.at }, `m|${recipientKey(name)}|${c.at}|${c.text}`);
    }
    for (const who of [after.assignee, after.createdBy]) {
      const name = who.trim();
      if (!name || same(name, by) || mentioned.has(recipientKey(name))) continue;
      push({ ...base, kind: 'comment', recipient: name, by, at, where: 'comment', excerpt: excerptAround(c.text, ''), commentAt: c.at }, `c|${recipientKey(name)}|${c.at}|${c.text}`);
    }
  }

  const earlier = new Set(findMentions(before?.body ?? '', opts.roster).map(recipientKey));
  for (const name of findMentions(after.body, opts.roster)) {
    if (earlier.has(recipientKey(name)) || same(name, opts.actor)) continue;
    push({ ...base, kind: 'mention', recipient: name, by: opts.actor, at: opts.at, where: 'notes', excerpt: excerptAround(after.body, name) }, `n|${recipientKey(name)}`);
  }

  if (owner && !same(owner, opts.actor)) {
    const had = new Set((before?.links ?? []).map((l) => l.url.trim()));
    for (const link of after.links) {
      if (had.has(link.url.trim())) continue;
      push({ ...base, kind: 'link', recipient: owner, by: opts.actor, at: opts.at, link: link.title ? { url: link.url, title: link.title } : { url: link.url } }, `l|${link.url}`);
    }
  }
  return out;
}

/**
 * A readable name for whoever caused an event. People stay as written; an agent connection such as
 * `local-agent-mode-falcon-pm (via mcp-remote 0.19.0)` becomes `Agent (falcon-pm)`.
 */
export function displayActor(by: string): string {
  const name = by.replace(/\s*\(via [^)]*\)\s*$/i, '').trim();
  if (!name) return 'Someone';
  const local = /^local-agent-mode-(.+)$/i.exec(name);
  if (local) return `Agent (${local[1]})`;
  const known: Record<string, string> = { 'claude-code': 'Claude Code', claude: 'Claude', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', agent: 'Agent' };
  return known[name.toLowerCase()] ?? name;
}

/** Newest first; unread before read when the times are equal. */
export function sortInbox(items: InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) => b.at.localeCompare(a.at) || Number(a.read) - Number(b.read) || a.id.localeCompare(b.id));
}

/** One line saying what an item is, for the inbox list and notifications. */
export function describeItem(item: InboxEvent): string {
  const who = displayActor(item.by);
  switch (item.kind) {
    case 'assigned': return `${who} assigned you a task`;
    case 'comment': return `${who} commented on your task`;
    case 'link': return `${who} added a link to your task`;
    default: return `${who} mentioned you in ${item.where === 'notes' ? 'the notes' : 'a comment'}`;
  }
}

/** Title and body of one desktop notification for items that just arrived. */
export function describeNewInboxItems(items: InboxEvent[]): { title: string; body: string } {
  if (items.length === 1) {
    const i = items[0];
    return { title: describeItem(i), body: i.excerpt ? `${i.taskTitle}: ${i.excerpt}` : i.taskTitle };
  }
  const lines = items.slice(0, 3).map((i) => `${describeItem(i)}: ${i.taskTitle}`);
  return { title: `${items.length} new in your inbox`, body: [...lines, ...(items.length > 3 ? [`and ${items.length - 3} more`] : [])].join('\n') };
}
