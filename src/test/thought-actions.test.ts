import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ACTION_TOOLS, NON_ACTION_TOOLS, actionNameFor, createActionRecorder,
  persistThoughtActions, trackThought, withActionRecording,
} from '../main/thought-actions';
import { tools } from '../main/tool-handlers';
import { BRAND } from '../brand';

describe('tool classification', () => {
  it('classifies every registered tool exactly once', () => {
    const registered = Object.keys(tools);
    const unclassified = registered.filter((n) => !ACTION_TOOLS.has(n) && !NON_ACTION_TOOLS.has(n));
    expect(unclassified).toEqual([]);
    expect([...ACTION_TOOLS].filter((n) => NON_ACTION_TOOLS.has(n))).toEqual([]);
    expect([...ACTION_TOOLS, ...NON_ACTION_TOOLS].filter((n) => !registered.includes(n))).toEqual([]);
  });
});

describe('actionNameFor', () => {
  it.each([
    ['todo_add_task', 'todo_add_task'],
    [`mcp__${BRAND.slug}__todo_add_task`, 'todo_add_task'],
    [`mcp_${BRAND.slug.replace(/-/g, '_')}_contact_add`, 'contact_add'],
    [`${BRAND.slug}_calendar_add_event`, 'calendar_add_event'],
    [`${BRAND.slug}.idea_add`, 'idea_add'],
  ])('%s -> %s', (raw, expected) => expect(actionNameFor(raw)).toBe(expected));

  it('ignores read-only tools, thought_add, other servers and unknown tools', () => {
    for (const raw of ['todo_list_tasks', `mcp__${BRAND.slug}__thought_add`, 'mcp__other__todo_add_task', 'Bash', 'my_todo_add_task', '']) {
      expect(actionNameFor(raw)).toBeNull();
    }
  });
});

describe('createActionRecorder', () => {
  it('records distinct actions in first-run order and ignores other messages', () => {
    const r = createActionRecorder();
    r.observe({ type: 'text', text: 'hi' });
    r.observe({ type: 'tool_use', id: '1', tool: `mcp__${BRAND.slug}__contact_list`, input: {} });
    r.observe({ type: 'tool_use', id: '2', tool: `mcp__${BRAND.slug}__todo_add_task`, input: {} });
    r.observe({ type: 'tool_use', id: '3', tool: `mcp__${BRAND.slug}__contact_add`, input: {} });
    r.observe({ type: 'tool_use', id: '4', tool: `mcp__${BRAND.slug}__todo_add_task`, input: {} });
    r.observe(null);
    expect(r.actions()).toEqual(['todo_add_task', 'contact_add']);
  });

  it('drops a call whose result reported an error, but keeps another successful call of the same tool', () => {
    const r = createActionRecorder();
    r.observe({ type: 'tool_use', id: 'a', tool: 'todo_add_task', input: {} });
    r.observe({ type: 'tool_result', id: 'a', output: 'boom', isError: true });
    expect(r.actions()).toEqual([]);
    r.observe({ type: 'tool_use', id: 'b', tool: 'todo_add_task', input: {} });
    r.observe({ type: 'tool_use', id: 'c', tool: 'todo_add_task', input: {} });
    r.observe({ type: 'tool_result', id: 'b', output: 'x', isError: true });
    expect(r.actions()).toEqual(['todo_add_task']);
  });
});

describe('persistence', () => {
  const setup = (entries: object[]) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thought-actions-'));
    const file = path.join(dir, 'thoughts.json');
    fs.writeFileSync(file, JSON.stringify(entries));
    return file;
  };
  const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf-8'));

  it('merges actions into the matching entry only, without duplicates', async () => {
    const file = setup([
      { thought: 'a', actionsTriggered: [], createdOn: '1' },
      { thought: 'b', actionsTriggered: ['contact_add'], createdOn: '2' },
    ]);
    expect(await persistThoughtActions(file, { thought: 'b', createdOn: '2' }, ['contact_add', 'todo_add_task'])).toBe(true);
    expect(read(file)).toEqual([
      { thought: 'a', actionsTriggered: [], createdOn: '1' },
      { thought: 'b', actionsTriggered: ['contact_add', 'todo_add_task'], createdOn: '2' },
    ]);
  });

  it('reports false when the entry is gone or there is nothing to record', async () => {
    const file = setup([{ thought: 'a', actionsTriggered: [], createdOn: '1' }]);
    expect(await persistThoughtActions(file, { thought: 'secret', createdOn: '9' }, ['secret_add'])).toBe(false);
    expect(await persistThoughtActions(file, { thought: 'a', createdOn: '1' }, [])).toBe(false);
    expect(read(file)[0].actionsTriggered).toEqual([]);
  });

  it('records end to end through the send wrapper and passes messages through unchanged', async () => {
    const file = setup([{ thought: 'call Ann', actionsTriggered: [], createdOn: 't' }]);
    trackThought('k', file, { thought: 'call Ann', createdOn: 't' });
    const sent: unknown[][] = [];
    const send = withActionRecording('k', (...a) => { sent.push(a); }, 'ai:message', 'ai:done');
    const use = { type: 'tool_use', id: '1', tool: `mcp__${BRAND.slug}__contact_add`, input: {} };
    send('ai:message', use);
    send('ai:done', { type: 'result' });
    await vi.waitFor(() => expect(read(file)[0].actionsTriggered).toEqual(['contact_add']));
    expect(sent).toEqual([['ai:message', use], ['ai:done', { type: 'result' }]]);
  });

  it('passes through untouched for untracked keys', () => {
    const sent: unknown[][] = [];
    withActionRecording('nobody', (...a) => { sent.push(a); }, 'ai:message', 'ai:done')('ai:done', 1);
    expect(sent).toEqual([['ai:done', 1]]);
  });
});
