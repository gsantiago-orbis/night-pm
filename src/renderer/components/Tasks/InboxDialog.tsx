import { useMemo, useState } from 'react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { Archive, ArrowCounterClockwise, At, ChatCircle, Checks, Envelope, EnvelopeOpen, LinkSimple, UserCirclePlus } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { describeItem, type InboxItem, type InboxKind } from '../../../shared/inbox';
import { linkLabel } from '../../../shared/tasks';
import { isSafeExternalUrl } from '../../../shared/url';
import { MentionText } from './MentionText';
import { refOf } from './useInbox';

interface InboxDialogProps {
  items: InboxItem[];
  hasIdentity: boolean;
  /** Names for highlighting @mentions in excerpts, and the user's own names. */
  people?: string[];
  me?: string[];
  /** Open the task an item is about (at the comment, when it is about one). */
  onOpenTask: (item: InboxItem) => void;
  onClose: () => void;
}

const ago = (iso: string) => {
  try {
    return formatDistanceToNow(parseISO(iso), { addSuffix: true });
  } catch {
    return iso;
  }
};

export { describeItem };

const KIND: Record<InboxKind, { label: string; icon: typeof At; tone: string }> = {
  mention: { label: 'Mentions', icon: At, tone: 'bg-primary/15 text-primary' },
  assigned: { label: 'Assigned', icon: UserCirclePlus, tone: 'bg-tone-peach/15 text-tone-peach' },
  comment: { label: 'Comments', icon: ChatCircle, tone: 'bg-tone-yellow/15 text-tone-yellow' },
  link: { label: 'Links', icon: LinkSimple, tone: 'bg-tone-green/15 text-tone-green' },
};

type Show = 'unread' | 'all' | 'archived';

