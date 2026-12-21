import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  blankTask,
  localDate,
  nextDue,
  relationProblem,
  shiftRemind,
} from '../../shared/tasks';
import type {
  ApplyResult,
  CommitOutcome,
  Proposal,
  ProposalOutcome,
  Task,
  TaskChange,
  TaskLink,
  TaskProblem,
  TaskScope,
} from '../../shared/tasks';
import { mergeVersions, type TaskConflict, type Picks } from '../../shared/conflict';
import { isSafeExternalUrl } from '../../shared/url';
import { inboxEventsFor, recipientKey, rosterOf } from '../../shared/inbox';
import { deliverAll, inboxRootFor, markRead } from '../inbox/inbox-store';
import { DATE_PATTERN, parseTaskFile, serializeTask, validateTaskInput, type TaskInput } from './task-file';
import {
  archiveTaskFile,
  listArchived,
  restoreArchivedTask,
  type ArchivedTask,
  dirFor,
  findConflicts,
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
/** Most tasks one bulk call may propose. */
export const MAX_BATCH = 100;
const BODY_PREVIEW = 4000;

export interface ServiceDeps {
  /** Move a file to the Trash so a deletion can be undone. */
  trash: (filePath: string) => Promise<void>;
  /** Commit one file with a short subject and an optional body; never throws. */
  commit: (filePath: string, subject: string, body?: string) => Promise<CommitOutcome>;
  now: () => Date;
  /** Keeps pending proposals and recent outcomes across restarts. Must not throw. */
  store?: { load: () => unknown; save: (data: unknown) => void };
  /** Mentions and new links go to people's inboxes. Absent = no inbox (for example in tests that do not need it). */
  inbox?: InboxDeps;
  /** The user's names from Settings ("My name"), comma-separated. The first one is the default "created by" of a new task. */
  me?: () => string;
}

export interface InboxDeps {
  /** This device's id, for the files it writes. */
  device: () => string;
  /** The user's names from Settings ("My name"), comma-separated. The first one is who acts on a save from the board. */
  me: () => string;
  /** Called after events were delivered, so the app can refresh its inbox. */
  delivered?: () => void;
  /** Called when delivery failed. Never stops the save. */
  failed?: (message: string) => void;
}

const MAX_HISTORY = 50;

/** What the app keeps about a proposal; the renderer only ever sees the `Proposal` part. */
interface Stored {
  proposal: Proposal;
  dir: string;
  baseHash: string | null;
  before: Task | null;
  after: Task | null;
}

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

/** One entry of a bulk call that could not be proposed. `index` is its position in the list (from 0). */
export interface BatchError {
  index: number;
  id?: string;
  title?: string;
  error: string;
}

export type BatchResult = { ok: true; proposals: Proposal[] } | { ok: false; error: string; errors: BatchError[] };
const fail = (error: string) => ({ ok: false as const, error });

export interface TaskPatch extends TaskInput {
  addLinks?: TaskLink[];
  removeLinks?: string[];
  appendBody?: string;
  /** Adds one comment to the task's history. */
  addComment?: string;
  /** Who is commenting (the connected agent's name, or the user's). */
  commentBy?: string;
}

export interface Located {
  task: Task;
  dir: string;
  raw: string;
}

const text = (value: string) => value.trim() || '(none)';
const linkLine = (l: TaskLink) => (l.title ? `${l.title} <${l.url}>` : l.url);

export function diffTasks(before: Task | null, after: Task | null, titleOf: (id: string) => string = (id) => id): TaskChange[] {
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
  add('Created by', a?.createdBy ?? '', b?.createdBy ?? '');
  add('Due', a?.due ?? '', b?.due ?? '');
  add('Reminder', a?.remind ?? '', b?.remind ?? '');
  add('Repeats', a?.repeat ?? '', b?.repeat ?? '');
  add('Priority', a?.priority ?? '', b?.priority ?? '');
  add('Tags', (a?.tags ?? []).join(', '), (b?.tags ?? []).join(', '));
  add('Subtask of', a?.parent ? titleOf(a.parent) : '', b?.parent ? titleOf(b.parent) : '');
  add('Waits for', (a?.blockedBy ?? []).map(titleOf).join(', '), (b?.blockedBy ?? []).map(titleOf).join(', '));
  add('Links', (a?.links ?? []).map(linkLine).join('\n'), (b?.links ?? []).map(linkLine).join('\n'));
  add('Notes', clip(a?.body ?? ''), clip(b?.body ?? ''));
  const had = a?.comments.length ?? 0;
  const added = (b?.comments ?? []).slice(had);
  if (added.length) add('Comment', '', added.map((c) => (c.by ? `${c.by}: ${c.text}` : c.text)).join('\n'));
  return changes;
}

export class TaskService {
  private readonly pending = new Map<string, Stored>();
  private readonly events = new EventEmitter();

  private history: ProposalOutcome[] = [];

  constructor(private readonly deps: ServiceDeps) {
    this.restore();
  }

  /** Proposals and outcomes survive a restart. Anything malformed or expired in the file is dropped. */
  restore() {
    const data = this.deps.store?.load();
    if (typeof data !== 'object' || data === null) return;
    const { pending, history } = data as { pending?: unknown; history?: unknown };
    const now = this.deps.now().getTime();
    const str = (v: unknown) => typeof v === 'string';
    if (Array.isArray(pending)) {
      for (const raw of pending) {
        const s = raw as Partial<Stored> | null;
        const p = s?.proposal;
        if (!s || !p || !str(p.id) || !str(p.file) || !str(p.expiresAt) || !str(s.dir) || !path.isAbsolute(s.dir as string)) continue;
        if (!['create', 'update', 'delete'].includes(p.kind) || Date.parse(p.expiresAt) <= now) continue;
        if (s.baseHash !== null && !str(s.baseHash)) continue;
        this.pending.set(p.id, { proposal: p, dir: s.dir as string, baseHash: s.baseHash ?? null, before: s.before ? blankTask(s.before) : null, after: s.after ? blankTask(s.after) : null });
      }
    }
    if (Array.isArray(history)) {
      this.history = history.filter((h): h is ProposalOutcome => typeof h === 'object' && h !== null && str((h as ProposalOutcome).id) && str((h as ProposalOutcome).outcome)).slice(-MAX_HISTORY);
    }
  }

  private persist() {
    try {
      this.deps.store?.save({ pending: [...this.pending.values()], history: this.history });
    } catch {
      // Not being able to remember proposals must never break applying them.
    }
  }

  private record(proposal: Proposal, outcome: ProposalOutcome['outcome'], reason?: string) {
    this.history.push({ id: proposal.id, kind: proposal.kind, title: proposal.title, proposedBy: proposal.proposedBy, outcome, ...(reason ? { reason } : {}), at: this.stamp() });
    if (this.history.length > MAX_HISTORY) this.history.splice(0, this.history.length - MAX_HISTORY);
  }

  /** What happened to recent proposals, newest last. Agents read this to avoid repeating a rejected idea. */
  recentOutcomes(): ProposalOutcome[] {
    this.sweep();
    return [...this.history];
  }

  /** Called whenever the set of pending proposals changes. Returns an unsubscribe function. */
  onProposalsChanged(listener: () => void): () => void {
    this.events.on('changed', listener);
    return () => this.events.off('changed', listener);
  }

  /** Called when a new proposal arrives (not when one is applied or rejected). Returns an unsubscribe function. */
  onProposed(listener: (proposal: Proposal) => void): () => void {
    this.events.on('proposed', listener);
    return () => this.events.off('proposed', listener);
  }

  private changed() {
    this.persist();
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

  /** Field validation plus the checks that need other tasks: the parent and dependencies must exist and must not loop. */
  private async validate(dirs: TaskDirs, id: string, current: Task | null, patch: TaskPatch): Promise<string | null> {
    const invalid = validateTaskInput({ ...patch, links: [...(patch.links ?? []), ...(patch.addLinks ?? [])] });
    if (invalid) return invalid;
    if (patch.addComment !== undefined && (!patch.addComment.trim() || patch.addComment.length > 4000)) return 'A comment must be 1 to 4000 characters.';
    const parent = patch.parent ?? current?.parent ?? '';
    const blockedBy = patch.blockedBy ?? current?.blockedBy ?? [];
    const touched = patch.parent !== undefined || patch.blockedBy !== undefined;
    if (!touched || (!parent && blockedBy.length === 0)) return null;
    const all = (await this.list(dirs)).tasks;
    const known = new Set(all.map((t) => t.id));
    if (parent && !known.has(parent)) return `Parent task "${parent}" does not exist.`;
    const missing = blockedBy.find((dep) => !known.has(dep));
    if (missing) return `Task "${missing}" (in blockedBy) does not exist.`;
    return relationProblem(all, id, blockedBy, parent);
  }

  private async titles(dirs: TaskDirs): Promise<(id: string) => string> {
    const map = new Map((await this.list(dirs)).tasks.map((t) => [t.id, t.title]));
    return (id) => map.get(id) ?? id;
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
    this.events.emit('proposed', proposal);
    return proposal;
  }

  async proposeCreate(dirs: TaskDirs, scope: TaskScope, input: TaskInput, proposedBy: string): Promise<Result<{ proposal: Proposal }>> {
    const dir = dirFor(dirs, scope);
    if (!dir) return fail(scope === 'team' ? 'No team task folder is configured. Set one in Settings.' : 'No project is open.');
    if (!input.title?.trim()) return fail('A title is required.');
    // An agent proposes, but the person who asked for the task is its creator: the user, unless the agent names someone.
    const task = buildTask(scope, input, this.stamp(), this.myself());
    const id = task.id;
    const invalid = await this.validate(dirs, id, null, input);
    if (invalid) return fail(invalid);
    const changes = diffTasks(null, task, await this.titles(dirs));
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
    const invalid = await this.validate(dirs, id, before, patch);
    if (invalid) return fail(invalid);
    const after = applyPatch(before, patch, this.stamp());
    const changes = diffTasks(before, after, await this.titles(dirs));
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
    const titleOf = await this.titles(dirs);
    return this.wrap(() =>
      this.register({
        dir,
        baseHash: hashContent(raw),
        before,
        after: null,
        proposal: { kind: 'delete', scope: before.scope, taskId: id, file: before.file, title: before.title, summary: `Delete task "${before.title}"`, changes: diffTasks(before, null, titleOf), proposedBy },
      }),
    );
  }

  // ── proposing many at once (never writes) ─────────────

  /**
   * Queue one proposal per task in a single call, all or nothing: every entry is checked first, and if any
   * fails nothing is queued and every problem is reported. Each task still gets its own proposal, so the user
   * can apply or reject them one by one, and each apply still re-reads its own file.
   */
  async proposeCreateMany(dirs: TaskDirs, items: Array<{ scope?: TaskScope; input: TaskInput }>, proposedBy: string): Promise<BatchResult> {
    const shape = this.batchShape(items.length);
    if (shape) return { ok: false, error: shape, errors: [] };
    const titleOf = await this.titles(dirs);
    const prepared: Array<Omit<Stored, 'proposal'> & { proposal: Omit<Proposal, 'id' | 'createdAt' | 'expiresAt'> }> = [];
    const errors: BatchError[] = [];
    for (const [index, item] of items.entries()) {
      const scope = item.scope ?? 'project';
      const dir = dirFor(dirs, scope);
      if (!dir) { errors.push({ index, error: scope === 'team' ? 'No team task folder is configured.' : 'No project is open.' }); continue; }
      if (!item.input.title?.trim()) { errors.push({ index, error: 'A title is required.' }); continue; }
      const task = buildTask(scope, item.input, this.stamp(), this.myself());
      const invalid = await this.validate(dirs, task.id, null, item.input);
      if (invalid) { errors.push({ index, title: item.input.title, error: invalid }); continue; }
      prepared.push({ dir, baseHash: null, before: null, after: task, proposal: { kind: 'create', scope, taskId: task.id, file: task.file, title: task.title, summary: `Create task "${task.title}"`, changes: diffTasks(null, task, titleOf), proposedBy } });
    }
    return this.registerAll(prepared, errors);
  }

  /** Changes to many existing tasks in one call; see proposeCreateMany. A task may appear only once, and not while it already has a proposal waiting. */
  async proposeUpdateMany(dirs: TaskDirs, items: Array<{ id: string; scope?: TaskScope; patch: TaskPatch }>, proposedBy: string): Promise<BatchResult> {
    const shape = this.batchShape(items.length);
    if (shape) return { ok: false, error: shape, errors: [] };
    this.sweep();
    const waiting = new Map([...this.pending.values()].filter((s) => s.proposal.taskId).map((s) => [s.proposal.taskId as string, s.proposal.id]));
    const titleOf = await this.titles(dirs);
    const seen = new Set<string>();
    const prepared: Array<Omit<Stored, 'proposal'> & { proposal: Omit<Proposal, 'id' | 'createdAt' | 'expiresAt'> }> = [];
    const errors: BatchError[] = [];
    for (const [index, item] of items.entries()) {
      const fault = (error: string, title?: string) => errors.push({ index, id: item.id, ...(title ? { title } : {}), error });
      if (seen.has(item.id)) { fault('This task is in the list twice. Put all of its changes in one entry.'); continue; }
      seen.add(item.id);
      const located = await this.locate(dirs, item.id, item.scope);
      if (!located.ok) { fault(located.error); continue; }
      const { task: before, dir, raw } = located.found;
      // A second proposal on the same file would go stale the moment the first is applied.
      const other = waiting.get(before.id);
      if (other) { fault(`A proposal for this task is already waiting (${other}). Apply or reject it first.`, before.title); continue; }
      const invalid = await this.validate(dirs, before.id, before, item.patch);
      if (invalid) { fault(invalid, before.title); continue; }
      const after = applyPatch(before, item.patch, this.stamp());
      const changes = diffTasks(before, after, titleOf);
      if (changes.length === 0) { fault('No changes: the task already has these values.', before.title); continue; }
      prepared.push({ dir, baseHash: hashContent(raw), before, after, proposal: { kind: 'update', scope: before.scope, taskId: before.id, file: before.file, title: after.title, summary: `Update "${before.title}": ${changes.map((c) => c.field.toLowerCase()).join(', ')}`, changes, proposedBy } });
    }
    return this.registerAll(prepared, errors);
  }

  private batchShape(count: number): string | null {
    if (count === 0) return 'The list is empty.';
    if (count > MAX_BATCH) return `At most ${MAX_BATCH} tasks per call; this list has ${count}. Split it.`;
    this.sweep();
    if (this.pending.size + count > MAX_PENDING) return `Only ${MAX_PENDING - this.pending.size} more proposals can wait (the limit is ${MAX_PENDING}). Apply or reject some first, or send fewer.`;
    return null;
  }

  private registerAll(prepared: Array<Omit<Stored, 'proposal'> & { proposal: Omit<Proposal, 'id' | 'createdAt' | 'expiresAt'> }>, errors: BatchError[]): BatchResult {
    if (errors.length > 0) return { ok: false, error: `${errors.length} of ${prepared.length + errors.length} entries have a problem. Nothing was queued.`, errors };
    try {
      const batch = prepared.length > 1 ? `b-${randomUUID().slice(0, 8)}` : undefined;
      return { ok: true, proposals: prepared.map((p) => this.register(batch ? { ...p, proposal: { ...p.proposal, batch } } : p)) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not create the proposals.', errors: [] };
    }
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
        this.record(s.proposal, 'expired');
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
    const stored = this.pending.get(proposalId);
    if (!stored) return false;
    this.pending.delete(proposalId);
    this.record(stored.proposal, 'rejected');
    this.changed();
    return true;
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

    let spawned: Task | null = null;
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
          const now = this.stamp();
          await replaceFile(target, serializeTask({ ...after, updated: now, completed: after.completed ? now : '' }));
          if (stored.before && stored.before.status !== 'done' && after.status === 'done') spawned = await this.spawnNext(dir, after).catch(() => null);
        } else {
          await archiveTaskFile(dir, proposal.scope, proposal.file);
        }
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not write the task file.' };
    }

    this.pending.delete(proposalId);
    this.record(proposal, 'applied');
    this.changed();
    if (proposal.kind !== 'delete' && after) await this.toInbox(dir, proposal.scope, stored.before, after, proposal.proposedBy, { approvedByMe: true });
    const message = commitMessage(proposal);
    const commit = await this.deps.commit(target, message.subject, message.body);
    if (spawned) await this.deps.commit(taskPath(dir, spawned.file), `tasks: schedule next "${spawned.title}"`, `Created because "${spawned.title}" repeats ${spawned.repeat}.`);
    return { ok: true, taskId: proposal.taskId ?? undefined, commit, ...(spawned ? { next: { title: spawned.title, due: spawned.due } } : {}) };
  }

  /** A proposal that can no longer be applied safely is dropped; the agent has to propose again from the current file. */
  private stale(proposalId: string, why: string): ApplyResult {
    const stored = this.pending.get(proposalId);
    if (stored) this.record(stored.proposal, 'stale', why);
    this.pending.delete(proposalId);
    this.changed();
    return { ok: false, error: `${why} Nothing was written. Ask the agent to propose the change again.` };
  }

  /**
   * Finishing a repeating task creates the next one (same fields, next due date,
   * reminder moved with it, status To do, no comments). Skipped if that occurrence
   * already exists, so applying or saving twice never doubles it.
   */
  private async spawnNext(dir: string, done: Task): Promise<Task | null> {
    if (!done.repeat) return null;
    const today = localDate(this.deps.now());
    const from = done.due || today;
    const due = nextDue(from, done.repeat, today);
    const existing = (await listTasksIn(dir, done.scope)).tasks;
    if (existing.some((t) => t.extra.repeatedFrom === done.id && t.due === due)) return null;
    const now = this.stamp();
    const id = newTaskId();
    const next = blankTask({
      ...done,
      id,
      status: 'todo',
      due,
      remind: done.remind ? shiftRemind(done.remind, from, due) : '',
      completed: '',
      comments: [],
      blockedBy: [],
      created: now,
      updated: now,
      file: newTaskFileName(done.title, id),
      extra: { ...done.extra, repeatedFrom: done.id },
      hash: '',
    });
    await writeNewFile(taskPath(dir, next.file), serializeTask(next));
    return next;
  }

  // ── inbox ───────────────────────────────────────────────

  /** The first name in Settings ("My name"): who acts when the user saves from the board. */
  private myself(): string {
    return firstName(this.deps.me?.() ?? this.deps.inbox?.me() ?? '');
  }

  /**
   * Tell people about a change that was just written: mentions in new comments and notes, and links added to
   * their tasks. Runs after the task file is saved and never fails the save; a problem is only reported.
   */
  private async toInbox(dir: string, scope: TaskScope, before: Task | null, after: Task, actor: string, opts: { approvedByMe?: boolean } = {}): Promise<void> {
    const inbox = this.deps.inbox;
    if (!inbox) return;
    try {
      const me = (inbox.me() ?? '').split(/[,;\n]/).map((n) => n.trim()).filter(Boolean);
      const roster = rosterOf((await listTasksIn(dir, scope)).tasks, me);
      const drafts = inboxEventsFor(before, after, { roster, actor, at: after.updated || this.stamp() });
      if (drafts.length === 0) return;
      const root = inboxRootFor(dir, scope);
      const { created, delivered, errors } = await deliverAll(root, drafts, inbox.device());
      if (errors.length) inbox.failed?.(`Could not deliver ${errors.length} inbox item(s): ${errors[0]}`);
      // The user just reviewed this change in the Proposals dialog: what it tells them arrives already read.
      // A mention is still a request for their attention, so it stays unread.
      if (opts.approvedByMe) {
        const mine = new Set(me.map(recipientKey));
        for (const { id, draft } of delivered) {
          if (draft.kind !== 'mention' && mine.has(recipientKey(draft.recipient))) await markRead(root, draft.recipient, [id], inbox.device());
        }
      }
      if (created > 0) inbox.delivered?.();
    } catch (err) {
      inbox.failed?.(err instanceof Error ? err.message : 'Could not update the inbox.');
    }
  }

  // ── sync conflicts ──────────────────────────────────────

  /** Pairs of files with the same id, in both folders. */
  async listConflicts(dirs: TaskDirs): Promise<TaskConflict[]> {
    const [project, team] = await Promise.all([
      dirs.project ? findConflicts(dirs.project, 'project') : [],
      dirs.team ? findConflicts(dirs.team, 'team') : [],
    ]);
    return [...project, ...team];
  }

  /**
   * Settle one conflict: write the merged task into file A and move file B to the Trash.
   * Both files are re-read and must still match what the user was shown, so a sync that landed
   * in the meantime cannot be overwritten by a stale choice. Nothing is deleted for good.
   */
  async resolveConflict(dirs: TaskDirs, req: { scope: TaskScope; id: string; fileA: string; fileB: string; hashA: string; hashB: string; picks: Picks }): Promise<Result<{ task: Task }>> {
    const dir = dirFor(dirs, req.scope);
    if (!dir) return fail('That folder is not available.');
    try {
      if (req.fileA === req.fileB) return fail('Pick two different files.');
      const [pathA, pathB] = [taskPath(dir, req.fileA), taskPath(dir, req.fileB)];
      const [rawA, rawB] = [await readRaw(pathA), await readRaw(pathB)];
      if (rawA === null || rawB === null) return fail('One of the two files is gone. Reload and look again.');
      if (hashContent(rawA) !== req.hashA || hashContent(rawB) !== req.hashB) return fail('One of the files changed after you opened this. Reload and look again.');
      const [a, b] = [parseTaskFile(rawA, req.fileA, req.scope), parseTaskFile(rawB, req.fileB, req.scope)];
      if (!a.ok || !b.ok) return fail('One of the files can no longer be read as a task.');
      if (a.task.id !== req.id || b.task.id !== req.id) return fail('These files no longer share an id.');
      const merged = mergeVersions(a.task, b.task, req.picks, this.stamp());
      const content = serializeTask(merged);
      await replaceFile(pathA, content);
      try {
        await this.deps.trash(pathB);
      } catch (err) {
        return fail(`The merged task was saved in ${req.fileA}, but ${req.fileB} could not be moved to the Trash (${err instanceof Error ? err.message : 'unknown error'}). Remove it yourself.`);
      }
      return { ok: true, task: { ...merged, hash: hashContent(content) } };
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Could not resolve the conflict.');
    }
  }

  // ── bringing the old to-do list over ────────────────────

  /**
   * Copy to-dos from todos.json into task files. Ids are kept, so an agent that
   * knows a to-do's id can now propose changes to the matching task. Existing
   * tasks are never overwritten, and todos.json itself is left alone.
   */
  async importTodos(dirs: TaskDirs, todos: unknown): Promise<Result<{ imported: number; skipped: number }>> {
    const dir = dirFor(dirs, 'project');
    if (!dir) return fail('No project is open.');
    if (!Array.isArray(todos)) return fail('The to-do list could not be read.');
    const existing = new Set((await listTasksIn(dir, 'project')).tasks.map((t) => t.id));
    const statusOf = (s: unknown) => (s === 'done' ? 'done' : s === 'blocked' ? 'blocked' : 'todo');
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    let imported = 0;
    let skipped = 0;
    for (const raw of todos) {
      const t = (raw ?? {}) as Record<string, unknown>;
      const id = text(t.id).trim();
      const title = text(t.title).trim().slice(0, 300);
      if (!id || !title || existing.has(id) || /[\r\n]/.test(id)) {
        skipped++;
        continue;
      }
      const links = (Array.isArray(t.links) ? t.links : []).filter((l): l is { url: string; title?: string } => typeof l?.url === 'string' && isSafeExternalUrl(l.url)).map((l) => ({ url: l.url, ...(typeof l.title === 'string' && l.title && !/[\r\n]/.test(l.title) ? { title: l.title } : {}) }));
      const due = text(t.dueDate).slice(0, 10);
      const created = text(t.createdOn) || this.stamp();
      const status = statusOf(t.status);
      const updated = text(t.updatedOn) || created;
      const task = blankTask({
        id, title, status, scope: 'project', body: text(t.description), due: DATE_PATTERN.test(due) ? due : '', links,
        created, updated, completed: status === 'done' ? updated : '', file: newTaskFileName(title, id),
      });
      try {
        await writeNewFile(taskPath(dir, task.file), serializeTask(task));
        imported++;
      } catch {
        skipped++;
      }
    }
    return { ok: true, imported, skipped };
  }

  // ── the user's own edits from the board ─────────────────

  /** Create or edit a task directly. The user is the one acting, so there is no proposal. */
  async userSave(dirs: TaskDirs, req: { scope: TaskScope; id?: string; expectedHash?: string; fields: TaskPatch }): Promise<Result<{ task: Task; next?: { title: string; due: string } }>> {
    const { scope, id, expectedHash, fields } = req;
    try {
      if (!id) {
        const dir = dirFor(dirs, scope);
        if (!dir) return fail(scope === 'team' ? 'No team task folder is configured. Set one in Settings.' : 'No project is open.');
        if (!fields.title?.trim()) return fail('A title is required.');
        const task = buildTask(scope, fields, this.stamp(), this.myself());
        const invalid = await this.validate(dirs, task.id, null, fields);
        if (invalid) return fail(invalid);
        const content = serializeTask(task);
        await writeNewFile(taskPath(dir, task.file), content);
        await this.toInbox(dir, scope, null, task, this.myself());
        return { ok: true, task: { ...task, hash: hashContent(content) } };
      }
      const located = await this.locate(dirs, id, scope);
      if (!located.ok) return located;
      const { task: before, dir, raw } = located.found;
      if (expectedHash !== undefined && hashContent(raw) !== expectedHash) return fail('This task was changed elsewhere. Reload and try again.');
      const invalid = await this.validate(dirs, id, before, fields);
      if (invalid) return fail(invalid);
      const after = applyPatch(before, fields, this.stamp());
      const content = serializeTask(after);
      await replaceFile(taskPath(dir, before.file), content);
      await this.toInbox(dir, before.scope, before, after, this.myself());
      const spawned = before.status !== 'done' && after.status === 'done' ? await this.spawnNext(dir, after).catch(() => null) : null;
      return { ok: true, task: { ...after, hash: hashContent(content) }, ...(spawned ? { next: { title: spawned.title, due: spawned.due } } : {}) };
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Could not save the task.');
    }
  }

  /** Everything archived (soft-deleted) in the project and team folders. */
  async listArchived(dirs: TaskDirs): Promise<ArchivedTask[]> {
    const lists = await Promise.all((['project', 'team'] as const).map((scope) => {
      const dir = dirFor(dirs, scope);
      return dir ? listArchived(dir, scope).catch(() => []) : Promise.resolve([]);
    }));
    return lists.flat().sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
  }

  /** Move an archived task back into its folder. Never overwrites a task that is already there. */
  async restoreArchived(dirs: TaskDirs, req: { scope: TaskScope; file: string }): Promise<Result<{ file: string }>> {
    const dir = dirFor(dirs, req.scope);
    if (!dir) return fail('That folder is not available.');
    try {
      return { ok: true, file: await restoreArchivedTask(dir, req.scope, req.file) };
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Could not restore the task.');
    }
  }

  /** Delete from the board. Soft delete: the file moves to `.archive/tasks/<name>_deleted.md`; the caller must pass `confirmDelete: true`. */
  async userDelete(dirs: TaskDirs, req: { scope: TaskScope; id: string; expectedHash?: string; confirmDelete?: boolean }): Promise<Result<object>> {
    if (req.confirmDelete !== true) return fail('Deleting a task needs an explicit confirmation.');
    const located = await this.locate(dirs, req.id, req.scope);
    if (!located.ok) return located;
    const { task, dir, raw } = located.found;
    if (req.expectedHash !== undefined && hashContent(raw) !== req.expectedHash) return fail('This task was changed elsewhere. Reload and try again.');
    try {
      await archiveTaskFile(dir, task.scope, task.file);
      return { ok: true };
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Could not archive the task.');
    }
  }
}

/** A brand-new task from user- or agent-supplied fields (already validated, title present). */
/** The first of the comma-separated names in "My name". */
export function firstName(me: string): string {
  return me.split(/[,;\n]/)[0]?.trim() ?? '';
}

function buildTask(scope: TaskScope, input: TaskInput, now: string, defaultCreator = ''): Task {
  const id = newTaskId();
  const title = (input.title ?? '').trim();
  const status = (input.status as Task['status']) ?? 'todo';
  return blankTask({
    id,
    title,
    status,
    assignee: input.assignee?.trim() ?? '',
    createdBy: input.createdBy?.trim() || defaultCreator,
    due: input.due ?? '',
    remind: input.remind ?? '',
    priority: (input.priority as Task['priority']) ?? '',
    repeat: (input.repeat as Task['repeat']) ?? '',
    tags: [...new Set((input.tags ?? []).map((t) => t.trim()))],
    parent: input.parent ?? '',
    blockedBy: [...new Set(input.blockedBy ?? [])],
    links: dedupeLinks(input.links ?? []),
    rank: input.rank ?? null,
    completed: status === 'done' ? now : '',
    created: now,
    updated: now,
    body: (input.body ?? '').replace(/\s+$/, ''),
    file: newTaskFileName(title, id),
    scope,
  });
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
  const next: Task = { ...task, tags: [...task.tags], links: [...task.links], blockedBy: [...task.blockedBy], comments: [...task.comments], extra: { ...task.extra } };
  if (patch.title !== undefined) next.title = patch.title.trim();
  if (patch.status !== undefined) next.status = patch.status as Task['status'];
  if (patch.assignee !== undefined) next.assignee = patch.assignee.trim();
  if (patch.createdBy !== undefined) next.createdBy = patch.createdBy.trim();
  if (patch.due !== undefined) next.due = patch.due;
  if (patch.remind !== undefined) next.remind = patch.remind;
  if (patch.repeat !== undefined) next.repeat = patch.repeat as Task['repeat'];
  if (patch.parent !== undefined) next.parent = patch.parent;
  if (patch.blockedBy !== undefined) next.blockedBy = [...new Set(patch.blockedBy)];
  if (patch.rank !== undefined) next.rank = patch.rank;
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
  if (patch.addComment?.trim()) next.comments = [...next.comments, { at: updated, by: patch.commentBy?.trim() ?? '', text: patch.addComment.trim() }];
  // The completion date follows the status: set when a task becomes done, cleared if it is reopened.
  if (next.status === 'done' && task.status !== 'done') next.completed = updated;
  else if (next.status !== 'done') next.completed = '';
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
