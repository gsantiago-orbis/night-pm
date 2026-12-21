import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ArrowLeft } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DEFAULT_STATUSES, TASK_PRIORITIES, TASK_REPEATS, relationProblem, type StatusDef, type Task, type TaskPriority, type TaskRepeat, type TaskScope, type TaskStatus } from '../../../shared/tasks';
import { LinksField, useLinksDraft } from './LinksField';
import { MentionTextarea } from './MentionTextarea';
import { MentionText } from './MentionText';
import { displayActor, rosterOf } from '../../../shared/inbox';

export interface NewTaskDefaults {
  scope: TaskScope;
  status?: TaskStatus;
  assignee?: string;
}

interface TaskEditorProps {
  /** The task being edited, or undefined to create one. */
  task?: Task;
  defaults?: NewTaskDefaults;
  members: string[];
  statuses?: readonly StatusDef[];
  /** Every task, for choosing a parent or dependencies. */
  allTasks?: Task[];
  /** The user's own name, recorded on comments they add. */
  myName?: string;
  /** Open at this comment (its `at`), scrolled into view and highlighted: the one an inbox item is about. */
  focusComment?: string;
  /** Folders that exist, so a new task can only go somewhere real. */
  scopes: { project: boolean; team: boolean };
  onClose: () => void;
}

const NO_PRIORITY = 'none';
const NO_PARENT = 'none';
const NO_REPEAT = 'none';

function parseTags(text: string): string[] {
  return [...new Set(text.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean))];
}

