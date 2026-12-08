import { z } from 'zod';
import { TASK_PRIORITIES, TASK_REPEATS, UNASSIGNED, groupByAssignee, memberKey, type Proposal, type Task } from '../../shared/tasks';
import { buildStatusReport, renderReportMarkdown } from '../../shared/report';
import type { McpContext, McpTool, ToolResult } from '../tool-handlers';
import { taskService } from './index';

/**
 * Task tools for agents. Reading is free. Every change is a *proposal*: the
 * tools below cannot write a task, and there is deliberately no "apply" tool.
 * The user reviews and applies proposals inside the app.
 */

const ok = (text: string): ToolResult => ({ content: [{ type: 'text', text }] });
const err = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true });
const json = (value: unknown) => ok(JSON.stringify(value, null, 2));

const NOT_APPLIED = 'Nothing has been changed yet: the user must review and apply it in FalconPM (Tasks → Proposals).';

const summary = (t: Task) => ({
  id: t.id, title: t.title, status: t.status, assignee: t.assignee || null, due: t.due || null, priority: t.priority || null,
  tags: t.tags, links: t.links, scope: t.scope, file: t.file, updated: t.updated,
  remind: t.remind || null, repeat: t.repeat || null, parent: t.parent || null, blockedBy: t.blockedBy, completed: t.completed || null,
});

const proposalView = (p: Proposal) => ({ id: p.id, kind: p.kind, scope: p.scope, taskId: p.taskId, title: p.title, summary: p.summary, proposedBy: p.proposedBy, expiresAt: p.expiresAt });

const scopeSchema = z.enum(['project', 'team']).describe('project = this project\'s tasks folder, team = the shared team folder');
const linkSchema = z.object({ url: z.string().describe('http, https or mailto URL'), title: z.string().optional() });
const fields = {
  title: z.string().optional(),
  status: z.string().optional().describe('Status id. Built in: todo (To do), doing (In progress), blocked, done. The team may define more in tasksConfig.json; An unknown id is rejected with the list of valid ids.'),
  assignee: z.string().optional().describe('Team member name; use task_members to reuse an existing spelling. Empty string unassigns.'),
  due: z.string().optional().describe('YYYY-MM-DD, or empty string to clear'),
  priority: z.enum([...TASK_PRIORITIES, '']).optional(),
  tags: z.array(z.string()).optional().describe('Replaces all tags'),
  body: z.string().optional().describe('Markdown notes. Replaces the whole body.'),
  remind: z.string().optional().describe('Reminder for the assignee, local time YYYY-MM-DDTHH:MM, or empty string to clear'),
  repeat: z.enum([...TASK_REPEATS, '']).optional().describe('Recurrence. Finishing the task creates the next one. Empty string stops repeating.'),
  parent: z.string().optional().describe('Id of the task this is a subtask of, or empty string for none'),
  blockedBy: z.array(z.string()).optional().describe('Ids of tasks that must finish first. Replaces the list.'),
};

type Args = Record<string, unknown>;
const proposedBy = (ctx: McpContext) => ctx.clientName || 'agent';

function proposed(result: Awaited<ReturnType<typeof taskService.proposeCreate>>): ToolResult {
  if (!result.ok) return err(result.error);
  return ok(`Proposal ${result.proposal.id} created: ${result.proposal.summary}. ${NOT_APPLIED}`);
}

