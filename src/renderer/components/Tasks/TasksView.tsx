import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Archive, At, DownloadSimple, FileText, Kanban, MagnifyingGlass, Plus, Sliders, Tray, WarningCircle, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useAppStore } from '../../store';
import type { TaskFields } from '../../types';
import { UNASSIGNED, filterTasks, groupByAssignee, memberKey, parseIdentities, type Task, type TaskScope } from '../../../shared/tasks';
import { ArchivedDialog } from './ArchivedDialog';
import { ConflictDialog } from './ConflictDialog';
import { ReportDialog } from './ReportDialog';
import { StatusesDialog } from './StatusesDialog';
import { ProposalsDialog } from './ProposalsDialog';
import { InboxDialog } from './InboxDialog';
import { useInbox } from './useInbox';
import { rosterOf } from '../../../shared/inbox';
import { TaskBoard, type GroupBy, type Move } from './TaskBoard';
import { TaskCalendar } from './TaskCalendar';
import { TaskList } from './TaskList';
import { TaskEditor, type NewTaskDefaults } from './TaskEditor';
import { useTasks } from './useTasks';

interface TasksViewProps {
  onClose: () => void;
}

const ALL = '__all__';

type Editing = { task: Task; focusComment?: string } | { defaults: NewTaskDefaults } | null;

