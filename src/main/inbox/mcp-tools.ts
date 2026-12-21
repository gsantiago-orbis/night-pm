import { z } from 'zod';
import { sortInbox, type InboxItem } from '../../shared/inbox';
import type { McpTool, ToolResult } from '../tool-handlers';
import { inboxRootFor, listInbox } from './inbox-store';

/**
 * Read-only inbox access for agents. There is no tool to mark anything read: read state belongs to the person,
 * and is set in the app. Events are written by the app when a task change is saved or a proposal is applied.
 */

const ok = (text: string): ToolResult => ({ content: [{ type: 'text', text }] });

const view = (i: InboxItem) => ({
  id: i.id, kind: i.kind, read: i.read, recipient: i.recipient, by: i.by || null, at: i.at,
  taskId: i.taskId, taskTitle: i.taskTitle, scope: i.scope, where: i.where ?? null, excerpt: i.excerpt ?? null, link: i.link ?? null,
});

export const inboxTools: Record<string, McpTool> = {
  inbox_list: {
    description: 'List one person\'s inbox: where they were @mentioned in task comments or notes, and links added to tasks assigned to them. Read-only. Newest first.',
    skipProjectCheck: true,
    schema: {
      person: z.string().min(1).max(200).describe('The person, as written in tasks (for example their assignee name). Several spellings can be given comma-separated.'),
      unreadOnly: z.boolean().optional().describe('Only items not yet marked read on any of their devices'),
      limit: z.number().int().min(1).max(500).optional().describe('Default 50'),
    },
    handler: async (ctx, raw) => {
      const a = (raw ?? {}) as { person?: string; unreadOnly?: boolean; limit?: number };
      const ids = String(a.person ?? '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
      const roots = [
        ...(ctx.taskDirs.project ? [inboxRootFor(ctx.taskDirs.project, 'project')] : []),
        ...(ctx.taskDirs.team ? [inboxRootFor(ctx.taskDirs.team, 'team')] : []),
      ];
      const items = sortInbox((await Promise.all(roots.map((r) => listInbox(r, ids).catch(() => [] as InboxItem[])))).flat());
      const shown = items.filter((i) => !a.unreadOnly || !i.read).slice(0, a.limit ?? 50);
      return ok(JSON.stringify({ count: shown.length, unread: items.filter((i) => !i.read).length, items: shown.map(view) }, null, 2));
    },
  },
};
