import * as path from 'node:path';
import { BRAND } from '../brand';
import { readJsonFile, writeJsonFile } from './file-io';
import type { MessageCallback } from './providers/types';

/**
 * Deterministic recording of `Thought.actionsTriggered`.
 *
 * `actionsTriggered` lists the names of the AI tools (for example `todo_add_task`,
 * `contact_add`, `calendar_add_event`) that ran as a side effect of processing a thought.
 * It is not a tag list. Instead of asking the model to report its own actions, the engine
 * observes the `tool_use` / `tool_result` messages that every provider already emits for
 * the thought's session and stores the tools that actually ran.
 */

/** Tools that change project data. Only these are recorded as actions. */
export const ACTION_TOOLS: ReadonlySet<string> = new Set([
  'calendar_add_event', 'calendar_update_event', 'calendar_delete_event',
  'todo_add_task', 'todo_update_task', 'todo_delete_task',
  'contact_add', 'contact_update', 'contact_delete',
  'idea_add', 'idea_update', 'idea_delete',
  'secret_add',
  'standup_generate', 'standup_delete',
  'project_info_update',
  // Proposals are recorded too: the thought did ask for a change, even though the user still has to apply it.
  'task_propose_create', 'task_propose_update', 'task_propose_delete', 'task_propose_create_many', 'task_propose_update_many',
]);

/** Tools that only read, or that manage the session itself, and are never recorded. */
export const NON_ACTION_TOOLS: ReadonlySet<string> = new Set([
  'calendar_list_events', 'todo_list_tasks', 'contact_list', 'contact_search',
  'thought_list', 'thought_add', 'project_info', 'idea_list', 'secret_list',
  'standup_list', 'project_list', 'project_set_active',
  'task_list', 'task_get', 'task_members', 'task_list_proposals', 'task_report', 'inbox_list',
]);

const SEPARATOR = '[_.:/-]+';

function serverPrefix(slug: string): RegExp {
  const slugPattern = slug.replace(/[^a-zA-Z0-9]+/g, '[_-]?').replace(/^\[_-\]\?|\[_-\]\?$/g, '');
  return new RegExp(`^(?:mcp${SEPARATOR})?${slugPattern}${SEPARATOR}`, 'i');
}

/**
 * Maps a provider-specific tool name (`mcp__falcon-pm__todo_add_task`, `falcon_pm_todo_add_task`,
 * `todo_add_task`, ...) to a recorded action name, or null when it is not one of this
 * app's action tools. Names carrying another server's prefix are not matched.
 */
export function actionNameFor(rawTool: string, slug: string = BRAND.slug): string | null {
  if (ACTION_TOOLS.has(rawTool)) return rawTool;
  const prefix = serverPrefix(slug).exec(rawTool);
  if (!prefix) return null;
  const rest = rawTool.slice(prefix[0].length);
  return ACTION_TOOLS.has(rest) ? rest : null;
}

export interface ActionRecorder {
  /** Feed every message sent on the conversation's message channel. */
  observe(message: unknown): void;
  /** Distinct action names in the order they first ran. */
  actions(): string[];
}

export function createActionRecorder(slug: string = BRAND.slug): ActionRecorder {
  const ran: { id: string; name: string }[] = [];
  return {
    observe(message) {
      if (!message || typeof message !== 'object') return;
      const m = message as Record<string, unknown>;
      if (m.type === 'tool_use' && typeof m.tool === 'string') {
        const name = actionNameFor(m.tool, slug);
        if (name) ran.push({ id: typeof m.id === 'string' ? m.id : '', name });
      } else if (m.type === 'tool_result' && m.isError === true && typeof m.id === 'string' && m.id) {
        const i = ran.findIndex((r) => r.id === m.id);
        if (i >= 0) ran.splice(i, 1);
      }
    },
    actions: () => [...new Set(ran.map((r) => r.name))],
  };
}

interface TrackedThought {
  recorder: ActionRecorder;
  thoughtsPath: string;
  createdOn: string;
  thought: string;
}

const tracked = new Map<string, TrackedThought>();

/** Merge `actions` into the matching entry of `thoughts.json`. Returns false if the entry is gone (for example moved to secrets). */
export async function persistThoughtActions(
  thoughtsPath: string,
  match: { createdOn: string; thought: string },
  actions: string[],
): Promise<boolean> {
  if (actions.length === 0) return false;
  const thoughts = await readJsonFile<Record<string, unknown>>(thoughtsPath);
  const entry = thoughts.find((t) => t.createdOn === match.createdOn && t.thought === match.thought);
  if (!entry) return false;
  const existing = Array.isArray(entry.actionsTriggered) ? entry.actionsTriggered.map(String) : [];
  const merged = [...new Set([...existing, ...actions])];
  if (merged.length === existing.length) return true;
  entry.actionsTriggered = merged;
  await writeJsonFile(thoughtsPath, thoughts);
  return true;
}

/** Start observing the session `key` for the thought just appended to `thoughtsPath`. */
export function trackThought(key: string, thoughtsPath: string, entry: { createdOn: string; thought: string }) {
  tracked.set(key, { recorder: createActionRecorder(), thoughtsPath, ...entry });
}

export function untrackThought(key: string) {
  tracked.delete(key);
}

/**
 * Wraps a conversation `send` so tool activity is recorded while messages pass through
 * unchanged. The collected actions are written to the thought when the turn completes.
 * A no-op wrapper when `key` is not tracked (for example a document chat without a thought).
 */
export function withActionRecording(
  key: string,
  send: MessageCallback,
  messageChannel: string,
  doneChannel: string,
): MessageCallback {
  return (channel, ...args) => {
    const t = tracked.get(key);
    if (t) {
      if (channel === messageChannel) t.recorder.observe(args[0]);
      else if (channel === doneChannel) {
        persistThoughtActions(t.thoughtsPath, t, t.recorder.actions())
          .catch((err: unknown) => console.error(`Failed to record thought actions in ${path.basename(t.thoughtsPath)}:`, err));
      }
    }
    send(channel, ...args);
  };
}
