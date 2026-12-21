import { BrowserWindow, ipcMain } from 'electron';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { recipientKey, sortInbox, type InboxItem } from '../../shared/inbox';
import { parseIdentities, type TaskScope } from '../../shared/tasks';
import type { TaskDirs } from '../tasks/task-store';
import { inboxRootFor, listInbox, markArchived, markRead, markUnread, newDeviceId, sweepTmp, unarchive } from './inbox-store';

/**
 * IPC for the inbox. The inbox lives next to the tasks (`<project>/.inbox`, `<team folder>/.inbox`), so
 * mentions written on a teammate's computer arrive through the same synced folder as the task change itself.
 */

export interface InboxListResponse {
  items: InboxItem[];
  /** False when "My name" is empty in Settings: then there is no inbox to show. */
  hasIdentity: boolean;
}

const ref = z.object({ id: z.string().regex(/^[0-9a-f]{32}$/), scope: z.enum(['project', 'team']), recipient: z.string().max(200) }).strict();
const refs = z.array(ref).max(1000);

function rootsOf(dirs: TaskDirs): Array<{ scope: TaskScope; root: string }> {
  const out: Array<{ scope: TaskScope; root: string }> = [];
  if (dirs.project) out.push({ scope: 'project', root: inboxRootFor(dirs.project, 'project') });
  if (dirs.team) out.push({ scope: 'team', root: inboxRootFor(dirs.team, 'team') });
  return out;
}

/** This device's id for read markers, kept in the app's own data folder (never in a synced one). */
export function loadDeviceId(userDataDir: string): string {
  const file = path.join(userDataDir, 'inbox-device-id');
  try {
    const id = fs.readFileSync(file, 'utf-8').trim();
    if (/^[a-z0-9-]{1,64}$/.test(id)) return id;
  } catch {
    // first run
  }
  const id = newDeviceId();
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(file, id, { encoding: 'utf-8', flag: 'wx' });
    return id;
  } catch {
    // Another instance wrote it first: use that one.
    try {
      const other = fs.readFileSync(file, 'utf-8').trim();
      if (/^[a-z0-9-]{1,64}$/.test(other)) return other;
    } catch {
      // fall through
    }
    return id;
  }
}

const listeners = new Set<() => void>();

/** Called (in the main process) whenever an inbox may have changed. Returns an unsubscribe function. */
export function onInboxChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function broadcastInbox() {
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('inbox:changed');
  for (const l of listeners) l();
}

/** The user's inbox per folder (project and team), or null when there is no name or no folder yet. */
export async function listMyInboxByRoot(dirs: TaskDirs, me: string): Promise<Array<{ root: string; items: InboxItem[] }> | null> {
  const ids = parseIdentities(me ?? '');
  const roots = rootsOf(dirs);
  if (ids.length === 0 || roots.length === 0) return null;
  ensureWatchers(dirs, ids);
  return Promise.all(roots.map(async ({ root }) => ({ root, items: await listInbox(root, ids).catch(() => [] as InboxItem[]) })));
}

/** The user's whole inbox, from the project and the team folder. */
export async function listMyInbox(dirs: TaskDirs, me: string): Promise<InboxItem[]> {
  const ids = parseIdentities(me ?? '');
  if (ids.length === 0) return [];
  ensureWatchers(dirs, ids);
  const lists = await Promise.all(rootsOf(dirs).map(({ root }) => listInbox(root, ids).catch(() => [] as InboxItem[])));
  return sortInbox(lists.flat());
}

const watchers = new Map<string, fs.FSWatcher>();
let debounce: ReturnType<typeof setTimeout> | null = null;

/** Watch the user's own items/ and read/ folders, so events arriving through sync show up without a reload. */
function ensureWatchers(dirs: TaskDirs, identities: string[]) {
  const wanted = new Set<string>();
  for (const { root } of rootsOf(dirs)) {
    for (const id of identities) {
      const key = recipientKey(id);
      if (!key) continue;
      wanted.add(path.join(root, key, 'items'));
      wanted.add(path.join(root, key, 'read'));
    }
  }
  for (const [dir, watcher] of watchers) {
    if (!wanted.has(dir)) {
      watcher.close();
      watchers.delete(dir);
    }
  }
  for (const dir of wanted) {
    if (watchers.has(dir)) continue;
    try {
      const watcher = fs.watch(dir, () => {
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(broadcastInbox, 300);
      });
      watcher.on('error', () => {
        watcher.close();
        watchers.delete(dir);
      });
      watchers.set(dir, watcher);
    } catch {
      // Not created yet (nothing delivered); watched on a later list once it exists.
    }
  }
}

export function registerInboxIpc(getDirs: () => TaskDirs, getMe: () => string, device: () => string) {
  const identities = () => parseIdentities(getMe() ?? '');

  ipcMain.handle('inbox:list', async (): Promise<InboxListResponse> => {
    if (identities().length === 0) return { items: [], hasIdentity: false };
    return { items: await listMyInbox(getDirs(), getMe()), hasIdentity: true };
  });

  async function forEachRef(raw: unknown, act: (root: string, recipient: string, ids: string[]) => Promise<unknown>) {
    const parsed = refs.safeParse(raw);
    if (!parsed.success) return { ok: false as const, error: 'Invalid request.' };
    const dirs = getDirs();
    const mine = new Set(identities().map(recipientKey));
    const groups = new Map<string, { root: string; recipient: string; ids: string[] }>();
    for (const r of parsed.data) {
      // Only the user's own inbox can be marked, whatever the renderer sends.
      if (!mine.has(recipientKey(r.recipient))) continue;
      const tasksDir = r.scope === 'team' ? dirs.team : dirs.project;
      if (!tasksDir) continue;
      const root = inboxRootFor(tasksDir, r.scope);
      const k = `${root}\u0000${recipientKey(r.recipient)}`;
      const g = groups.get(k) ?? { root, recipient: r.recipient, ids: [] };
      g.ids.push(r.id);
      groups.set(k, g);
    }
    try {
      for (const g of groups.values()) await act(g.root, g.recipient, g.ids);
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : 'Could not update the inbox.' };
    }
    broadcastInbox();
    return { ok: true as const };
  }

  ipcMain.handle('inbox:markRead', (_event, raw: unknown) => forEachRef(raw, (root, recipient, ids) => markRead(root, recipient, ids, device())));
  ipcMain.handle('inbox:markUnread', (_event, raw: unknown) => forEachRef(raw, (root, recipient, ids) => markUnread(root, recipient, ids)));
  ipcMain.handle('inbox:archive', (_event, raw: unknown) => forEachRef(raw, (root, recipient, ids) => markArchived(root, recipient, ids, device())));
  ipcMain.handle('inbox:unarchive', (_event, raw: unknown) => forEachRef(raw, (root, recipient, ids) => unarchive(root, recipient, ids)));

  // Clear files abandoned in tmp/ at start and then every few hours.
  const sweep = () => {
    for (const { root } of rootsOf(getDirs())) void fsp.access(root).then(() => sweepTmp(root), () => 0).catch(() => 0);
  };
  setTimeout(sweep, 30_000);
  setInterval(sweep, 6 * 60 * 60 * 1000).unref?.();
}
