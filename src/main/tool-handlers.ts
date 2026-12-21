/**
 * Shared MCP tool handlers used by both the Claude SDK server (mcp-tools.ts)
 * and the HTTP/SSE MCP server (mcp-http.ts). Single source of truth for tool logic.
 * Uses file paths only (no storage abstraction).
 */

import { randomUUID as uuidv4 } from 'crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { readJsonFile, readTextFile, writeJsonFile } from './file-io';
import { BRAND } from '../brand';
import { scanRootsMerged } from '../shared/roots';
import { isProjectDirectory } from './utils';
import { resolveTaskDirs, taskService } from './tasks';
import { buildStandupSections } from '../shared/standup';
import type { TaskDirs } from './tasks/task-store';
import { taskTools } from './tasks/mcp-tools';
import { inboxTools } from './inbox/mcp-tools';
import { isSafeExternalUrl } from '../shared/url';

/** Single return format for all tools; used by both mcp-http and mcp-tools. */
export type ToolResult = {
  content: [{ type: 'text'; text: string }];
  isError?: boolean;
};

export type ProjectPaths = {
  calFile: string;
  todoFile: string;
  contactFile: string;
  thoughtFile: string;
  infoFile: string;
  projectFile: string;
  ideasFile: string;
  secretsFile: string;
  standupFile: string;
};

export type McpContext = {
  /** Active project path, or null if none selected. Tools that need project files are wrapped with requireProject() in the registry. */
  projectPath: string | null;
  paths: ProjectPaths;
  /** Every root folder scanned for projects. */
  scanRoots: string[];
  setActiveProject?: (projectPath: string) => void;
  scanProjectTree: (dir: string) => Promise<Record<string, unknown>[]>;
  /** Where task files live for this call: `<project>/tasks` and the shared team folder. */
  taskDirs: TaskDirs;
  /** The connected agent's name (for "proposed by"). */
  clientName?: string;
};

export type CreateMcpContextOptions = {
  projectPath: string | null;
  scanRoots: string[];
  setActiveProject?: (projectPath: string) => void;
  scanProjectTree: (dir: string) => Promise<Record<string, unknown>[]>;
  teamTasksDir?: string | null;
  clientName?: string;
};

/** Single place to build McpContext. Used by both mcp-http (per request) and mcp-tools (per server). */
export function createMcpContext(opts: CreateMcpContextOptions): McpContext {
  const { projectPath, scanRoots, setActiveProject, scanProjectTree, teamTasksDir, clientName } = opts;
  const pp = projectPath?.trim() ?? null;
  return {
    projectPath: pp,
    paths: createProjectPaths(pp ?? '.'),
    scanRoots: scanRoots ?? [],
    setActiveProject,
    scanProjectTree,
    taskDirs: resolveTaskDirs(pp, teamTasksDir),
    clientName,
  };
}

/** Wraps a handler so it only runs when a project is selected. Applied by default in HTTP transport unless tool has skipProjectCheck. */
export function requireProject<T>(
  handler: (ctx: McpContext, args: T) => Promise<ToolResult>,
): (ctx: McpContext, args: T) => Promise<ToolResult> {
  return async (ctx, args: T) => {
    if (!ctx.projectPath?.trim()) {
      return err(`No project selected. Open or select a project in ${BRAND.displayName} first.`);
    }
    return handler(ctx, args);
  };
}

// ─── Handlers ─────────────────────────────────────────────────────


export function createProjectPaths(projectPath: string): ProjectPaths {
  const join = (f: string) => path.join(projectPath, f);
  return {
    calFile: join('calendar.json'),
    todoFile: join('todos.json'),
    contactFile: join('contacts.json'),
    thoughtFile: join('thoughts.json'),
    infoFile: join('info.md'),
    projectFile: join(BRAND.projectFile),
    ideasFile: join('ideas.json'),
    secretsFile: join('secrets.json'),
    standupFile: join('standup.json'),
  };
}

function ok(text: string): ToolResult {
  return { content: [{ type: 'text', text }] };
}
function err(text: string): ToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

export type McpTool = {
  description: string;
  schema: Record<string, z.ZodTypeAny>;
  handler: (ctx: McpContext, args?: unknown) => Promise<ToolResult>;
  /** Set true to skip the default "project required" check (e.g. project_list, project_set_active). Default: project is required. */
  skipProjectCheck?: boolean;
};