export function TaskEditor({ task, defaults, members, statuses = DEFAULT_STATUSES, allTasks = [], myName = '', focusComment, scopes, onClose }: TaskEditorProps) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? defaults?.status ?? 'todo');
  const [assignee, setAssignee] = useState(task?.assignee ?? defaults?.assignee ?? '');
  // A new task is created by the user unless they name someone else; an existing task keeps what it has.
  const [createdBy, setCreatedBy] = useState(task ? task.createdBy : (myName.split(/[,;\n]/)[0] ?? '').trim());
  const [due, setDue] = useState(task?.due ? task.due.slice(0, 10) : '');
  const [priority, setPriority] = useState<TaskPriority | ''>(task?.priority ?? '');
  const [tags, setTags] = useState((task?.tags ?? []).join(', '));
  const [body, setBody] = useState(task?.body ?? '');
  const [remind, setRemind] = useState(task?.remind ?? '');
  const [repeat, setRepeat] = useState<TaskRepeat | ''>(task?.repeat ?? '');
  const [parent, setParent] = useState(task?.parent ?? '');
  const [blockedBy, setBlockedBy] = useState<string[]>(task?.blockedBy ?? []);
  const [comment, setComment] = useState('');
  // Everyone the board knows, for @mention suggestions: assignees, creators, comment authors and the user.
  const myNames = useMemo(() => myName.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean), [myName]);
  const people = useMemo(() => rosterOf(allTasks, [...members, ...myNames]), [allTasks, members, myNames]);
  const focusRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focusComment) focusRef.current?.scrollIntoView?.({ block: 'center' });
  }, [focusComment]);
  const linksDraft = useLinksDraft(task?.links ?? []);
  const [scope, setScope] = useState<TaskScope>(task?.scope ?? defaults?.scope ?? (scopes.project ? 'project' : 'team'));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Only tasks from the same folder can be related, and never one that would make a loop.
  const candidates = allTasks.filter((t) => t.scope === scope && t.id !== task?.id);
  const parents = candidates.filter((t) => !task || !relationProblem(allTasks, task.id, [], t.id));
  const dependencies = candidates.filter((t) => !task || !relationProblem(allTasks, task.id, [t.id], ''));

  async function save() {
    if (!title.trim()) {
      setError('A title is required.');
      return;
    }
    const finalLinks = linksDraft.finalize();
    if (!finalLinks) return;
    setSaving(true);
    setError(null);
    try {
      const result = await window.appAPI.tasks.save({
        scope,
        id: task?.id,
        expectedHash: task?.hash,
        fields: { title: title.trim(), status, assignee: assignee.trim(), createdBy: createdBy.trim(), due, priority, tags: parseTags(tags), links: finalLinks, body, remind, repeat, parent, blockedBy,
          ...(task && comment.trim() ? { addComment: comment.trim(), commentBy: myName.trim() || 'me' } : {}),
        },
      });
      if (result.ok) onClose();
      else setError(result.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the task.');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!task) return;
    setSaving(true);
    setError(null);
    try {
      const result = await window.appAPI.tasks.delete({ scope: task.scope, id: task.id, expectedHash: task.hash }, true);
      if (result.ok) onClose();
      else setError(result.error ?? 'Could not delete the task.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the task.');
    } finally {
      setSaving(false);
    }
  }

  return (
    // A full page over the board (not a small dialog), so long titles, notes and links have room.
    <div
      role="dialog"
      aria-modal="true"
      aria-label={task ? 'Edit task' : 'New task'}
      className="absolute inset-0 z-20 flex flex-col bg-background"
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); }}
    >
      <header className="flex items-center gap-3 border-b border-border px-6 py-3">
        <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={onClose}><ArrowLeft size={14} /> Back to tasks</Button>
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-tight text-foreground">{task ? 'Edit task' : 'New task'}</h2>
          <p className="truncate text-xs text-muted-foreground">{task ? `${task.scope === 'team' ? 'Team' : 'Project'} task · ${task.file}` : 'Saved as one markdown file.'}</p>
        </div>
      </header>

      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-6xl gap-8 p-6 lg:grid-cols-[minmax(0,1fr)_21rem] [&>*]:min-w-0">
            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label htmlFor="task-title">Title</Label>
                <Input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus className="h-11 text-base font-medium" />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="task-body">Notes <span className="font-normal text-muted-foreground">(markdown)</span></Label>
                <MentionTextarea id="task-body" value={body} onValueChange={setBody} people={people} rows={14} className="min-h-72 resize-y text-sm leading-relaxed" />
              </div>

              <LinksField draft={linksDraft} />

              {task && (
                <section className="space-y-1.5" aria-label="Comments">
                  <Label htmlFor="task-comment">Comments</Label>
                  {task.comments.length > 0 && (
                    <ul className="max-h-64 space-y-2 overflow-y-auto rounded-md border border-border p-3 text-sm">
                      {task.comments.map((c, i) => {
                        const focused = !!focusComment && c.at === focusComment;
                        return (
                          <li key={`${c.at}-${i}`} ref={focused ? focusRef : undefined} aria-current={focused ? 'true' : undefined} className={cn(focused && '-mx-1.5 rounded-md bg-primary/10 px-1.5 py-1 ring-1 ring-primary/40')}>
                            <span className="font-medium text-foreground">{displayActor(c.by || 'someone')}</span>
                            <span className="text-muted-foreground"> · {c.at.slice(0, 16).replace('T', ' ')}</span>
                            <p className="whitespace-pre-wrap break-words text-foreground"><MentionText text={c.text} people={people} me={myNames} /></p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <MentionTextarea id="task-comment" value={comment} onValueChange={setComment} people={people} rows={3} placeholder="Add a comment (saved with the task). Type @ to mention someone." />
                </section>
              )}
            </div>

            <aside className="space-y-4 lg:rounded-lg lg:border lg:border-border lg:bg-card/50 lg:p-4 lg:self-start" aria-label="Details">
              <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <Select value={status} onValueChange={(v) => setStatus(v as TaskStatus)}>
                    <SelectTrigger aria-label="Status" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{statuses.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Priority</Label>
                  <Select value={priority || NO_PRIORITY} onValueChange={(v) => setPriority(v === NO_PRIORITY ? '' : (v as TaskPriority))}>
                    <SelectTrigger aria-label="Priority" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_PRIORITY}>None</SelectItem>
                      {TASK_PRIORITIES.map((p) => <SelectItem key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="task-assignee">Assignee</Label>
                <Input id="task-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} list="task-members" placeholder="Unassigned" />
                <datalist id="task-members">{members.map((m) => <option key={m} value={m} />)}</datalist>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="task-created-by">Created by</Label>
                <Input id="task-created-by" value={createdBy} onChange={(e) => setCreatedBy(e.target.value)} list="task-members" placeholder={task ? 'Not recorded' : 'You'} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="task-due">Due date</Label>
                <Input id="task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="task-remind">Remind me</Label>
                <Input id="task-remind" type="datetime-local" value={remind} onChange={(e) => setRemind(e.target.value)} />
              </div>

              <div className="space-y-1.5">
                <Label>Repeats</Label>
                <Select value={repeat || NO_REPEAT} onValueChange={(v) => setRepeat(v === NO_REPEAT ? '' : (v as TaskRepeat))}>
                  <SelectTrigger aria-label="Repeats" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_REPEAT}>Never</SelectItem>
                    {TASK_REPEATS.map((r) => <SelectItem key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {candidates.length > 0 && (
                <div className="space-y-1.5">
                  <Label>Subtask of</Label>
                  <Select value={parent || NO_PARENT} onValueChange={(v) => setParent(v === NO_PARENT ? '' : v)}>
                    <SelectTrigger aria-label="Subtask of" className="w-full min-w-0 [&>span]:truncate"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_PARENT}>Not a subtask</SelectItem>
                      {parents.map((t) => <SelectItem key={t.id} value={t.id} className="max-w-[28rem]"><span className="truncate">{t.title}</span></SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {dependencies.length > 0 && (
                <fieldset className="min-w-0 space-y-1.5">
                  <legend className="text-sm font-medium">Waits for</legend>
                  <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border p-2 text-xs">
                    {dependencies.map((t) => (
                      <label key={t.id} className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={blockedBy.includes(t.id)}
                          onChange={(e) => setBlockedBy((cur) => (e.target.checked ? [...cur, t.id] : cur.filter((id) => id !== t.id)))}
                        />
                        <span className={cn('min-w-0 break-words', t.status === 'done' && 'text-muted-foreground line-through')}>{t.title}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="task-tags">Tags <span className="font-normal text-muted-foreground">(comma separated)</span></Label>
                <Input id="task-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
              </div>

              {!task && scopes.project && scopes.team && (
                <fieldset className="min-w-0 space-y-1.5">
                  <legend className="text-sm font-medium">Save in</legend>
                  <div className="flex flex-wrap gap-4 text-xs">
                    {(['project', 'team'] as const).map((s) => (
                      <label key={s} className="flex items-center gap-1.5">
                        <input type="radio" name="task-scope" checked={scope === s} onChange={() => setScope(s)} />
                        {s === 'project' ? 'This project' : 'Shared team folder'}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </aside>
          </div>
        </div>

        <footer className="border-t border-border bg-background px-6 py-3">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
            {error && <p role="alert" className="w-full rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}
            {task ? (
              confirmingDelete ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Move this task to the archive?</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingDelete(false)}>Keep</Button>
                  <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={() => void remove()}>Archive task</Button>
                </div>
              ) : (
                <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmingDelete(true)}>Delete…</Button>
              )
            ) : <span />}
            <div className="ml-auto flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={saving}>{task ? 'Save' : 'Create'}</Button>
            </div>
          </div>
        </footer>
      </form>
    </div>
  );
}
