import { useState } from 'react';
import { ArrowSquareOut, Plus, Trash } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { linkLabel, type TaskLink } from '../../../shared/tasks';
import { isSafeExternalUrl } from '../../../shared/url';

const UNSAFE = 'Only http, https and mailto links can be attached.';

export interface LinksDraft {
  links: TaskLink[];
  url: string;
  title: string;
  error: string | null;
  setUrl: (value: string) => void;
  setTitle: (value: string) => void;
  add: () => void;
  remove: (url: string) => void;
  /**
   * The links to save: the attached ones plus a link that was typed but not
   * added yet (almost certainly meant to be saved). Returns null, and shows
   * the reason, when that pending link is not allowed.
   */
  finalize: () => TaskLink[] | null;
}

/** State for a list of attached links with an "add one" row. Used by the task dialog and the todo form. */
export function useLinksDraft(initial: TaskLink[] = []): LinksDraft {
  const [links, setLinks] = useState<TaskLink[]>(initial);
  const [url, setUrlState] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  const withDraft = (current: TaskLink[]): TaskLink[] | null => {
    const trimmed = url.trim();
    if (!trimmed) return current;
    if (!isSafeExternalUrl(trimmed)) {
      setError(UNSAFE);
      return null;
    }
    if (current.some((l) => l.url === trimmed)) {
      setError('That link is already attached.');
      return null;
    }
    return [...current, title.trim() ? { url: trimmed, title: title.trim() } : { url: trimmed }];
  };

  return {
    links,
    url,
    title,
    error,
    setUrl: (value) => { setUrlState(value); setError(null); },
    setTitle,
    add: () => {
      if (!url.trim()) return;
      const next = withDraft(links);
      if (!next) return;
      setLinks(next);
      setUrlState('');
      setTitle('');
      setError(null);
    },
    remove: (target) => setLinks(links.filter((l) => l.url !== target)),
    finalize: () => {
      const trimmed = url.trim();
      // An already-attached URL left in the box is not an error at save time; it is simply not added twice.
      if (trimmed && links.some((l) => l.url === trimmed)) return links;
      return withDraft(links);
    },
  };
}

/** Attached links as safe anchors (opened in the system browser) with a row to add another. */
export function LinksField({ draft }: { draft: LinksDraft }) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">Links</legend>
      {draft.links.length > 0 && (
        <ul className="space-y-1">
          {draft.links.map((link) => (
            <li key={link.url} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-xs">
              <a href={link.url} target="_blank" rel="noreferrer noopener" className="flex min-w-0 flex-1 items-center gap-1.5 text-primary hover:underline">
                <ArrowSquareOut size={13} className="shrink-0" />
                <span className="max-w-[60%] shrink-0 truncate font-medium">{linkLabel(link)}</span>
                {link.title && <span className="truncate text-muted-foreground">{link.url}</span>}
              </a>
              <Button type="button" variant="ghost" size="icon" className="h-5 w-5 text-muted-foreground hover:text-destructive" aria-label={`Remove link ${linkLabel(link)}`} onClick={() => draft.remove(link.url)}>
                <Trash size={12} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-1.5">
        <Input value={draft.url} onChange={(e) => draft.setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); draft.add(); } }} placeholder="https://…" aria-label="Link URL" className="h-8 flex-[2] text-xs" />
        <Input value={draft.title} onChange={(e) => draft.setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); draft.add(); } }} placeholder="Title (optional)" aria-label="Link title" className="h-8 flex-1 text-xs" />
        <Button type="button" variant="outline" size="sm" className="h-8" onClick={draft.add} aria-label="Add link"><Plus size={13} /></Button>
      </div>
      {draft.error && <p role="alert" className="text-[11px] text-destructive">{draft.error}</p>}
    </fieldset>
  );
}