// ─── Calendar handlers ────────────────────────────────────────────────────

export async function calendarListEvents(ctx: McpContext): Promise<ToolResult> {
  const events = await readJsonFile(ctx.paths.calFile);
  return ok(JSON.stringify(events, null, 2));
}

export async function calendarAddEvent(
  ctx: McpContext,
  args: {
    title: string;
    description?: string;
    start: string;
    end: string;
    allDay?: boolean;
    recurrence?: {
      frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
      interval?: number;
      endDate?: string;
    };
  },
): Promise<ToolResult> {
  const events = await readJsonFile(ctx.paths.calFile);
  const id = uuidv4();
  const event: Record<string, unknown> = {
    id,
    title: args.title,
    description: args.description ?? '',
    start: args.start,
    end: args.end,
    allDay: args.allDay ?? false,
    createdOn: new Date().toISOString(),
  };
  if (args.recurrence) event.recurrence = args.recurrence;
  events.push(event);
  await writeJsonFile(ctx.paths.calFile, events);
  return ok(`Event "${args.title}" added (ID: ${id})`);
}

export async function calendarUpdateEvent(
  ctx: McpContext,
  args: {
    id: string;
    title?: string;
    description?: string;
    start?: string;
    end?: string;
    allDay?: boolean;
    recurrence?: unknown;
  },
): Promise<ToolResult> {
  const events = await readJsonFile<Record<string, unknown>>(
    ctx.paths.calFile,
  );
  const idx = events.findIndex((e) => e.id === args.id);
  if (idx === -1) return err(`Event ${args.id} not found`);
  const clean = Object.fromEntries(
    Object.entries(args).filter(
      ([, v]) => v !== undefined && (v as string) !== 'id',
    ),
  );
  delete clean.id;
  events[idx] = { ...events[idx], ...clean };
  await writeJsonFile(ctx.paths.calFile, events);
  return ok('Event updated');
}

export async function calendarDeleteEvent(
  ctx: McpContext,
  args: { id: string },
): Promise<ToolResult> {
  const events = await readJsonFile<Record<string, unknown>>(
    ctx.paths.calFile,
  );
  const filtered = events.filter((e) => e.id !== args.id);
  if (filtered.length === events.length)
    return err(`Event ${args.id} not found`);
  await writeJsonFile(ctx.paths.calFile, filtered);
  return ok('Event deleted');
}

// ─── Todo handlers ─────────────────────────────────────────────────────────

export type TodoLink = { url: string; title?: string };

/** Links on a to-do must be http, https or mailto, so an agent cannot plant a file: or script URL that the app would later open. */
export function cleanTodoLinks(links: TodoLink[] | undefined): { links?: TodoLink[]; error?: string } {
  if (links === undefined) return {};
  const seen = new Set<string>();
  const out: TodoLink[] = [];
  for (const link of links) {
    const url = link.url.trim();
    if (!isSafeExternalUrl(url)) return { error: `Link "${link.url}" is not allowed: only http, https and mailto links can be attached.` };
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(link.title?.trim() ? { url, title: link.title.trim() } : { url });
  }
  return { links: out };
}

const NOT_APPLIED_TODO = 'Nothing has been changed yet: the user must review and apply it in FalconPM (Tasks → Proposals).';
const TODO_TO_TASK = { created: 'todo', blocked: 'blocked', done: 'done' } as const;
const TASK_TO_TODO: Record<string, 'created' | 'blocked' | 'done'> = { todo: 'created', doing: 'created', blocked: 'blocked', done: 'done' };
const NOT_IMPORTED = 'No task with this id. If it is an older to-do, ask the user to open Tasks and choose "Import to-dos" first.';

/**
 * To-dos used to be edited straight in todos.json by agents. They now go through the same
 * gate as tasks: these tools only create proposals, and read from the task files. To-dos that
 * have not been imported yet are still listed (marked imported: false) but cannot be changed.
 */
