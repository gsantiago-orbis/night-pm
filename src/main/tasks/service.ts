import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type {
  ApplyResult,
  CommitOutcome,
  Proposal,
  Task,
  TaskChange,
  TaskLink,
  TaskProblem,
  TaskScope,
} from '../../shared/tasks';
import { serializeTask, validateTaskInput, type TaskInput } from './task-file';
import {
  dirFor,
  hashContent,
  listTasksIn,
  newTaskFileName,
  newTaskId,
  readRaw,
  replaceFile,
  taskPath,
  writeNewFile,
  type TaskDirs,
} from './task-store';

/**
 * Task operations with one rule at the centre: an agent can only *propose*.
 *
 * `propose*` never touches the disk. A proposal is applied by `apply`, which
 * is reachable only from the app's own UI (IPC), never from an MCP tool.
 * Applying re-reads the file and refuses if it changed since the proposal
 * (SharePoint sync, a teammate, the user), and a delete additionally needs an
 * explicit confirmation flag that the UI sets only after a second prompt.
 */

const PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING = 200;
const BODY_PREVIEW = 4000;

export interface ServiceDeps {
  /** Move a file to the Trash so a deletion can be undone. */
  trash: (filePath: string) => Promise<void>;
  /** Commit one file with a short subject and an optional body; never throws. */
  commit: (filePath: string, subject: string, body?: string) => Promise<CommitOutcome>;
  now: () => Date;
}

/** What the app keeps about a proposal; the renderer only ever sees the `Proposal` part. */
interface Stored {
  proposal: Proposal;
  dir: string;
  baseHash: string | null;
  before: Task | null;
  after: Task | null;
}

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

export interface TaskPatch extends TaskInput {
  addLinks?: TaskLink[];
  removeLinks?: string[];
  appendBody?: string;
}

export interface Located {
  task: Task;
  dir: string;
  raw: string;
}

const text = (value: string) => value.trim() || '(none)';
const linkLine = (l: TaskLink) => (l.title ? `${l.title} <${l.url}>` : l.url);

export function diffTasks(before: Task | null, after: Task | null): TaskChange[] {
  const changes: TaskChange[] = [];
  const add = (field: string, from: string, to: string) => {
    if (from !== to) changes.push({ field, from, to });
  };
  const clip = (s: string) => (s.length > BODY_PREVIEW ? `${s.slice(0, BODY_PREVIEW)}…` : s);
  const a = before;
  const b = after;
  add('Title', a?.title ?? '', b?.title ?? '');
  add('Status', a?.status ?? '', b?.status ?? '');
  add('Assignee', a?.assignee ?? '', b?.assignee ?? '');
  add('Due', a?.due ?? '', b?.due ?? '');
  add('Priority', a?.priority ?? '', b?.priority ?? '');
  add('Tags', (a?.tags ?? []).join(', '), (b?.tags ?? []).join(', '));
  add('Links', (a?.links ?? []).map(linkLine).join('\n'), (b?.links ?? []).map(linkLine).join('\n'));
  add('Notes', clip(a?.body ?? ''), clip(b?.body ?? ''));
  return changes;
}

export class TaskService {
  private readonly pending = new Map<string, Stored>();
  private readonly events = new EventEmitter();

  constructor(private readonly deps: ServiceDeps) {}

  /** Called whenever the set of pending proposals changes. Returns an unsubscribe function. */
  onProposalsChanged(listener: () => void): () => void {
    this.events.on('changed', listener);
    return () => this.events.off('changed', listener);
  }

  private changed() {
    this.events.emit('changed');
  }

  // ── reading ─────────────────────────────────────────────

  async list(dirs: TaskDirs): Promise<{ tasks: Task[]; problems: TaskProblem[] }> {
    const [project, team] = await Promise.all([
      dirs.project ? listTasksIn(dirs.project, 'project') : { tasks: [], problems: [] },
      dirs.team ? listTasksIn(dirs.team, 'team') : { tasks: [], problems: [] },
    ]);
    return { tasks: [...project.tasks, ...team.tasks], problems: [...project.problems, ...team.problems] };
  }