/** Mentions, assignments, comments on the user's tasks and links added to them, newest first. Opening an item marks it read. */
export function InboxDialog({ items, hasIdentity, people = [], me = [], onOpenTask, onClose }: InboxDialogProps) {
  const [show, setShow] = useState<Show>('unread');
  const [kind, setKind] = useState<InboxKind | 'all'>('all');
  const [byTask, setByTask] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inbox = items.filter((i) => !i.archived);
  const unread = inbox.filter((i) => !i.read);
  const archived = items.filter((i) => i.archived);
  const base = show === 'unread' ? unread : show === 'archived' ? archived : inbox;
  const shown = kind === 'all' ? base : base.filter((i) => i.kind === kind);
  const groups = useMemo(() => {
    if (!byTask) return [{ key: '', title: '', items: shown }];
    const map = new Map<string, { key: string; title: string; items: InboxItem[] }>();
    for (const i of shown) {
      const key = `${i.scope}:${i.taskId}`;
      const g = map.get(key) ?? { key, title: i.taskTitle, items: [] };
      g.items.push(i);
      map.set(key, g);
    }
    return [...map.values()];
  }, [byTask, shown]);

  async function act(list: InboxItem[], action: 'markRead' | 'markUnread' | 'archive' | 'unarchive') {
    if (list.length === 0) return;
    setError(null);
    const result = await window.appAPI.inbox[action](list.map(refOf));
    if (!result.ok) setError(result.error);
  }

  function open(item: InboxItem) {
    if (!item.read) void act([item], 'markRead');
    onOpenTask(item);
  }

  const readInList = shown.filter((i) => i.read && !i.archived);

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[85vh] w-[calc(100vw-4rem)] overflow-y-auto sm:max-w-2xl [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>Inbox</DialogTitle>
          <DialogDescription>Mentions of you, tasks assigned to you, comments on your tasks and links added to them. Open it from anywhere with ⌘⇧M (Ctrl+Shift+M).</DialogDescription>
        </DialogHeader>

        {!hasIdentity ? (
          <p className="text-sm text-muted-foreground">Set <strong>My name</strong> in Settings (or in the bar on the board) to see your inbox.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-md border p-0.5 text-xs" role="tablist" aria-label="Show">
                {([['unread', `Unread (${unread.length})`], ['all', `All (${inbox.length})`], ['archived', `Archived (${archived.length})`]] as const).map(([value, label]) => (
                  <button key={value} type="button" role="tab" aria-selected={show === value} className={cn('rounded px-2 py-0.5', show === value ? 'bg-muted font-medium' : 'text-muted-foreground')} onClick={() => setShow(value)}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex rounded-md border p-0.5 text-xs" role="group" aria-label="Kind">
                {(['all', 'mention', 'assigned', 'comment', 'link'] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={kind === k} className={cn('rounded px-2 py-0.5', kind === k ? 'bg-muted font-medium' : 'text-muted-foreground')} onClick={() => setKind(k)}>
                    {k === 'all' ? 'Everything' : KIND[k].label}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1 text-xs text-muted-foreground">
                <input type="checkbox" checked={byTask} onChange={(e) => setByTask(e.target.checked)} /> Group by task
              </label>
              <div className="flex-1" />
              {show !== 'archived' && (
                <>
                  <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" disabled={readInList.length === 0} title="Move the read items you are looking at out of the inbox" onClick={() => void act(readInList, 'archive')}>
                    <Archive size={13} /> Archive read
                  </Button>
                  <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" disabled={unread.length === 0} onClick={() => void act(unread, 'markRead')}>
                    <Checks size={13} /> Mark all read
                  </Button>
                </>
              )}
            </div>

            {error && <p className="rounded-md bg-tone-red/10 px-3 py-2 text-xs text-tone-red">{error}</p>}

            {shown.length === 0 ? (
              <div className="space-y-1 py-8 text-center text-sm text-muted-foreground">
                <p>{show === 'unread' ? 'Nothing new.' : show === 'archived' ? 'Nothing archived.' : 'Your inbox is empty.'}</p>
                {show !== 'archived' && <p className="text-xs">You are not notified about your own changes: your own comments, mentions of yourself, and links or assignments you add.</p>}
              </div>
            ) : (
              <div className="space-y-3">
                {groups.map((g) => (
                  <section key={g.key || 'all'} aria-label={g.title || 'Inbox items'}>
                    {g.title && <h3 className="mb-1 truncate text-xs font-semibold text-muted-foreground">{g.title} <span className="font-normal">({g.items.length})</span></h3>}
                    <ul className="divide-y rounded-md border" aria-label={g.title ? `Items about ${g.title}` : 'Inbox items'}>
                      {g.items.map((item) => {
                        const k = KIND[item.kind];
                        const Icon = k.icon;
                        return (
                          <li key={`${item.scope}:${item.id}`} className={cn('flex gap-3 px-3 py-2.5', !item.read && 'bg-primary/5')}>
                            <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full', k.tone)} aria-hidden>
                              <Icon size={13} />
                            </span>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-baseline gap-2 text-xs text-muted-foreground">
                                <span className={cn(!item.read && 'font-semibold text-foreground')}>{describeItem(item)}</span>
                                <span className="shrink-0">· {ago(item.at)}</span>
                                {item.scope === 'team' && <span className="shrink-0 rounded bg-muted px-1">team</span>}
                              </div>
                              {!g.title && (
                                <button type="button" className="block max-w-full truncate text-left text-sm font-medium hover:underline" onClick={() => open(item)} title={item.commentAt ? 'Open the task at this comment' : 'Open the task'}>
                                  {item.taskTitle}
                                </button>
                              )}
                              {item.excerpt && (
                                <button type="button" className="line-clamp-2 block w-full whitespace-pre-wrap break-words text-left text-xs text-muted-foreground hover:text-foreground" onClick={() => open(item)} aria-label={g.title ? `Open ${item.taskTitle}` : undefined}>
                                  <MentionText text={item.excerpt} people={people} me={me} />
                                </button>
                              )}
                              {g.title && !item.excerpt && (
                                <button type="button" className="text-xs text-primary hover:underline" onClick={() => open(item)}>Open the task</button>
                              )}
                              {item.link && (isSafeExternalUrl(item.link.url) ? (
                                <a href={item.link.url} target="_blank" rel="noreferrer noopener" className="block truncate text-xs text-primary hover:underline" onClick={() => { if (!item.read) void act([item], 'markRead'); }}>
                                  {linkLabel(item.link)}
                                </a>
                              ) : (
                                <span className="block truncate text-xs text-muted-foreground">{item.link.url}</span>
                              ))}
                            </div>
                            <div className="flex shrink-0 items-start gap-0.5">
                              {!item.archived && (
                                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={item.read ? 'Mark unread' : 'Mark read'} title={item.read ? 'Mark unread' : 'Mark read'} onClick={() => void act([item], item.read ? 'markUnread' : 'markRead')}>
                                  {item.read ? <Envelope size={14} /> : <EnvelopeOpen size={14} />}
                                </Button>
                              )}
                              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={item.archived ? 'Move back to the inbox' : 'Archive'} title={item.archived ? 'Move back to the inbox' : 'Archive'} onClick={() => void act([item], item.archived ? 'unarchive' : 'archive')}>
                                {item.archived ? <ArrowCounterClockwise size={14} /> : <Archive size={14} />}
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