export async function todoListTasks(
  ctx: McpContext,
  args: {
    status?: 'created' | 'blocked' | 'done';
    startDate?: string;
    endDate?: string;
  },
): Promise<ToolResult> {
  const { tasks } = await taskService.list(ctx.taskDirs);
  const legacy = (await readJsonFile<Record<string, unknown>>(ctx.paths.todoFile)).filter((t) => !tasks.some((k) => k.id === t.id));
  let todos: Array<Record<string, unknown>> = [
    ...tasks.filter((t) => t.scope === 'project').map((t) => ({
      id: t.id, title: t.title, description: t.body, dueDate: t.due, createdOn: t.created, updatedOn: t.updated,
      status: TASK_TO_TODO[t.status] ?? 'created', taskStatus: t.status, ...(t.links.length ? { links: t.links } : {}), imported: true,
    })),
    ...legacy.map((t) => ({ ...t, imported: false })),
  ];
  if (args.status) todos = todos.filter((t) => t.status === args.status);
  const { startDate, endDate } = args;
  if (startDate) todos = todos.filter((t) => typeof t.dueDate === 'string' && t.dueDate >= startDate);
  if (endDate) todos = todos.filter((t) => typeof t.dueDate === 'string' && t.dueDate <= endDate);
  return ok(JSON.stringify(todos, null, 2));
}

function todoProposed(result: Awaited<ReturnType<typeof taskService.proposeCreate>>): ToolResult {
  if (!result.ok) return err(result.error);
  return ok(`Proposal ${result.proposal.id} created: ${result.proposal.summary}. ${NOT_APPLIED_TODO}`);
}

const asClient = (ctx: McpContext) => ctx.clientName || 'agent';

export async function todoAddTask(
  ctx: McpContext,
  args: {
    title: string;
    description?: string;
    dueDate?: string;
    status?: 'created' | 'blocked' | 'done';
    links?: TodoLink[];
  },
): Promise<ToolResult> {
  return todoProposed(
    await taskService.proposeCreate(
      ctx.taskDirs,
      'project',
      { title: args.title, body: args.description ?? '', due: args.dueDate ?? '', status: TODO_TO_TASK[args.status ?? 'created'], ...(args.links ? { links: args.links } : {}) },
      asClient(ctx),
    ),
  );
}

export async function todoUpdateTask(
  ctx: McpContext,
  args: {
    id: string;
    title?: string;
    description?: string;
    dueDate?: string;
    status?: 'created' | 'blocked' | 'done';
    links?: TodoLink[];
  },
): Promise<ToolResult> {
  const found = await taskService.locate(ctx.taskDirs, args.id, 'project');
  if (!found.ok) return err(NOT_IMPORTED);
  const patch = {
    ...(args.title !== undefined ? { title: args.title } : {}),
    ...(args.description !== undefined ? { body: args.description } : {}),
    ...(args.dueDate !== undefined ? { due: args.dueDate } : {}),
    ...(args.status !== undefined ? { status: TODO_TO_TASK[args.status] } : {}),
    ...(args.links !== undefined ? { links: args.links } : {}),
  };
  return todoProposed(await taskService.proposeUpdate(ctx.taskDirs, args.id, 'project', patch, asClient(ctx)));
}

export async function todoDeleteTask(
  ctx: McpContext,
  args: { id: string },
): Promise<ToolResult> {
  const found = await taskService.locate(ctx.taskDirs, args.id, 'project');
  if (!found.ok) return err(NOT_IMPORTED);
  return todoProposed(await taskService.proposeDelete(ctx.taskDirs, args.id, 'project', asClient(ctx)));
}

// ─── Contact handlers ─────────────────────────────────────────────────────

export async function contactList(ctx: McpContext): Promise<ToolResult> {
  const contacts = await readJsonFile(ctx.paths.contactFile);
  return ok(JSON.stringify(contacts, null, 2));
}

export async function contactSearch(
  ctx: McpContext,
  args: { query: string },
): Promise<ToolResult> {
  const contacts = await readJsonFile<Record<string, unknown>>(
    ctx.paths.contactFile,
  );
  const q = args.query.toLowerCase().trim();
  const matches = contacts.filter((c) =>
    String(c.name ?? '')
      .toLowerCase()
      .includes(q),
  );
  if (matches.length === 0) return ok(`No contacts matching "${args.query}"`);
  return ok(
    `Found ${matches.length} contact(s):\n${JSON.stringify(matches, null, 2)}`,
  );
}