  async locate(dirs: TaskDirs, id: string, scope?: TaskScope): Promise<Result<{ found: Located }>> {
    const scopes: TaskScope[] = scope ? [scope] : ['project', 'team'];
    const hits: Located[] = [];
    for (const s of scopes) {
      const dir = dirFor(dirs, s);
      if (!dir) continue;
      const task = (await listTasksIn(dir, s)).tasks.find((t) => t.id === id);
      if (!task) continue;
      const raw = await readRaw(taskPath(dir, task.file));
      if (raw !== null) hits.push({ task, dir, raw });
    }
    if (hits.length === 0) return fail(`No task with id "${id}".`);
    if (hits.length > 1) return fail(`Task id "${id}" exists in both the project and the team folder. Pass scope.`);
    return { ok: true, found: hits[0] };
  }

  // ── proposing (never writes) ────────────────────────────

  private stamp = () => this.deps.now().toISOString();

  private register(stored: Omit<Stored, 'proposal'> & { proposal: Omit<Proposal, 'id' | 'createdAt' | 'expiresAt'> }): Proposal {
    this.sweep();
    if (this.pending.size >= MAX_PENDING) throw new Error(`There are already ${MAX_PENDING} proposals waiting. Apply or reject some first.`);
    const now = this.deps.now();
    const proposal: Proposal = {
      ...stored.proposal,
      id: `p-${randomUUID().slice(0, 8)}`,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + PROPOSAL_TTL_MS).toISOString(),
    };
    this.pending.set(proposal.id, { ...stored, proposal });
    this.changed();
    return proposal;
  }

  async proposeCreate(dirs: TaskDirs, scope: TaskScope, input: TaskInput, proposedBy: string): Promise<Result<{ proposal: Proposal }>> {
    const dir = dirFor(dirs, scope);
    if (!dir) return fail(scope === 'team' ? 'No team task folder is configured. Set one in Settings.' : 'No project is open.');
    if (!input.title?.trim()) return fail('A title is required.');
    const invalid = validateTaskInput(input);
    if (invalid) return fail(invalid);
    const task = buildTask(scope, input, this.stamp());
    const id = task.id;
    const changes = diffTasks(null, task);
    return this.wrap(() =>
      this.register({
        dir,
        baseHash: null,
        before: null,
        after: task,
        proposal: { kind: 'create', scope, taskId: id, file: task.file, title: task.title, summary: `Create task "${task.title}"`, changes, proposedBy },
      }),
    );
  }

  async proposeUpdate(dirs: TaskDirs, id: string, scope: TaskScope | undefined, patch: TaskPatch, proposedBy: string): Promise<Result<{ proposal: Proposal }>> {
    const located = await this.locate(dirs, id, scope);
    if (!located.ok) return located;
    const { task: before, dir, raw } = located.found;
    const invalid = validateTaskInput({ ...patch, links: [...(patch.links ?? []), ...(patch.addLinks ?? [])] });
    if (invalid) return fail(invalid);
    const after = applyPatch(before, patch, this.stamp());
    const changes = diffTasks(before, after);
    if (changes.length === 0) return fail('No changes: the task already has these values.');
    return this.wrap(() =>
      this.register({
        dir,
        baseHash: hashContent(raw),
        before,
        after,
        proposal: { kind: 'update', scope: before.scope, taskId: id, file: before.file, title: after.title, summary: `Update "${before.title}": ${changes.map((c) => c.field.toLowerCase()).join(', ')}`, changes, proposedBy },
      }),
    );
  }

  async proposeDelete(dirs: TaskDirs, id: string, scope: TaskScope | undefined, proposedBy: string): Promise<Result<{ proposal: Proposal }>> {
    const located = await this.locate(dirs, id, scope);
    if (!located.ok) return located;
    const { task: before, dir, raw } = located.found;
    return this.wrap(() =>
      this.register({
        dir,
        baseHash: hashContent(raw),
        before,
        after: null,
        proposal: { kind: 'delete', scope: before.scope, taskId: id, file: before.file, title: before.title, summary: `Delete task "${before.title}"`, changes: diffTasks(before, null), proposedBy },
      }),
    );
  }

  private wrap(make: () => Proposal): Result<{ proposal: Proposal }> {
    try {
      return { ok: true, proposal: make() };
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Could not create the proposal.');
    }
  }

  // ── proposals as seen by the UI ─────────────────────────

  private sweep() {
    const now = this.deps.now().getTime();
    let removed = false;
    for (const [id, s] of this.pending) {
      if (Date.parse(s.proposal.expiresAt) <= now) {
        this.pending.delete(id);
        removed = true;
      }
    }
    if (removed) this.changed();
  }

  listProposals(): Proposal[] {
    this.sweep();
    return [...this.pending.values()].map((s) => s.proposal).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  reject(proposalId: string): boolean {
    const removed = this.pending.delete(proposalId);
    if (removed) this.changed();
    return removed;
  }

  /**
   * Write an approved proposal. `confirmDelete` must be exactly `true` for a
   * delete; the UI sets it only after the user confirms a second time.
   */
  async apply(proposalId: string, opts: { confirmDelete?: boolean } = {}): Promise<ApplyResult> {
    this.sweep();
    const stored = this.pending.get(proposalId);
    if (!stored) return { ok: false, error: 'This proposal no longer exists. It may have expired or been handled already.' };
    const { proposal, dir, baseHash, after } = stored;
    if (proposal.kind === 'delete' && opts.confirmDelete !== true) return { ok: false, error: 'Deleting a task needs an explicit confirmation.' };

    let target: string;
    try {
      target = taskPath(dir, proposal.file);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid task file.' };
    }

    try {
      if (proposal.kind === 'create') {
        if (!after) return { ok: false, error: 'Proposal is missing its content.' };
        try {
          await writeNewFile(target, serializeTask({ ...after, updated: this.stamp() }));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'EEXIST') return this.stale(proposalId, `A file named ${proposal.file} already exists.`);
          throw err;
        }
      } else {
        const current = await readRaw(target);
        if (current === null) return this.stale(proposalId, 'The task file no longer exists.');
        if (hashContent(current) !== baseHash) return this.stale(proposalId, 'The task changed on disk after this was proposed.');
        if (proposal.kind === 'update') {
          if (!after) return { ok: false, error: 'Proposal is missing its content.' };
          await replaceFile(target, serializeTask({ ...after, updated: this.stamp() }));
        } else {
          await this.deps.trash(target);
        }
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not write the task file.' };
    }

    this.pending.delete(proposalId);
    this.changed();
    const message = commitMessage(proposal);
    const commit = await this.deps.commit(target, message.subject, message.body);
    return { ok: true, taskId: proposal.taskId ?? undefined, commit };
  }

  /** A proposal that can no longer be applied safely is dropped; the agent has to propose again from the current file. */
  private stale(proposalId: string, why: string): ApplyResult {
    this.pending.delete(proposalId);
    this.changed();
    return { ok: false, error: `${why} Nothing was written. Ask the agent to propose the change again.` };
  }

  // ── the user's own edits from the board ─────────────────

  /** Create or edit a task directly. The user is the one acting, so there is no proposal. */
  async userSave(dirs: TaskDirs, req: { scope: TaskScope; id?: string; expectedHash?: string; fields: TaskPatch }): Promise<Result<{ task: Task }>> {
    const { scope, id, expectedHash, fields } = req;
    const invalid = validateTaskInput({ ...fields, links: [...(fields.links ?? []), ...(fields.addLinks ?? [])] });
    if (invalid) return fail(invalid);
    try {
      if (!id) {
        const dir = dirFor(dirs, scope);
        if (!dir) return fail(scope === 'team' ? 'No team task folder is configured. Set one in Settings.' : 'No project is open.');
        if (!fields.title?.trim()) return fail('A title is required.');
        const task = buildTask(scope, fields, this.stamp());
        const content = serializeTask(task);
        await writeNewFile(taskPath(dir, task.file), content);
        return { ok: true, task: { ...task, hash: hashContent(content) } };
      }
      const located = await this.locate(dirs, id, scope);
      if (!located.ok) return located;
      const { task: before, dir, raw } = located.found;
      if (expectedHash !== undefined && hashContent(raw) !== expectedHash) return fail('This task was changed elsewhere. Reload and try again.');
      const after = applyPatch(before, fields, this.stamp());
      const content = serializeTask(after);
      await replaceFile(taskPath(dir, before.file), content);
      return { ok: true, task: { ...after, hash: hashContent(content) } };
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Could not save the task.');
    }
  }

  /** Delete from the board. Moves the file to the Trash; the caller must pass `confirmDelete: true`. */
  async userDelete(dirs: TaskDirs, req: { scope: TaskScope; id: string; expectedHash?: string; confirmDelete?: boolean }): Promise<Result<object>> {
    if (req.confirmDelete !== true) return fail('Deleting a task needs an explicit confirmation.');
    const located = await this.locate(dirs, req.id, req.scope);
    if (!located.ok) return located;
    const { task, dir, raw } = located.found;
    if (req.expectedHash !== undefined && hashContent(raw) !== req.expectedHash) return fail('This task was changed elsewhere. Reload and try again.');
    try {
      await this.deps.trash(taskPath(dir, task.file));
      return { ok: true };
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Could not move the task to the Trash.');
    }
  }
}