export const taskTools: Record<string, McpTool> = {
  task_list: {
    description: 'List tasks (one markdown file each) from the project and team folders. Read-only. Done tasks are left out unless includeDone is true.',
    skipProjectCheck: true,
    schema: {
      status: z.string().optional().describe('Status id, for example todo, doing, blocked, done, or a custom one from tasksConfig.json'),
      assignee: z.string().optional().describe('Only this member (case-insensitive); "unassigned" for tasks without one'),
      tag: z.string().optional(),
      scope: scopeSchema.optional(),
      dueBefore: z.string().optional().describe('Only tasks due on or before this YYYY-MM-DD date'),
      includeDone: z.boolean().optional(),
    },
    handler: async (ctx, raw) => {
      const a = (raw ?? {}) as Args;
      const { tasks, problems } = await taskService.list(ctx.taskDirs);
      const who = typeof a.assignee === 'string' ? (a.assignee.trim().toLowerCase() === UNASSIGNED.toLowerCase() ? '' : memberKey(a.assignee)) : undefined;
      const filtered = tasks.filter((t) =>
        (a.status ? t.status === a.status : a.includeDone === true || t.status !== 'done') &&
        (who === undefined || memberKey(t.assignee) === who) &&
        (!a.tag || t.tags.includes(String(a.tag))) &&
        (!a.scope || t.scope === a.scope) &&
        (!a.dueBefore || (t.due !== '' && t.due.slice(0, 10) <= String(a.dueBefore))));
      return json({ count: filtered.length, tasks: filtered.map(summary), unreadableFiles: problems });
    },
  },

  task_get: {
    description: 'Get one task including its markdown notes. Read-only.',
    skipProjectCheck: true,
    schema: { id: z.string(), scope: scopeSchema.optional() },
    handler: async (ctx, raw) => {
      const a = raw as { id: string; scope?: 'project' | 'team' };
      const found = await taskService.locate(ctx.taskDirs, a.id, a.scope);
      if (!found.ok) return err(found.error);
      return json({ ...summary(found.found.task), created: found.found.task.created, notes: found.found.task.body, comments: found.found.task.comments });
    },
  },

  task_members: {
    description: 'List team members who have open tasks, with counts per status. Use these spellings when assigning. Read-only.',
    skipProjectCheck: true,
    schema: {},
    handler: async (ctx) => {
      const { tasks } = await taskService.list(ctx.taskDirs);
      return json(groupByAssignee(tasks).map((c) => ({
        assignee: c.assignee === UNASSIGNED ? null : c.assignee,
        open: c.tasks.length,
        blocked: c.tasks.filter((t) => t.status === 'blocked').length,
        doing: c.tasks.filter((t) => t.status === 'doing').length,
      })));
    },
  },

  task_report: {
    description: 'Weekly status or stand-up report built from the board: done in the period (by completion date), in progress, blocked, overdue and due soon, grouped by member. Returns markdown. Read-only.',
    skipProjectCheck: true,
    schema: { days: z.number().int().min(1).max(90).optional().describe('Look-back and look-ahead window in days. Default 7.') },
    handler: async (ctx, raw) => {
      const days = typeof (raw as Args | undefined)?.days === 'number' ? ((raw as Args).days as number) : 7;
      const { tasks } = await taskService.list(ctx.taskDirs);
      return ok(renderReportMarkdown(buildStatusReport(tasks, new Date(), { days })));
    },
  },

  task_list_proposals: {
    description: 'List changes waiting for the user to approve (pending), and what happened to recent proposals (recent: applied, rejected, expired, or stale with the reason). Check this before proposing the same change again, and do not re-propose something the user rejected. Read-only.',
    skipProjectCheck: true,
    schema: {},
    handler: async () => json({ pending: taskService.listProposals().map(proposalView), recent: taskService.recentOutcomes() }),
  },

  task_propose_create: {
    description: `Propose a NEW task. This does not create anything: it queues a proposal the user must approve. ${NOT_APPLIED}`,
    skipProjectCheck: true,
    schema: { ...fields, title: z.string(), scope: scopeSchema.optional().default('project'), links: z.array(linkSchema).optional().describe('Links to attach (documents, tickets, threads)') },
    handler: async (ctx, raw) => {
      const a = raw as Args & { scope?: 'project' | 'team'; title: string };
      return proposed(await taskService.proposeCreate(ctx.taskDirs, a.scope ?? 'project', a as never, proposedBy(ctx)));
    },
  },

  task_propose_update: {
    description: `Propose changes to an existing task (only the fields you pass change). This does not edit the task: it queues a proposal. ${NOT_APPLIED}`,
    skipProjectCheck: true,
    schema: {
      ...fields,
      id: z.string(),
      scope: scopeSchema.optional(),
      addLinks: z.array(linkSchema).optional().describe('Links to add (existing links are kept)'),
      removeLinks: z.array(z.string()).optional().describe('URLs of links to remove'),
      appendBody: z.string().optional().describe('Markdown to add to the end of the notes without replacing them'),
      addComment: z.string().optional().describe('Add one comment to the task history (recorded as coming from you)'),
    },
    handler: async (ctx, raw) => {
      const { id, scope, ...patch } = raw as Args & { id: string; scope?: 'project' | 'team' };
      if (patch.addComment) patch.commentBy = proposedBy(ctx);
      return proposed(await taskService.proposeUpdate(ctx.taskDirs, id, scope, patch as never, proposedBy(ctx)));
    },
  },

  task_propose_delete: {
    description: `Propose deleting a task. This deletes nothing: the user must approve and then confirm a second time. ${NOT_APPLIED}`,
    skipProjectCheck: true,
    schema: { id: z.string(), scope: scopeSchema.optional() },
    handler: async (ctx, raw) => {
      const { id, scope } = raw as { id: string; scope?: 'project' | 'team' };
      return proposed(await taskService.proposeDelete(ctx.taskDirs, id, scope, proposedBy(ctx)));
    },
  },
};