export async function contactAdd(
  ctx: McpContext,
  args: {
    name: string;
    title?: string;
    info?: string;
    relatedContacts?: { relatedContactId: string; relationship: string }[];
  },
): Promise<ToolResult> {
  const contacts = await readJsonFile<Record<string, unknown>>(
    ctx.paths.contactFile,
  );
  const existing = contacts.find(
    (c) =>
      String(c.name ?? '')
        .toLowerCase()
        .trim() === args.name.toLowerCase().trim(),
  );
  if (existing)
    return ok(
      `Contact "${existing.name}" already exists (ID: ${existing.id}). Use contact_update instead.`,
    );
  const id = uuidv4();
  contacts.push({
    id,
    name: args.name,
    title: args.title ?? '',
    info: args.info ?? '',
    relatedContacts: args.relatedContacts ?? [],
  });
  await writeJsonFile(ctx.paths.contactFile, contacts);
  return ok(`Contact "${args.name}" added (ID: ${id})`);
}

export async function contactUpdate(
  ctx: McpContext,
  args: {
    id: string;
    name?: string;
    title?: string;
    info?: string;
    relatedContacts?: { relatedContactId: string; relationship: string }[];
  },
): Promise<ToolResult> {
  const contacts = await readJsonFile<Record<string, unknown>>(
    ctx.paths.contactFile,
  );
  const idx = contacts.findIndex((c) => c.id === args.id);
  if (idx === -1) return err(`Contact ${args.id} not found`);
  const clean = Object.fromEntries(
    Object.entries(args).filter(
      ([, v]) => v !== undefined && (v as string) !== 'id',
    ),
  );
  delete clean.id;
  if (args.info !== undefined)
    (clean as Record<string, unknown>).info = contacts[idx].info
      ? `${contacts[idx].info}\n${args.info}`
      : args.info;
  contacts[idx] = { ...contacts[idx], ...clean };
  await writeJsonFile(ctx.paths.contactFile, contacts);
  return ok(`Contact "${contacts[idx].name}" updated`);
}

export async function contactDelete(
  ctx: McpContext,
  args: { id: string },
): Promise<ToolResult> {
  const contacts = await readJsonFile<Record<string, unknown>>(
    ctx.paths.contactFile,
  );
  const filtered = contacts.filter((c) => c.id !== args.id);
  if (filtered.length === contacts.length)
    return err(`Contact ${args.id} not found`);
  await writeJsonFile(ctx.paths.contactFile, filtered);
  return ok('Contact deleted');
}

// ─── Thought handlers ─────────────────────────────────────────────────────

export async function thoughtList(ctx: McpContext): Promise<ToolResult> {
  const thoughts = await readJsonFile(ctx.paths.thoughtFile);
  return ok(JSON.stringify(thoughts, null, 2));
}

export async function thoughtAdd(
  ctx: McpContext,
  args: { thought: string; actionsTriggered?: string[] },
): Promise<ToolResult> {
  const thoughts = await readJsonFile(ctx.paths.thoughtFile);
  thoughts.push({
    thought: args.thought,
    actionsTriggered: args.actionsTriggered ?? [],
    createdOn: new Date().toISOString(),
  });
  await writeJsonFile(ctx.paths.thoughtFile, thoughts);
  return ok('Thought recorded');
}

// ─── Project info handlers ────────────────────────────────────────────────

export async function projectInfo(ctx: McpContext): Promise<ToolResult> {
  const projectFileContent = await readTextFile(ctx.paths.projectFile);
  const mdContent = await readTextFile(ctx.paths.infoFile);
  const parts: string[] = [];
  if (projectFileContent) parts.push(`${BRAND.projectFile}:\n${projectFileContent}`);
  if (mdContent) parts.push(`info.md:\n${mdContent}`);
  return ok(parts.join('\n\n') || 'No project info available.');
}

