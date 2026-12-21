import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { INBOX_KINDS, recipientKey, sortInbox, type InboxDraft, type InboxEvent, type InboxItem } from '../../shared/inbox';
import type { TaskScope } from '../../shared/tasks';
import { withRetry } from '../tasks/task-store';

/**
 * The inbox on disk. Several people (through a synced SharePoint or OneDrive folder) and several processes
 * (the app, MCP calls) read and write it at the same time, so it follows the Maildir rules: nobody ever
 * writes a file that someone else writes, and nobody ever reads a file that is still being written.
 *
 *   <project>/.inbox/                     (or <team folder>/.inbox/)
 *     <recipient>/                        one folder per person, `recipientKey` of their name
 *       tmp/<id>.<device>.<pid>.<rand>    being written; never read; removed after a day if abandoned
 *       items/<id>.json                   one event; complete the moment it appears; never changed again
 *       read/<id>~<device>                empty marker: this device marked the event read
 *       archived/<id>~<device>            empty marker: this device archived the event (it also counts as read)
 *
 * - Delivery writes and flushes a unique file in tmp/, then renames it into items/. A rename within one
 *   folder tree is atomic, so a reader sees no file or the whole file, never part of one.
 * - An event's id is a hash of its content, and the file holds nothing else (no delivery time, no device),
 *   so two devices delivering the same event write byte-identical files under the same name: there is
 *   nothing for a sync client to turn into a "conflicted copy", and a retry is harmless.
 * - Two different events, even in the same millisecond, are two different files. There is no shared list
 *   to append to, no counter, and no lock, so there is nothing to race on.
 * - Read state is one empty file per event per device, created with O_EXCL. Each device only ever creates
 *   its own markers, and "read" means any device has one. Marking unread deletes the markers.
 */

const ID = /^[0-9a-f]{32}$/;
const ITEM = /^([0-9a-f]{32})\.json$/;
const MARKER = /^([0-9a-f]{32})~[a-z0-9-]{1,64}$/;
const DEVICE = /^[a-z0-9-]{1,64}$/;
/** Files left in tmp/ by a crash or a sync client are removed once they are this old. */
const TMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A single event file is small; anything larger is not ours and is skipped. */
const MAX_EVENT_BYTES = 64 * 1024;

/** `<project>/.inbox` for project tasks (`dir` is `<project>/tasks`), `<team folder>/.inbox` for team tasks. */
export function inboxRootFor(tasksDir: string, scope: TaskScope): string {
  return path.join(scope === 'team' ? tasksDir : path.dirname(tasksDir), '.inbox');
}

