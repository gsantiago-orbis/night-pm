import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { STATUS_LABELS, TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskPriority, type TaskScope, type TaskStatus } from '../../../shared/tasks';
import { LinksField, useLinksDraft } from './LinksField';
import { trashLabel } from '../../lib/platform';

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
  /** Folders that exist, so a new task can only go somewhere real. */
  scopes: { project: boolean; team: boolean };
  onClose: () => void;
}

const NO_PRIORITY = 'none';

function parseTags(text: string): string[] {
  return [...new Set(text.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean))];
}

export function TaskEditor({ task, defaults, members, scopes, onClose }: TaskEditorProps) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? defaults?.status ?? 'todo');
  const [assignee, setAssignee] = useState(task?.assignee ?? defaults?.assignee ?? '');
  const [due, setDue] = useState(task?.due ? task.due.slice(0, 10) : '');
  const [priority, setPriority] = useState<TaskPriority | ''>(task?.priority ?? '');
  const [tags, setTags] = useState((task?.tags ?? []).join(', '));
  const [body, setBody] = useState(task?.body ?? '');
  const linksDraft = useLinksDraft(task?.links ?? []);
  const [scope, setScope] = useState<TaskScope>(task?.scope ?? defaults?.scope ?? (scopes.project ? 'project' : 'team'));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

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
        fields: { title: title.trim(), status, assignee: assignee.trim(), due, priority, tags: parseTags(tags), links: finalLinks, body },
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
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{task ? 'Edit task' : 'New task'}</DialogTitle>
          <DialogDescription>{task ? `${task.scope === 'team' ? 'Team' : 'Project'} task · ${task.file}` : 'Saved as one markdown file.'}</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); void save(); }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="task-title">Title</Label>
            <Input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as TaskStatus)}>
                <SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger>
                <SelectContent>{TASK_STATUSES.map((s) => <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={priority || NO_PRIORITY} onValueChange={(v) => setPriority(v === NO_PRIORITY ? '' : (v as TaskPriority))}>
                <SelectTrigger aria-label="Priority"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PRIORITY}>None</SelectItem>
                  {TASK_PRIORITIES.map((p) => <SelectItem key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-assignee">Assignee</Label>
              <Input id="task-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} list="task-members" placeholder="Unassigned" />
              <datalist id="task-members">{members.map((m) => <option key={m} value={m} />)}</datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-due">Due date</Label>
              <Input id="task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="task-tags">Tags <span className="font-normal text-muted-foreground">(comma separated)</span></Label>
            <Input id="task-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="task-body">Notes <span className="font-normal text-muted-foreground">(markdown)</span></Label>
            <Textarea id="task-body" value={body} onChange={(e) => setBody(e.target.value)} rows={5} />
          </div>

          <LinksField draft={linksDraft} />

          {!task && scopes.project && scopes.team && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Save in</legend>
              <div className="flex gap-4 text-xs">
                {(['project', 'team'] as const).map((s) => (
                  <label key={s} className="flex items-center gap-1.5">
                    <input type="radio" name="task-scope" checked={scope === s} onChange={() => setScope(s)} />
                    {s === 'project' ? 'This project' : 'Shared team folder'}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}

          <DialogFooter className="items-center sm:justify-between">
            {task ? (
              confirmingDelete ? (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Move this task to the {trashLabel.replace('Move to ', '')}?</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingDelete(false)}>Keep</Button>
                  <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={() => void remove()}>{trashLabel}</Button>
                </div>
              ) : (
                <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmingDelete(true)}>Delete…</Button>
              )
            ) : <span />}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={saving}>{task ? 'Save' : 'Create'}</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