export async function projectInfoUpdate(
  ctx: McpContext,
  args: {
    name?: string;
    description?: string;
    whoAmI?: string;
    tags?: string[];
  },
): Promise<ToolResult> {
  let existing: Record<string, unknown> = {};
  try {
    const raw = await readTextFile(ctx.paths.projectFile);
    if (raw.trim()) existing = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    /* create new */
  }
  if (args.name !== undefined) existing.name = args.name;
  if (args.description !== undefined) existing.description = args.description;
  if (args.whoAmI !== undefined) existing.whoAmI = args.whoAmI;
  if (args.tags !== undefined) existing.tags = args.tags;
  if (!existing.created) existing.created = new Date().toISOString();
  await fs.mkdir(path.dirname(ctx.paths.projectFile), { recursive: true });
  await fs.writeFile(
    ctx.paths.projectFile,
    JSON.stringify(existing, null, 2),
    'utf-8',
  );
  return ok('Project info updated');
}

// ─── Idea handlers ────────────────────────────────────────────────────────

export async function ideaList(ctx: McpContext): Promise<ToolResult> {
  const ideas = await readJsonFile(ctx.paths.ideasFile);
  return ok(JSON.stringify(ideas, null, 2));
}

export async function ideaAdd(
  ctx: McpContext,
  args: { title: string; description?: string; tags?: string[] },
): Promise<ToolResult> {
  const ideas = await readJsonFile(ctx.paths.ideasFile);
  const id = uuidv4();
  ideas.push({
    id,
    title: args.title,
    description: args.description ?? '',
    createdOn: new Date().toISOString(),
    tags: args.tags ?? [],
  });
  await writeJsonFile(ctx.paths.ideasFile, ideas);
  return ok(`Idea "${args.title}" added (ID: ${id})`);
}

export async function ideaUpdate(
  ctx: McpContext,
  args: {
    id: string;
    title?: string;
    description?: string;
    tags?: string[];
  },
): Promise<ToolResult> {
  const ideas = await readJsonFile<Record<string, unknown>>(
    ctx.paths.ideasFile,
  );
  const idx = ideas.findIndex((i) => i.id === args.id);
  if (idx === -1) return err(`Idea ${args.id} not found`);
  const clean = Object.fromEntries(
    Object.entries(args).filter(
      ([, v]) => v !== undefined && (v as string) !== 'id',
    ),
  );
  delete clean.id;
  ideas[idx] = { ...ideas[idx], ...clean };
  await writeJsonFile(ctx.paths.ideasFile, ideas);
  return ok('Idea updated');
}

export async function ideaDelete(
  ctx: McpContext,
  args: { id: string },
): Promise<ToolResult> {
  const ideas = await readJsonFile<Record<string, unknown>>(
    ctx.paths.ideasFile,
  );
  const filtered = ideas.filter((i) => i.id !== args.id);
  if (filtered.length === ideas.length) return err(`Idea ${args.id} not found`);
  await writeJsonFile(ctx.paths.ideasFile, filtered);
  return ok('Idea deleted');
}

// ─── Secret handlers ─────────────────────────────────────────────────────

export async function secretList(ctx: McpContext): Promise<ToolResult> {
  const secrets = await readJsonFile(ctx.paths.secretsFile);
  return ok(JSON.stringify(secrets, null, 2));
}

export async function secretAdd(
  ctx: McpContext,
  args: { text: string },
): Promise<ToolResult> {
  const secrets = await readJsonFile(ctx.paths.secretsFile);
  const id = uuidv4();
  secrets.push({ id, text: args.text, createdOn: new Date().toISOString() });
  await writeJsonFile(ctx.paths.secretsFile, secrets);
  const thoughts = await readJsonFile<Record<string, unknown>>(
    ctx.paths.thoughtFile,
  );
  const cleaned = thoughts.filter((t) => String(t.thought ?? '') !== args.text);
  if (cleaned.length !== thoughts.length)
    await writeJsonFile(ctx.paths.thoughtFile, cleaned);
  return ok(`Secret recorded (ID: ${id}). Removed from thought log.`);
}

// ─── Standup handlers ────────────────────────────────────────────────────

export async function standupList(ctx: McpContext): Promise<ToolResult> {
  const standups = await readJsonFile(ctx.paths.standupFile);
  return ok(JSON.stringify(standups, null, 2));
}

