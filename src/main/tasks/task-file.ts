import * as yaml from 'js-yaml';
import { isSafeExternalUrl } from '../../shared/url';
import { getStatusIds, getStatuses } from './config';
import {
  TASK_PRIORITIES,
  TASK_REPEATS,
  blankTask,
  type Task,
  type TaskComment,
  type TaskLink,
  type TaskPriority,
  type TaskRepeat,
  type TaskScope,
  type TaskStatus,
} from '../../shared/tasks';

/**
 * Reading and writing one task as a markdown file with YAML front matter:
 *
 *   ---
 *   id: ...
 *   title: Write the spec
 *   status: doing
 *   assignee: ana
 *   ---
 *
 *   Notes in markdown.
 *
 * Files are edited by people and by sync tools too, so parsing is forgiving
 * (status synonyms, tags as a comma list, CRLF) and unknown keys survive a rewrite.
 */

const FRONT_MATTER = /^﻿?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
/** CORE keeps `2026-01-05` a string; the default schema would turn it into a Date. */
const SCHEMA = yaml.CORE_SCHEMA;
const KNOWN = ['id', 'title', 'status', 'assignee', 'createdBy', 'due', 'remind', 'priority', 'repeat', 'tags', 'parent', 'blockedBy', 'links', 'rank', 'completed', 'comments', 'created', 'updated'];

const STATUS_ALIASES: Record<string, string> = {
  todo: 'todo', 'to do': 'todo', 'to-do': 'todo', created: 'todo', open: 'todo', new: 'todo', backlog: 'todo', pending: 'todo',
  doing: 'doing', 'in progress': 'doing', 'in-progress': 'doing', inprogress: 'doing', started: 'doing', active: 'doing', wip: 'doing',
  blocked: 'blocked', waiting: 'blocked', 'on hold': 'blocked', hold: 'blocked',
  done: 'done', complete: 'done', completed: 'done', closed: 'done', finished: 'done',
};

export function normalizeStatus(value: unknown): TaskStatus {
  const key = String(value ?? '').trim().toLowerCase();
  const configured = getStatuses();
  const exact = configured.find((s) => s.id === key || s.label.toLowerCase() === key);
  if (exact) return exact.id;
  const alias = STATUS_ALIASES[key];
  return alias && configured.some((s) => s.id === alias) ? alias : 'todo';
}

function normalizePriority(value: unknown): TaskPriority | '' {
  const key = String(value ?? '').trim().toLowerCase();
  return (TASK_PRIORITIES as readonly string[]).includes(key) ? (key as TaskPriority) : '';
}

function asString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return typeof value === 'string' ? value.trim() : String(value);
}

function normalizeRepeat(value: unknown): TaskRepeat | '' {
  const key = String(value ?? '').trim().toLowerCase();
  return (TASK_REPEATS as readonly string[]).includes(key) ? (key as TaskRepeat) : '';
}

function normalizeIds(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return [...new Set(list.map((v) => asString(v)).filter(Boolean))];
}