/** Same field order every time, so equal events serialize to equal bytes on every device. */
function canonical(event: InboxEvent): string {
  const ordered: InboxEvent = {
    v: 1,
    id: event.id,
    kind: event.kind,
    recipient: event.recipient,
    by: event.by,
    at: event.at,
    taskId: event.taskId,
    taskTitle: event.taskTitle,
    taskFile: event.taskFile,
    scope: event.scope,
    ...(event.where ? { where: event.where } : {}),
    ...(event.excerpt !== undefined ? { excerpt: event.excerpt } : {}),
    ...(event.commentAt ? { commentAt: event.commentAt } : {}),
    ...(event.link ? { link: event.link.title ? { url: event.link.url, title: event.link.title } : { url: event.link.url } } : {}),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** The id says what happened, to whom, on which task, when, and with which words or link. */
export function eventId(d: InboxDraft): string {
  const parts = [d.kind, recipientKey(d.recipient), d.scope, d.taskId, d.at, d.by, d.where ?? '', d.excerpt ?? '', d.link?.url ?? '', d.commentAt ?? ''];
  return createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 32);
}

export interface DeliverResult {
  id: string;
  /** False when the event was already there (delivered before, maybe by another device). */
  created: boolean;
}

const exists = async (p: string) => fs.access(p).then(() => true, () => false);

/** Write one event into its recipient's inbox. Safe to call any number of times, from any number of places at once. */
export async function deliver(root: string, draft: InboxDraft, device: string): Promise<DeliverResult> {
  const key = recipientKey(draft.recipient);
  if (!key) throw new Error(`"${draft.recipient}" is not a usable recipient name.`);
  if (!DEVICE.test(device)) throw new Error('Invalid device id.');
  const id = eventId(draft);
  const box = path.join(root, key);
  const target = path.join(box, 'items', `${id}.json`);
  if (await exists(target)) return { id, created: false };
  await fs.mkdir(path.join(box, 'tmp'), { recursive: true });
  await fs.mkdir(path.join(box, 'items'), { recursive: true });
  const temp = path.join(box, 'tmp', `${id}.${device}.${process.pid}.${randomBytes(6).toString('hex')}`);
  const handle = await fs.open(temp, 'wx');
  try {
    await handle.writeFile(canonical({ ...draft, v: 1, id }), 'utf-8');
    // On disk before it becomes visible, so a crash cannot publish an empty or partial event.
    await handle.sync();
  } catch (err) {
    await handle.close().catch(() => undefined);
    await fs.rm(temp, { force: true });
    throw err;
  }
  await handle.close();
  try {
    // If another writer got there first, its file has the same bytes; replacing it changes nothing.
    await withRetry(() => fs.rename(temp, target));
  } catch (err) {
    await fs.rm(temp, { force: true });
    if (await exists(target)) return { id, created: false };
    throw err;
  }
  return { id, created: true };
}

/** Deliver many events, never letting one failure stop the others. Returns how many were new, every delivered event, and the errors. */
export async function deliverAll(root: string, drafts: InboxDraft[], device: string): Promise<{ created: number; delivered: Array<{ id: string; draft: InboxDraft }>; errors: string[] }> {
  let created = 0;
  const delivered: Array<{ id: string; draft: InboxDraft }> = [];
  const errors: string[] = [];
  for (const d of drafts) {
    try {
      const r = await deliver(root, d, device);
      if (r.created) created++;
      delivered.push({ id: r.id, draft: d });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  return { created, delivered, errors };
}

function parseEvent(raw: string, id: string, key: string): InboxEvent | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const e = data as Partial<InboxEvent> | null;
  const str = (v: unknown) => typeof v === 'string';
  if (!e || e.v !== 1 || e.id !== id || !INBOX_KINDS.includes(e.kind as InboxEvent['kind'])) return null;
  if (!str(e.recipient) || recipientKey(e.recipient as string) !== key || !str(e.by) || !str(e.at) || !str(e.taskId) || !str(e.taskTitle) || !str(e.taskFile)) return null;
  if (e.scope !== 'project' && e.scope !== 'team') return null;
  if (e.kind === 'link' && (!e.link || !str(e.link.url))) return null;
  return e as InboxEvent;
}

async function names(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

/**
 * Everything in the inboxes of `identities` (a person can go by a name and an e-mail), newest first.
 * Reading never writes and never waits: files in tmp/ are ignored, and a file that is not a valid event
 * (a sync client's "conflicted copy", something hand-edited) is skipped rather than failing the list.
 */
export async function listInbox(root: string, identities: string[]): Promise<InboxItem[]> {
  const keys = [...new Set(identities.map(recipientKey).filter(Boolean))];
  const items: InboxItem[] = [];
  for (const key of keys) {
    const box = path.join(root, key);
    const markers = async (dir: string) => new Set((await names(path.join(box, dir))).map((n) => MARKER.exec(n)?.[1]).filter((id): id is string => !!id));
    const read = await markers('read');
    const archived = await markers('archived');
    for (const name of await names(path.join(box, 'items'))) {
      const id = ITEM.exec(name)?.[1];
      if (!id) continue;
      let raw: string;
      try {
        const file = path.join(box, 'items', name);
        if ((await fs.stat(file)).size > MAX_EVENT_BYTES) continue;
        raw = await fs.readFile(file, 'utf-8');
      } catch {
        continue; // removed or still arriving through sync; the next list picks it up
      }
      const event = parseEvent(raw, id, key);
      if (event) items.push({ ...event, read: read.has(id) || archived.has(id), archived: archived.has(id) });
    }
  }
  return sortInbox(items);
}

/** Mark events read on this device. Creates one empty marker each; already marked is fine. */
export async function markRead(root: string, identity: string, ids: string[], device: string): Promise<number> {
  return mark(root, identity, ids, device, 'read');
}

/** Archive events on this device: they leave the inbox list (and count as read). Undo with unarchive. */
export async function markArchived(root: string, identity: string, ids: string[], device: string): Promise<number> {
  await mark(root, identity, ids, device, 'read');
  return mark(root, identity, ids, device, 'archived');
}

/** Bring archived events back, on every device. */
export async function unarchive(root: string, identity: string, ids: string[]): Promise<void> {
  await clear(root, identity, ids, 'archived');
}

async function mark(root: string, identity: string, ids: string[], device: string, kind: 'read' | 'archived'): Promise<number> {
  const key = recipientKey(identity);
  if (!key || !DEVICE.test(device)) return 0;
  const dir = path.join(root, key, kind);
  await fs.mkdir(dir, { recursive: true });
  let marked = 0;
  for (const id of ids) {
    if (!ID.test(id)) continue;
    try {
      await fs.writeFile(path.join(dir, `${id}~${device}`), '', { flag: 'wx' });
      marked++;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  return marked;
}

/** Mark events unread everywhere: remove every device's marker for them. A marker already gone is fine. */
export async function markUnread(root: string, identity: string, ids: string[]): Promise<void> {
  await clear(root, identity, ids, 'read');
}

async function clear(root: string, identity: string, ids: string[], kind: 'read' | 'archived'): Promise<void> {
  const key = recipientKey(identity);
  if (!key) return;
  const wanted = new Set(ids.filter((id) => ID.test(id)));
  const dir = path.join(root, key, kind);
  for (const name of await names(dir)) {
    const id = MARKER.exec(name)?.[1];
    if (id && wanted.has(id)) await withRetry(() => fs.rm(path.join(dir, name), { force: true }));
  }
}

/** Remove files abandoned in tmp/ (a crash between write and rename). Fresh ones may still be in flight and are left alone. */
export async function sweepTmp(root: string, now = Date.now()): Promise<number> {
  let removed = 0;
  for (const key of await names(root)) {
    if (key.startsWith('.')) continue;
    const dir = path.join(root, key, 'tmp');
    for (const name of await names(dir)) {
      const file = path.join(dir, name);
      try {
        if (now - (await fs.stat(file)).mtimeMs < TMP_MAX_AGE_MS) continue;
        await fs.rm(file, { force: true });
        removed++;
      } catch {
        // Gone already, or locked by a sync client: try again next time.
      }
    }
  }
  return removed;
}

/** A device id for read markers: lowercase letters, digits and dashes. */
export function newDeviceId(): string {
  return randomBytes(8).toString('hex');
}