/** The Tasks board: every task from the project and the shared team folder, grouped by status or by team member. */
export function TasksView({ onClose }: TasksViewProps) {
  const { tasks, problems, conflicts, dirs, proposals, statuses, configWarnings, loaded } = useTasks();
  const [groupBy, setGroupBy] = useState<GroupBy>('member');
  const [scope, setScope] = useState<TaskScope | 'all'>('all');
  const [assignee, setAssignee] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'board' | 'list' | 'calendar'>('board');
  const [showDone, setShowDone] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);
  const [myName, setMyName] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const proposalsRequested = useAppStore((st) => st.proposalsRequested);
  const [showProposalsClicked, setShowProposals] = useState(false);
  // A notification can ask for the proposals list; it is shown until the user closes it.
  const showProposals = showProposalsClicked || proposalsRequested;
  const [showReport, setShowReport] = useState(false);
  const inbox = useInbox();
  const inboxRequested = useAppStore((st) => st.inboxRequested);
  const [showInboxClicked, setShowInbox] = useState(false);
  // The sidebar, the shortcut or a notification can ask for the inbox; it stays open until closed.
  const showInbox = showInboxClicked || inboxRequested;
  const [showStatuses, setShowStatuses] = useState(false);
  const [showConflicts, setShowConflicts] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [nameSkipped, setNameSkipped] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [today] = useState(() => format(new Date(), 'yyyy-MM-dd'));

  useEffect(() => {
    let alive = true;
    window.appAPI.settings.get().then((s) => { if (alive) { setMyName(s.myName ?? ''); setSettingsLoaded(true); } }, () => undefined);
    return () => { alive = false; };
  }, []);
  const identities = useMemo(() => parseIdentities(myName), [myName]);
  const identityNames = useMemo(() => myName.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean), [myName]);
  const people = useMemo(() => rosterOf(tasks, identityNames), [tasks, identityNames]);

  const scopes = { project: dirs.project !== null, team: dirs.team !== null };
  const members = useMemo(() => groupByAssignee(tasks, { includeDone: true }).map((c) => c.assignee).filter((a) => a !== UNASSIGNED), [tasks]);
  const visible = useMemo(() => filterTasks(tasks, { scope, assignee: view !== 'board' || groupBy === 'status' ? assignee : '', query, showDone, mine: mineOnly && identities.length > 0 ? identities : undefined }), [tasks, scope, assignee, view, groupBy, query, showDone, mineOnly, identities]);
  const openCount = tasks.filter((t) => t.status !== 'done').length;

  async function move(task: Task, change: Move) {
    if ('assignee' in change && memberKey(change.assignee) === memberKey(task.assignee)) return;
    if ('status' in change && change.status === task.status) return;
    setMoveError(null);
    try {
      const result = await window.appAPI.tasks.save({ scope: task.scope, id: task.id, expectedHash: task.hash, fields: change });
      if (!result.ok) setMoveError(result.error);
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : 'Could not move the task.');
    }
  }

  /** The same change for every picked task, one at a time (each save checks its own file). Returns how many failed. */
  async function bulkChange(picked: Task[], change: TaskFields): Promise<number> {
    let failed = 0;
    for (const task of picked) {
      try {
        const result = await window.appAPI.tasks.save({ scope: task.scope, id: task.id, expectedHash: task.hash, fields: change });
        if (!result.ok) failed++;
      } catch {
        failed++;
      }
    }
    return failed;
  }

  async function bulkArchive(picked: Task[]): Promise<number> {
    let failed = 0;
    for (const task of picked) {
      try {
        const result = await window.appAPI.tasks.delete({ scope: task.scope, id: task.id, expectedHash: task.hash }, true);
        if (!result.ok) failed++;
      } catch {
        failed++;
      }
    }
    return failed;
  }

  async function saveName() {
    const name = nameDraft.trim();
    if (!name) return;
    try {
      await window.appAPI.settings.set({ myName: name });
      setMyName(name);
      setNotice(`You are “${name}”. Mine and your reminders now work.`);
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : 'Could not save your name.');
    }
  }

  async function archive(task: Task) {
    setDeleteBusy(true);
    setMoveError(null);
    setNotice(null);
    try {
      const result = await window.appAPI.tasks.delete({ scope: task.scope, id: task.id, expectedHash: task.hash }, true);
      if (!result.ok) setMoveError(result.error ?? 'Could not delete the task.');
      else setNotice(`Deleted “${task.title}”. It was moved to .archive/tasks, so it can be restored by moving the file back.`);
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : 'Could not delete the task.');
    } finally {
      setDeleteBusy(false);
      setDeleting(null);
    }
  }

  async function importTodos() {
    setMoveError(null);
    setNotice(null);
    try {
      const result = await window.appAPI.tasks.importTodos();
      if (!result.ok) setMoveError(result.error);
      else setNotice(result.imported === 0 ? 'Nothing new to import: every to-do is already a task.' : `Imported ${result.imported} to-do${result.imported === 1 ? '' : 's'} as tasks${result.skipped ? ` (${result.skipped} skipped)` : ''}. Your to-do list was not changed.`);
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : 'Could not import the to-dos.');
    }
  }

  async function reorder(changes: Array<{ task: Task; rank: number }>) {
    setMoveError(null);
    for (const { task, rank } of changes) {
      try {
        const result = await window.appAPI.tasks.save({ scope: task.scope, id: task.id, expectedHash: task.hash, fields: { rank } });
        if (!result.ok) {
          setMoveError(result.error);
          return;
        }
      } catch (err) {
        setMoveError(err instanceof Error ? err.message : 'Could not reorder the tasks.');
        return;
      }
    }
  }

  const noFolders = loaded && !scopes.project && !scopes.team;

  return (
    <div className="relative flex h-full flex-col bg-background">
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Kanban size={18} className="text-primary" weight="duotone" />
        <h2 className="text-sm font-semibold text-foreground">Tasks</h2>
        <span className="text-xs text-muted-foreground">{openCount} open</span>

        <div className="ml-auto flex items-center gap-2">
          <Button variant={inbox.unread > 0 ? 'default' : 'outline'} size="sm" className="h-7 gap-1.5 text-xs" title="Where you were @mentioned, and links added to your tasks" onClick={() => setShowInbox(true)}>
            <At size={14} />
            Inbox
            {inbox.unread > 0 && <span className="rounded-full bg-primary-foreground/25 px-1.5 text-[10px]" aria-label={`${inbox.unread} unread`}>{inbox.unread}</span>}
          </Button>
          <Button variant={proposals.length > 0 ? 'default' : 'outline'} size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setShowProposals(true)}>
            <Tray size={14} />
            Proposals
            {proposals.length > 0 && <span className="rounded-full bg-primary-foreground/25 px-1.5 text-[10px]" aria-label={`${proposals.length} waiting`}>{proposals.length}</span>}
          </Button>
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setShowReport(true)}>
            <FileText size={14} /> Report
          </Button>
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" title="Rename, recolour and reorder the board columns" disabled={noFolders} onClick={() => setShowStatuses(true)}>
            <Sliders size={14} /> Statuses
          </Button>
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" title="Tasks you deleted, with a way to restore them" disabled={noFolders} onClick={() => setShowArchived(true)}>
            <Archive size={14} /> Archived
          </Button>
          {scopes.project && (
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" title="Copy this project's to-dos into tasks so agents can propose changes to them" onClick={() => void importTodos()}>
              <DownloadSimple size={14} /> Import to-dos
            </Button>
          )}
          <Button size="sm" className="h-7 gap-1 text-xs" disabled={noFolders} onClick={() => setEditing({ defaults: { scope: scopes.project ? 'project' : 'team' } })}>
            <Plus size={14} /> New task
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Close tasks" onClick={onClose}><X size={14} /></Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <div role="group" aria-label="View" className="inline-flex overflow-hidden rounded-md border border-border text-xs">
          {([['board', 'Board'], ['list', 'List'], ['calendar', 'Calendar']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={cn('px-3 py-1', view === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}
            >
              {label}
            </button>
          ))}
        </div>

        {view === 'board' && (
          <div role="group" aria-label="Group by" className="inline-flex overflow-hidden rounded-md border border-border text-xs">
            {([['member', 'By member'], ['status', 'By status']] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={groupBy === value}
                onClick={() => setGroupBy(value)}
                className={cn('px-3 py-1', groupBy === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          aria-pressed={mineOnly}
          disabled={identities.length === 0}
          title={identities.length === 0 ? 'Set your name in Settings to use this' : 'Show only tasks assigned to you'}
          onClick={() => setMineOnly((v) => !v)}
          className={cn('rounded-md border border-border px-3 py-1 text-xs disabled:opacity-50', mineOnly ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}
        >
          Mine
        </button>

        {scopes.project && scopes.team && (
          <Select value={scope} onValueChange={(v) => setScope(v as TaskScope | 'all')}>
            <SelectTrigger aria-label="Folder" className="h-7 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All folders</SelectItem>
              <SelectItem value="project">This project</SelectItem>
              <SelectItem value="team">Team folder</SelectItem>
            </SelectContent>
          </Select>
        )}

        {(view !== 'board' || groupBy === 'status') && (
          <Select value={assignee || ALL} onValueChange={(v) => setAssignee(v === ALL ? '' : v)}>
            <SelectTrigger aria-label="Member" className="h-7 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Everyone</SelectItem>
              {members.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              <SelectItem value={UNASSIGNED}>{UNASSIGNED}</SelectItem>
            </SelectContent>
          </Select>
        )}

        <div className="relative">
          <MagnifyingGlass size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" className="h-7 w-48 pl-7 text-xs" />
        </div>

        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          Show done
        </label>
      </div>

      {conflicts.length > 0 && (
        <div className="flex items-center gap-2 border-b border-border bg-tone-yellow/10 px-4 py-2 text-xs">
          <WarningCircle size={14} className="text-tone-yellow" weight="fill" />
          <span className="flex-1 font-medium text-foreground">
            {conflicts.length} {conflicts.length === 1 ? 'task has' : 'tasks have'} two copies from a sync conflict. Choose what to keep.
          </span>
          <Button size="sm" className="h-6 text-xs" onClick={() => setShowConflicts(true)}>Resolve…</Button>
        </div>
      )}

      {configWarnings.length > 0 && (
        <div role="status" className="border-b border-border bg-tone-yellow/10 px-4 py-2 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            <WarningCircle size={14} className="text-tone-yellow" weight="fill" />
            tasksConfig.json has {configWarnings.length === 1 ? 'a problem' : `${configWarnings.length} problems`}. The valid parts still apply.
          </div>
          <ul className="mt-1.5 space-y-0.5 pl-5 text-muted-foreground">{configWarnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      {problems.length > 0 && (
        <div className="border-b border-border bg-tone-yellow/10 px-4 py-2 text-xs">
          <button type="button" className="flex items-center gap-1.5 font-medium text-foreground" aria-expanded={showProblems} onClick={() => setShowProblems((v) => !v)}>
            <WarningCircle size={14} className="text-tone-yellow" weight="fill" />
            {problems.length} file{problems.length === 1 ? '' : 's'} could not be read as tasks and {problems.length === 1 ? 'was' : 'were'} left untouched
          </button>
          {showProblems && (
            <ul className="mt-1.5 space-y-0.5 pl-5 text-muted-foreground">
              {problems.map((p) => <li key={`${p.scope}:${p.file}`}><span className="font-mono text-foreground">{p.file}</span>: {p.error}</li>)}
            </ul>
          )}
        </div>
      )}

      {settingsLoaded && !myName.trim() && !nameSkipped && !noFolders && (
        <div role="region" aria-label="Who are you" className="flex flex-wrap items-center gap-2 border-b border-border bg-tone-yellow/10 px-4 py-2 text-xs text-foreground">
          <span className="font-medium">Who are you?</span>
          <span className="text-muted-foreground">Your name, as written on tasks, switches on the Mine filter and your reminders.</span>
          <Input
            aria-label="Your name"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void saveName(); }}
            placeholder="e.g. Ana"
            className="h-7 w-44 text-xs"
          />
          <Button size="sm" className="h-7 text-xs" disabled={!nameDraft.trim()} onClick={() => void saveName()}>Save</Button>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setNameSkipped(true)}>Not now</Button>
        </div>
      )}

      {notice && (
        <div role="status" className="flex items-center gap-2 border-b border-border bg-primary/10 px-4 py-2 text-xs text-foreground">
          <span className="flex-1">{notice}</span>
          <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      )}

      {moveError && (
        <div role="alert" className="flex items-center gap-2 border-b border-border bg-destructive/10 px-4 py-2 text-xs text-destructive">
          <span className="flex-1">{moveError}</span>
          <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => setMoveError(null)}>Dismiss</Button>
        </div>
      )}

      <div className="min-h-0 flex-1">
        {noFolders ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Open a project, or set a shared team folder in Settings, to see tasks.</p>
        ) : !loaded ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Loading tasks…</p>
        ) : (
          view === 'list' ? (
            <TaskList tasks={visible} today={today} members={members} statuses={statuses} onOpen={(task) => setEditing({ task })} onBulkChange={bulkChange} onBulkArchive={bulkArchive} />
          ) : view === 'calendar' ? (
            <TaskCalendar tasks={visible} today={today} onOpen={(task) => setEditing({ task })} />
          ) : (
          <TaskBoard tasks={visible} allTasks={tasks} groupBy={groupBy} showDone={showDone} today={today} statuses={statuses} onOpen={(task) => setEditing({ task })} onDelete={setDeleting} onMove={(task, change) => void move(task, change)} onReorder={(changes) => void reorder(changes)} />
          )
        )}
      </div>

      {editing && (
        <TaskEditor
          key={'task' in editing ? `${editing.task.scope}:${editing.task.id}:${editing.task.hash}` : 'new'}
          task={'task' in editing ? editing.task : undefined}
          focusComment={'task' in editing ? editing.focusComment : undefined}
          defaults={'defaults' in editing ? editing.defaults : undefined}
          members={members}
          statuses={statuses}
          allTasks={tasks}
          myName={myName}
          scopes={scopes}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <Dialog open onOpenChange={(open) => { if (!open && !deleteBusy) setDeleting(null); }}>
          <DialogContent className="max-w-sm [&>*]:min-w-0">
            <DialogHeader>
              <DialogTitle>Delete this task?</DialogTitle>
              <DialogDescription className="break-words">“{deleting.title}” moves to the archive folder (.archive/tasks) in {deleting.scope === 'team' ? 'the team folder' : 'this project'}. Nothing is erased.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" disabled={deleteBusy} onClick={() => setDeleting(null)}>Keep it</Button>
              <Button variant="destructive" disabled={deleteBusy} onClick={() => void archive(deleting)}>Delete task</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {showArchived && <ArchivedDialog onClose={() => setShowArchived(false)} onRestored={(title) => setNotice(`Restored “${title}” to the board.`)} />}
      {showConflicts && <ConflictDialog conflicts={conflicts} onClose={() => setShowConflicts(false)} />}
      {showStatuses && <StatusesDialog statuses={statuses} onClose={() => setShowStatuses(false)} onSaved={() => setNotice('Board statuses saved.')} />}
      {showReport && <ReportDialog tasks={tasks} canSave={scopes.project} onClose={() => setShowReport(false)} />}
      {showInbox && (
        <InboxDialog
          items={inbox.items}
          hasIdentity={inbox.hasIdentity}
          people={people}
          me={identityNames}
          onClose={() => { setShowInbox(false); useAppStore.getState().requestInbox(false); }}
          onOpenTask={(item) => {
            const task = tasks.find((t) => t.id === item.taskId && t.scope === item.scope);
            if (!task) { setNotice(`"${item.taskTitle}" is no longer on the board (it may have been archived).`); return; }
            setShowInbox(false);
            useAppStore.getState().requestInbox(false);
            setEditing({ task, focusComment: item.commentAt });
          }}
        />
      )}
      {showProposals && <ProposalsDialog proposals={proposals} onClose={() => { setShowProposals(false); useAppStore.getState().requestProposals(false); }} />}
    </div>
  );
}