function normalizeRank(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function normalizeComments(value: unknown): TaskComment[] {
  if (!Array.isArray(value)) return [];
  const out: TaskComment[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { at, by, text } = item as Record<string, unknown>;
    if (asString(text)) out.push({ at: asString(at), by: asString(by), text: asString(text) });
  }
  return out;
}

function normalizeTags(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return [...new Set(list.map((t) => asString(t).replace(/^#/, '')).filter(Boolean))];
}

function normalizeLinks(value: unknown): TaskLink[] {
  if (!Array.isArray(value)) return [];
  const links: TaskLink[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) links.push({ url: item.trim() });
    else if (item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string') {
      const { url, title } = item as { url: string; title?: unknown };
      if (url.trim()) links.push(asString(title) ? { url: url.trim(), title: asString(title) } : { url: url.trim() });
    }
  }
  return links;
}

export type ParsedTask = { ok: true; task: Task } | { ok: false; error: string };

/** Parse one file. The id falls back to the file name so hand-made notes still show up on the board. */
export function parseTaskFile(raw: string, file: string, scope: TaskScope): ParsedTask {
  let data: Record<string, unknown> = {};
  let body = raw;
  const match = FRONT_MATTER.exec(raw);
  if (match) {
    try {
      const loaded = yaml.load(match[1] ?? '', { schema: SCHEMA });
      if (loaded !== null && loaded !== undefined) {
        if (typeof loaded !== 'object' || Array.isArray(loaded)) return { ok: false, error: 'Front matter must be a list of key: value pairs.' };
        data = loaded as Record<string, unknown>;
      }
    } catch (err) {
      return { ok: false, error: `Front matter is not valid YAML: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}` };
    }
    body = raw.slice(match[0].length);
  }
  const stem = file.replace(/\.md$/i, '');
  const title = asString(data.title) || firstHeading(body) || stem;
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) if (!KNOWN.includes(key)) extra[key] = value;
  return {
    ok: true,
    task: blankTask({
      id: asString(data.id) || stem,
      title,
      status: normalizeStatus(data.status),
      assignee: asString(data.assignee),
      createdBy: asString(data.createdBy),
      due: asString(data.due),
      remind: asString(data.remind),
      priority: normalizePriority(data.priority),
      repeat: normalizeRepeat(data.repeat),
      tags: normalizeTags(data.tags),
      parent: asString(data.parent),
      blockedBy: normalizeIds(data.blockedBy),
      links: normalizeLinks(data.links),
      rank: normalizeRank(data.rank),
      completed: asString(data.completed),
      comments: normalizeComments(data.comments),
      created: asString(data.created),
      updated: asString(data.updated),
      body: body.replace(/^\r?\n+/, '').replace(/\s+$/, ''),
      file,
      scope,
      extra,
    }),
  };
}

function firstHeading(body: string): string {
  const m = /^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(body);
  return m ? m[1].trim() : '';
}

/** Always LF, known keys first in a fixed order, empty optional fields left out, unknown keys kept. */
export function serializeTask(task: Task): string {
  const front: Record<string, unknown> = { id: task.id, title: task.title, status: task.status };
  if (task.assignee) front.assignee = task.assignee;
  if (task.due) front.due = task.due;
  if (task.remind) front.remind = task.remind;
  if (task.priority) front.priority = task.priority;
  if (task.repeat) front.repeat = task.repeat;
  if (task.tags.length) front.tags = task.tags;
  if (task.parent) front.parent = task.parent;
  if (task.blockedBy.length) front.blockedBy = task.blockedBy;
  if (task.links.length) front.links = task.links.map((l) => (l.title ? { url: l.url, title: l.title } : { url: l.url }));
  if (task.rank !== null) front.rank = task.rank;
  if (task.completed) front.completed = task.completed;
  if (task.comments.length) front.comments = task.comments.map((c) => ({ at: c.at, by: c.by, text: c.text }));
  if (task.createdBy) front.createdBy = task.createdBy;
  front.created = task.created;
  front.updated = task.updated;
  for (const [key, value] of Object.entries(task.extra)) if (!(key in front)) front[key] = value;
  const yamlText = yaml.dump(front, { schema: SCHEMA, lineWidth: -1, noRefs: true, sortKeys: false });
  const body = task.body.replace(/\s+$/, '');
  return `---\n${yamlText}---\n${body ? `\n${body}\n` : ''}`;
}

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

export interface TaskInput {
  title?: string;
  status?: string;
  assignee?: string;
  /** Who created the task. Left out or empty on a new task = the user's "My name". */
  createdBy?: string;
  due?: string;
  remind?: string;
  priority?: string;
  repeat?: string;
  tags?: string[];
  parent?: string;
  blockedBy?: string[];
  links?: TaskLink[];
  rank?: number | null;
  body?: string;
}

/** Validate agent- or user-supplied fields. Returns a message for the first problem, or null. */
export function validateTaskInput(input: TaskInput): string | null {
  if (input.title !== undefined && !input.title.trim()) return 'Title cannot be empty.';
  if (input.title !== undefined && input.title.length > 300) return 'Title is longer than 300 characters.';
  if (input.status !== undefined && !getStatusIds().includes(input.status)) return `Status must be one of: ${getStatusIds().join(', ')}.`;
  if (input.priority !== undefined && input.priority !== '' && !(TASK_PRIORITIES as readonly string[]).includes(input.priority)) return `Priority must be one of: ${TASK_PRIORITIES.join(', ')}.`;
  if (input.due !== undefined && input.due !== '' && !DATE_PATTERN.test(input.due)) return 'Due date must look like 2026-03-31.';
  if (input.remind !== undefined && input.remind !== '' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.remind)) return 'Reminder must look like 2026-03-31T09:00.';
  if (input.repeat !== undefined && input.repeat !== '' && !(TASK_REPEATS as readonly string[]).includes(input.repeat)) return `Repeat must be one of: ${TASK_REPEATS.join(', ')}.`;
  if (input.parent !== undefined && (input.parent.length > 200 || /[\r\n]/.test(input.parent))) return 'Parent must be a task id.';
  if ((input.blockedBy ?? []).length > 50 || (input.blockedBy ?? []).some((id) => !id.trim() || id.length > 200 || /[\r\n,]/.test(id))) return 'blockedBy must be a list of up to 50 task ids.';
  if (input.rank !== undefined && input.rank !== null && !Number.isFinite(input.rank)) return 'Rank must be a number.';
  if (input.assignee !== undefined && (input.assignee.length > 120 || /[\r\n]/.test(input.assignee))) return 'Assignee must be a single line of at most 120 characters.';
  if (input.createdBy !== undefined && (input.createdBy.length > 120 || /[\r\n]/.test(input.createdBy))) return 'Created by must be a single line of at most 120 characters.';
  for (const link of input.links ?? []) {
    if (!isSafeExternalUrl(link.url)) return `Link "${link.url}" is not allowed: only http, https and mailto links can be attached.`;
    if (link.title !== undefined && /[\r\n]/.test(link.title)) return 'A link title must be a single line.';
  }
  for (const tag of input.tags ?? []) if (!tag.trim() || /[\r\n,]/.test(tag)) return 'Tags must be non-empty and cannot contain commas or line breaks.';
  return null;
}