export async function standupGenerate(
  ctx: McpContext,
  args: { startDate?: string; endDate?: string },
): Promise<ToolResult> {
  const now = new Date();
  const end = args.endDate ? new Date(args.endDate) : now;
  const start = args.startDate
    ? new Date(args.startDate)
    : new Date(new Date(end).setDate(end.getDate() - 1));
  const startStr = start.toISOString().split('T')[0];
  const endStr = end.toISOString().split('T')[0];

  const todos = await readJsonFile<Record<string, unknown>>(
    ctx.paths.todoFile,
  );
  const events = await readJsonFile<Record<string, unknown>>(
    ctx.paths.calFile,
  );

  const { tasks } = await taskService.list(ctx.taskDirs);
  const today = new Date().toISOString().split('T')[0];
  const { done: doneItems, inProgress: ipItems, blocked: blockedItems, comingUp: comingUpItems } = buildStandupSections(todos, tasks, startStr, endStr, today);
  const rangeEvents = events.filter((e) => {
    const eDate = String(e.start ?? '').split('T')[0];
    return eDate >= startStr && eDate <= endStr;
  });
  const eventItems = rangeEvents.map((e) => `${e.title} (${e.start})`);

  const rangeLabel = startStr === endStr ? endStr : `${startStr} → ${endStr}`;
  const sections = [
    `## Standup for ${rangeLabel}`,
    `### Done\n${doneItems.length ? doneItems.map((i) => `- ${i}`).join('\n') : '- (none)'}`,
    `### In Progress\n${ipItems.length ? ipItems.map((i) => `- ${i}`).join('\n') : '- (none)'}`,
    `### Blocked\n${blockedItems.length ? blockedItems.map((i) => `- ${i}`).join('\n') : '- (none)'}`,
    `### Coming up (next 7 days)\n${comingUpItems.length ? comingUpItems.map((i) => `- ${i}`).join('\n') : '- (none)'}`,
    `### Events\n${eventItems.length ? eventItems.map((i) => `- ${i}`).join('\n') : '- (none)'}`,
  ];
  const summary = sections.join('\n\n');

  const standups = await readJsonFile<Record<string, unknown>>(
    ctx.paths.standupFile,
  );
  const existingIdx = standups.findIndex((s) => s.date === endStr);
  const entry = {
    id: existingIdx >= 0 ? (standups[existingIdx].id as string) : uuidv4(),
    date: endStr,
    startDate: startStr,
    endDate: endStr,
    summary,
    done: doneItems,
    inProgress: ipItems,
    blocked: blockedItems,
    comingUp: comingUpItems,
    events: eventItems,
    createdOn:
      existingIdx >= 0
        ? (standups[existingIdx].createdOn as string)
        : new Date().toISOString(),
  };
  if (existingIdx >= 0) standups[existingIdx] = entry;
  else standups.push(entry);
  await writeJsonFile(ctx.paths.standupFile, standups);
  return ok(summary);
}

export async function standupDelete(
  ctx: McpContext,
  args: { id: string },
): Promise<ToolResult> {
  const standups = await readJsonFile<Record<string, unknown>>(
    ctx.paths.standupFile,
  );
  const filtered = standups.filter((s) => s.id !== args.id);
  if (filtered.length === standups.length)
    return err(`Standup ${args.id} not found`);
  await writeJsonFile(ctx.paths.standupFile, filtered);
  return ok('Standup deleted');
}

// ─── Project discovery handlers ───────────────────────────────────────────

export async function projectList(ctx: McpContext): Promise<ToolResult> {
  if (ctx.scanRoots.length === 0) return err('No root path configured');
  const tree = await scanRootsMerged(ctx.scanRoots, ctx.scanProjectTree);
  return ok(JSON.stringify(tree, null, 2));
}

export async function projectSetActive(
  ctx: McpContext,
  args: { path: string },
): Promise<ToolResult> {
  if (ctx.setActiveProject) {
    if (!path.isAbsolute(args.path) || !(await isProjectDirectory(args.path))) {
      return err(
        `"${args.path}" is not a project: it must be an absolute path to a folder containing ${BRAND.projectFile}. Use project_list to find projects.`,
      );
    }
    ctx.setActiveProject(args.path);
    return ok(`Active project set to "${args.path}"`);
  }
  return err('Cannot change active project in this context');
}

// ─── Tool registry: schema + handler (mcp-tools-style: most complete) ─────
// Schemas match mcp-tools.ts: .describe() on params + richer tool descriptions.

const recurrenceSchema = z
  .object({
    frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
    interval: z.number().optional().describe('Repeat every N frequency units'),
    endDate: z.string().optional().describe('Recurrence end date ISO'),
  })
  .optional()
  .describe('Recurrence rule');