/** A brand-new task from user- or agent-supplied fields (already validated, title present). */
function buildTask(scope: TaskScope, input: TaskInput, now: string): Task {
  const id = newTaskId();
  const title = (input.title ?? '').trim();
  return {
    id,
    title,
    status: (input.status as Task['status']) ?? 'todo',
    assignee: input.assignee?.trim() ?? '',
    due: input.due ?? '',
    priority: (input.priority as Task['priority']) ?? '',
    tags: [...new Set((input.tags ?? []).map((t) => t.trim()))],
    links: dedupeLinks(input.links ?? []),
    created: now,
    updated: now,
    body: (input.body ?? '').replace(/\s+$/, ''),
    file: newTaskFileName(title, id),
    scope,
    extra: {},
    hash: '',
  };
}

function dedupeLinks(links: TaskLink[]): TaskLink[] {
  const seen = new Set<string>();
  const out: TaskLink[] = [];
  for (const link of links) {
    const url = link.url.trim();
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(link.title?.trim() ? { url, title: link.title.trim() } : { url });
  }
  return out;
}

/** Apply a patch to a copy of the task. Unknown front-matter keys and everything not mentioned stay as they were. */
export function applyPatch(task: Task, patch: TaskPatch, updated: string): Task {
  const next: Task = { ...task, tags: [...task.tags], links: [...task.links], extra: { ...task.extra } };
  if (patch.title !== undefined) next.title = patch.title.trim();
  if (patch.status !== undefined) next.status = patch.status as Task['status'];
  if (patch.assignee !== undefined) next.assignee = patch.assignee.trim();
  if (patch.due !== undefined) next.due = patch.due;
  if (patch.priority !== undefined) next.priority = patch.priority as Task['priority'];
  if (patch.tags !== undefined) next.tags = [...new Set(patch.tags.map((t) => t.trim()))];
  if (patch.links !== undefined) next.links = dedupeLinks(patch.links);
  if (patch.removeLinks?.length) {
    const drop = new Set(patch.removeLinks.map((u) => u.trim()));
    next.links = next.links.filter((l) => !drop.has(l.url));
  }
  if (patch.addLinks?.length) next.links = dedupeLinks([...next.links, ...patch.addLinks]);
  if (patch.body !== undefined) next.body = patch.body.replace(/\s+$/, '');
  if (patch.appendBody?.trim()) next.body = next.body ? `${next.body}\n\n${patch.appendBody.trim()}` : patch.appendBody.trim();
  next.updated = updated;
  return next;
}

const oneLine = (value: string) => {
  const flat = text(value).replace(/\s*\n\s*/g, ' ⏎ ');
  return flat.length > 120 ? `${flat.slice(0, 120)}…` : flat;
};

/** A short subject for `git log --oneline`, and the field-by-field detail in the body. */
export function commitMessage(p: Proposal): { subject: string; body: string } {
  const verb = p.kind === 'create' ? 'add' : p.kind === 'update' ? 'update' : 'delete';
  const lines = p.kind === 'update'
    ? p.changes.map((c) => (c.field === 'Notes' ? 'Notes: edited' : `${c.field}: ${oneLine(c.from)} → ${oneLine(c.to)}`))
    : [];
  const origin = `Applied in FalconPM from a proposal by ${p.proposedBy} (${p.id}).`;
  return { subject: `tasks: ${verb} "${p.title}"`, body: [...lines, ...(lines.length ? [''] : []), origin].join('\n') };
}