const relatedContactSchema = z.object({
  relatedContactId: z.string(),
  relationship: z.string(),
});

const todoLinkSchema = z.object({ url: z.string().describe('http, https or mailto URL'), title: z.string().optional() });

const toolsImpl = {
  ...taskTools,
  ...inboxTools,
  calendar_list_events: {
    description: 'List all calendar events',
    schema: {},
    handler: requireProject(calendarListEvents),
  },
  calendar_add_event: {
    description: 'Add a new calendar event',
    schema: {
      title: z.string().describe('Event title'),
      description: z.string().optional().default('').describe('Event description'),
      start: z.string().describe('Start date/time ISO string'),
      end: z.string().describe('End date/time ISO string'),
      allDay: z.boolean().optional().default(false).describe('All-day event'),
      recurrence: recurrenceSchema,
    },
    handler: requireProject(calendarAddEvent),
  },
  calendar_update_event: {
    description: 'Update an existing calendar event',
    schema: {
      id: z.string().describe('Event ID'),
      title: z.string().optional().describe('New title'),
      description: z.string().optional().describe('New description'),
      start: z.string().optional().describe('New start'),
      end: z.string().optional().describe('New end'),
      allDay: z.boolean().optional().describe('New all-day flag'),
      recurrence: recurrenceSchema,
    },
    handler: requireProject(calendarUpdateEvent),
  },
  calendar_delete_event: {
    description: 'Delete a calendar event',
    schema: { id: z.string().describe('Event ID') },
    handler: requireProject(calendarDeleteEvent),
  },
  todo_list_tasks: {
    description: 'List to-dos (task files plus any older to-dos not yet imported), optionally filter by status and/or date range. Read-only.',
    schema:   {
      status: z.enum(['created', 'blocked', 'done']).optional().describe('Filter by status'),
      startDate: z.string().optional().describe('Only tasks with dueDate >= this ISO date (inclusive)'),
      endDate: z.string().optional().describe('Only tasks with dueDate <= this ISO date (inclusive)'),
    },
    handler: requireProject(todoListTasks),
  },
  todo_add_task: {
    description: `Propose a new to-do. Creates a task proposal the user must approve; nothing is added until they apply it. ${NOT_APPLIED_TODO}`,
    schema: {
      title: z.string().describe('Task title'),
      description: z.string().optional().default('').describe('Description'),
      dueDate: z.string().optional().default('').describe('Due date ISO'),
      status: z.enum(['created', 'blocked', 'done']).optional().default('created').describe('Status'),
      links: z.array(todoLinkSchema).optional().describe('Links to attach (documents, tickets, threads). http, https or mailto only.'),
    },
    handler: requireProject(todoAddTask),
  },
  todo_update_task: {
    description: `Propose changes to a to-do (it must have been imported into Tasks). Nothing changes until the user applies it. ${NOT_APPLIED_TODO}`,
    schema: {
      id: z.string().describe('Task ID'),
      title: z.string().optional().describe('New title'),
      description: z.string().optional().describe('New description'),
      dueDate: z.string().optional().describe('New due date'),
      status: z.enum(['created', 'blocked', 'done']).optional().describe('New status'),
      links: z.array(todoLinkSchema).optional().describe('Replaces ALL attached links. Pass the full list you want to keep.'),
    },
    handler: requireProject(todoUpdateTask),
  },
  todo_delete_task: {
    description: `Propose deleting a to-do. The user must approve and confirm twice. ${NOT_APPLIED_TODO}`,
    schema: { id: z.string().describe('Task ID') },
    handler: requireProject(todoDeleteTask),
  },
  contact_list: {
    description: 'List all contacts',
    schema: {},
    handler: requireProject(contactList),
  },
  contact_search: {
    description: 'Search contacts by name (partial, case-insensitive). Use BEFORE contact_add to check duplicates.',
    schema: { query: z.string().describe('Search query') },
    handler: requireProject(contactSearch),
  },
  contact_add: {
    description: 'Add a new contact. Checks for duplicates by name first.',
    schema: {
      name: z.string().describe('Contact name'),
      title: z.string().optional().default('').describe('Title/role'),
      info: z.string().optional().default('').describe('Additional info'),
      relatedContacts: z.array(relatedContactSchema).optional().default([]).describe('Related contacts'),
    },
    handler: requireProject(contactAdd),
  },
  contact_update: {
    description: 'Update an existing contact',
    schema: {
      id: z.string().describe('Contact ID'),
      name: z.string().optional().describe('New name'),
      title: z.string().optional().describe('New title'),
      info: z.string().optional().describe('New info (appended)'),
      relatedContacts: z.array(relatedContactSchema).optional().describe('Related contacts'),
    },
    handler: requireProject(contactUpdate),
  },
  contact_delete: {
    description: 'Delete a contact',
    schema: { id: z.string().describe('Contact ID') },
    handler: requireProject(contactDelete),
  },
  thought_list: {
    description: 'List all recorded thoughts',
    schema: {},
    handler: requireProject(thoughtList),
  },
  thought_add: {
    description: 'Add a new thought entry. actionsTriggered is recorded automatically from the tools that run while a thought is processed; normally leave it empty.',
    schema: {
      thought: z.string().describe('The thought text'),
      actionsTriggered: z.array(z.string()).optional().default([]).describe('Tool names that ran because of this thought (set automatically; leave empty)'),
    },
    handler: requireProject(thoughtAdd),
  },
  project_info: {
    description: `Read the project info/context from ${BRAND.projectFile} and info.md`,
    schema: {},
    handler: requireProject(projectInfo),
  },
  project_info_update: {
    description: `Update the project identity file (${BRAND.projectFile})`,
    schema: {
      name: z.string().optional().describe('Project name'),
      description: z.string().optional().describe('Project description'),
      whoAmI: z.string().optional().describe('Who am I in this project context'),
      tags: z.array(z.string()).optional().describe('Project tags'),
    },
    handler: requireProject(projectInfoUpdate),
  },
  idea_list: {
    description: 'List all ideas',
    schema: {},
    handler: requireProject(ideaList),
  },
  idea_add: {
    description: 'Add a new half-baked idea',
    schema: {
      title: z.string().describe('Idea title'),
      description: z.string().optional().default('').describe('Description'),
      tags: z.array(z.string()).optional().default([]).describe('Tags'),
    },
    handler: requireProject(ideaAdd),
  },
  idea_update: {
    description: 'Update an existing idea',
    schema: {
      id: z.string().describe('Idea ID'),
      title: z.string().optional().describe('New title'),
      description: z.string().optional().describe('New description'),
      tags: z.array(z.string()).optional().describe('New tags'),
    },
    handler: requireProject(ideaUpdate),
  },
  idea_delete: {
    description: 'Delete an idea',
    schema: { id: z.string().describe('Idea ID') },
    handler: requireProject(ideaDelete),
  },
  secret_list: {
    description: 'List all secrets (private thoughts)',
    schema: {},
    handler: requireProject(secretList),
  },
  secret_add: {
    description: 'Add a private secret thought (never used for document generation). Automatically removes the matching entry from thoughts.json.',
    schema: { text: z.string().describe('The secret text') },
    handler: requireProject(secretAdd),
  },
  standup_list: {
    description: 'List all saved standups',
    schema: {},
    handler: requireProject(standupList),
  },
  standup_generate: {
    description: 'Generate and save a standup update. ALWAYS call this when the user asks for a standup, daily update, status report, or daily summary.',
    schema: {
      startDate: z.string().optional().describe('Start of date range for tasks/events to consider (ISO date, inclusive). Defaults to yesterday.'),
      endDate: z.string().optional().describe('End of date range for tasks/events to consider (ISO date, inclusive). Defaults to today.'),
    },
    handler: requireProject(standupGenerate),
  },
  standup_delete: {
    description: 'Delete a standup entry',
    schema: { id: z.string().describe('Standup ID to delete') },
    handler: requireProject(standupDelete),
  },
  project_list: {
    description: 'List all available projects (recursive tree with nested projects)',
    schema: {},
    handler: projectList,
    skipProjectCheck: true,
  },
  project_set_active: {
    description: 'Set the active project by path',
    schema: { path: z.string().describe('Absolute path to the project folder') },
    handler: projectSetActive,
    skipProjectCheck: true,
  },
} as const;

export const tools = toolsImpl as unknown as Record<string, McpTool>;
