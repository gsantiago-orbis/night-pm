import { useState } from 'react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { Check, GitCommit, Robot, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { ApplyResult, Proposal } from '../../../shared/tasks';
import { wordDiff } from '../../../shared/word-diff';
import { DiffText } from './DiffText';
import { displayActor } from '../../../shared/inbox';

/** Proposals in order, with those made by one bulk call together in one group. */
export function groupProposals(proposals: Proposal[]): Array<{ batch?: string; items: Proposal[] }> {
  const groups: Array<{ batch?: string; items: Proposal[] }> = [];
  const byBatch = new Map<string, { batch?: string; items: Proposal[] }>();
  for (const p of proposals) {
    if (!p.batch) { groups.push({ items: [p] }); continue; }
    const g = byBatch.get(p.batch);
    if (g) { g.items.push(p); continue; }
    const fresh = { batch: p.batch, items: [p] };
    byBatch.set(p.batch, fresh);
    groups.push(fresh);
  }
  // A batch with one proposal left (the rest applied) is shown like any other proposal.
  return groups.map((g) => (g.batch && g.items.length < 2 ? { items: g.items } : g));
}

const KIND: Record<Proposal['kind'], { label: string; tone: string }> = {
  create: { label: 'New task', tone: 'bg-tone-green/15 text-tone-green' },
  update: { label: 'Change', tone: 'bg-primary/15 text-primary' },
  delete: { label: 'Delete', tone: 'bg-tone-red/15 text-tone-red' },
};

interface ProposalsDialogProps {
  proposals: Proposal[];
  onClose: () => void;
}

/** One line telling the user what git did (or why it did not), so a missing commit is never a surprise. */
export function describeResult(result: ApplyResult): string {
  if (!result.ok) return result.error ?? 'The change could not be applied.';
  const c = result.commit;
  if (!c) return 'Applied.';
  if (c.status === 'committed') return `Applied and committed (${c.sha}).`;
  if (c.status === 'skipped') return `Applied. Not committed: ${c.reason}`;
  return `Applied, but the commit failed: ${c.error}`;
}

/** The project folder a task file lives in (the folder above `tasks`), so duplicates in two projects are easy to tell apart. */
export function projectOf(proposal: Proposal): string {
  if (proposal.scope === 'team') return 'the team folder';
  const parts = proposal.file.split(/[\\/]/).filter(Boolean);
  const i = parts.lastIndexOf('tasks');
  return i > 0 ? parts[i - 1] : (parts[parts.length - 2] ?? 'this project');
}

function Changes({ proposal }: { proposal: Proposal }) {
  return (
    <dl className="space-y-2 text-sm">
      {proposal.changes.map((change) => {
        // When a value is edited (not added or removed), mark just the words that changed.
        const inline = proposal.kind === 'update' && change.from && change.to ? wordDiff(change.from, change.to) : null;
        return (
        <div key={change.field} className="grid grid-cols-[7rem_1fr] gap-3">
          <dt className="pt-0.5 text-muted-foreground">{change.field}</dt>
          <dd className="min-w-0 space-y-0.5">
            {proposal.kind !== 'create' && change.from && (
              <div className={cn('whitespace-pre-wrap break-words rounded bg-tone-red/10 px-1.5 py-0.5 text-tone-red', proposal.kind === 'update' && !inline && 'line-through decoration-tone-red/50')}>{inline ? <DiffText segments={inline.old} side="old" /> : change.from}</div>
            )}
            {proposal.kind !== 'delete' && (
              <div className="whitespace-pre-wrap break-words rounded bg-tone-green/10 px-1.5 py-0.5 text-foreground">{inline ? <DiffText segments={inline.new} side="new" /> : change.to || <span className="italic text-muted-foreground">(cleared)</span>}</div>
            )}
          </dd>
        </div>
        );
      })}
    </dl>
  );
}

export function ProposalsDialog({ proposals, onClose }: ProposalsDialogProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Array<{ key: number; title: string; ok: boolean; text: string }>>([]);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  // Deletes are never part of a bulk action: each one needs its own second confirmation.
  const bulkable = proposals.filter((p) => p.kind !== 'delete');
  const picked = bulkable.filter((p) => selected.has(p.id));
  const working = busy !== null || bulk !== null;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function record(title: string, ok: boolean, text: string) {
    setOutcomes((prev) => [{ key: Date.now() + prev.length, title, ok, text }, ...prev]);
  }

  async function applyOne(proposal: Proposal) {
    try {
      // `confirmDelete` is sent only from the second prompt below.
      const result = await window.appAPI.tasks.apply(proposal.id, proposal.kind === 'delete' ? { confirmDelete: true } : undefined);
      record(proposal.title, result.ok, describeResult(result));
    } catch (err) {
      record(proposal.title, false, err instanceof Error ? err.message : 'The change could not be applied.');
    }
  }

  async function apply(proposal: Proposal) {
    setBusy(proposal.id);
    try {
      await applyOne(proposal);
    } finally {
      setBusy(null);
      setConfirmingDelete(null);
    }
  }

  /** One at a time, because each apply re-reads its file and makes its own commit. */
  async function applyMany(list: Proposal[]) {
    setConfirmAll(false);
    setBulk({ done: 0, total: list.length });
    try {
      for (const [i, proposal] of list.entries()) {
        await applyOne(proposal);
        setBulk({ done: i + 1, total: list.length });
      }
    } finally {
      setBulk(null);
      setSelected(new Set());
    }
  }

  async function rejectMany(list: Proposal[]) {
    setBulk({ done: 0, total: list.length });
    try {
      for (const [i, proposal] of list.entries()) {
        await window.appAPI.tasks.reject(proposal.id);
        setBulk({ done: i + 1, total: list.length });
      }
    } finally {
      setBulk(null);
      setSelected(new Set());
    }
  }

  const [openBatches, setOpenBatches] = useState<Set<string>>(new Set());
  function toggleOpen(batch: string) {
    setOpenBatches((prev) => {
      const next = new Set(prev);
      if (next.has(batch)) next.delete(batch); else next.add(batch);
      return next;
    });
  }

  function renderOne(proposal: Proposal) {
    return (
              <li key={proposal.id} className="space-y-3 rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {bulkable.length > 1 && proposal.kind !== 'delete' && (
                    <input type="checkbox" aria-label={`Select ${proposal.title}`} checked={selected.has(proposal.id)} disabled={working} onChange={() => toggle(proposal.id)} />
                  )}
                  <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide', KIND[proposal.kind].tone)}>{KIND[proposal.kind].label}</span>
                  <span className="min-w-0 break-words text-base font-medium text-foreground">{proposal.title}</span>
                  <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Robot size={12} /> {displayActor(proposal.proposedBy)} · {formatDistanceToNow(parseISO(proposal.createdAt), { addSuffix: true })} · expires in {formatDistanceToNow(parseISO(proposal.expiresAt))}
                    {proposal.scope === 'team' && <span className="ml-1 rounded bg-secondary px-1 uppercase">Team</span>}
                  </span>
                </div>

                <p className="text-[11px] text-muted-foreground">In {projectOf(proposal)}</p>

                <Changes proposal={proposal} />

                {confirmingDelete === proposal.id ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-md bg-tone-red/10 px-3 py-2 text-xs">
                    <span className="flex-1 text-foreground">This moves “{proposal.title}” to the project’s .archive folder. Delete it?</span>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmingDelete(null)}>Keep it</Button>
                    <Button variant="destructive" size="sm" disabled={working} onClick={() => void apply(proposal)}>Archive task</Button>
                  </div>
                ) : (
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" disabled={working} onClick={() => void window.appAPI.tasks.reject(proposal.id)}>Reject</Button>
                    {proposal.kind === 'delete' ? (
                      <Button variant="destructive" size="sm" onClick={() => setConfirmingDelete(proposal.id)}>Review delete…</Button>
                    ) : (
                      <Button size="sm" disabled={working} onClick={() => void apply(proposal)}><Check size={13} /> Apply</Button>
                    )}
                  </div>
                )}
              </li>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-4rem)] overflow-y-auto sm:max-w-5xl [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>Proposed changes</DialogTitle>
          <DialogDescription>Agents can only suggest. Nothing below is written until you apply it.</DialogDescription>
        </DialogHeader>

        {outcomes.length > 0 && (
          <ul className="space-y-1" aria-label="Results">
            {outcomes.map((o) => (
              <li key={o.key} role={o.ok ? 'status' : 'alert'} className={cn('flex items-start gap-2 rounded-md px-3 py-2 text-xs', o.ok ? 'bg-tone-green/10 text-foreground' : 'bg-destructive/10 text-destructive')}>
                {o.ok ? <GitCommit size={14} className="mt-0.5 shrink-0 text-tone-green" /> : <X size={14} className="mt-0.5 shrink-0" />}
                <span><span className="font-medium">{o.title}.</span> {o.text}</span>
              </li>
            ))}
          </ul>
        )}

        {bulkable.length > 1 && (
          <div className="space-y-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-foreground">
                <input
                  type="checkbox"
                  aria-label="Select all proposals"
                  checked={picked.length === bulkable.length}
                  disabled={working}
                  onChange={(e) => setSelected(e.target.checked ? new Set(bulkable.map((p) => p.id)) : new Set())}
                />
                {picked.length > 0 ? `${picked.length} selected` : 'Select all'}
              </label>
              <span className="ml-auto flex flex-wrap gap-2">
                {picked.length > 0 && (
                  <>
                    <Button variant="ghost" size="sm" disabled={working} onClick={() => void rejectMany(picked)}>Reject selected</Button>
                    <Button size="sm" disabled={working} onClick={() => void applyMany(picked)}><Check size={13} /> Apply selected ({picked.length})</Button>
                  </>
                )}
                <Button variant={picked.length > 0 ? 'outline' : 'default'} size="sm" disabled={working} onClick={() => setConfirmAll(true)}>Apply all ({bulkable.length})</Button>
              </span>
            </div>
            {confirmAll && (
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-primary/10 px-3 py-2" role="alertdialog" aria-label="Confirm apply all">
                <span className="flex-1 text-foreground">
                  Apply all {bulkable.length} changes now?
                  {bulkable.length < proposals.length && ' Deletes are not included; review those one by one.'}
                </span>
                <Button variant="ghost" size="sm" onClick={() => setConfirmAll(false)}>Cancel</Button>
                <Button size="sm" onClick={() => void applyMany(bulkable)}>Apply {bulkable.length}</Button>
              </div>
            )}
            {bulk && <p role="status" className="text-muted-foreground">Working: {bulk.done} of {bulk.total} done…</p>}
          </div>
        )}

        {proposals.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No changes are waiting for you.</p>
        ) : (
          <ul className="space-y-3">
            {groupProposals(proposals).map((group) => group.batch ? (
              <li key={group.batch} className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3" aria-label={`${group.items.length} changes from one request`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{group.items.length} changes from one request</span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Robot size={12} /> {displayActor(group.items[0].proposedBy)} · {formatDistanceToNow(parseISO(group.items[0].createdAt), { addSuffix: true })}</span>
                  <span className="ml-auto flex gap-2">
                    <Button variant="ghost" size="sm" onClick={() => toggleOpen(group.batch!)}>{openBatches.has(group.batch) ? 'Hide details' : 'Show details'}</Button>
                    <Button variant="ghost" size="sm" disabled={working} onClick={() => void rejectMany(group.items)}>Reject these {group.items.length}</Button>
                    {(() => { const applicable = group.items.filter((p) => p.kind !== 'delete'); return applicable.length > 0 && <Button size="sm" disabled={working} title={applicable.length < group.items.length ? 'Deletes are left for you to confirm one by one' : undefined} onClick={() => void applyMany(applicable)}><Check size={13} /> Apply {applicable.length === group.items.length ? `these ${applicable.length}` : `${applicable.length} (not the deletes)`}</Button>; })()}
                  </span>
                </div>
                {openBatches.has(group.batch) ? (
                  <ul className="space-y-3">{group.items.map((proposal) => renderOne(proposal))}</ul>
                ) : (
                  <ul className="space-y-0.5 text-xs text-muted-foreground">
                    {group.items.map((p) => <li key={p.id} className="truncate"><span className={cn('mr-1.5 rounded px-1 text-[9px] font-semibold uppercase', KIND[p.kind].tone)}>{KIND[p.kind].label}</span><span className="text-foreground">{p.title}</span>{p.summary && p.summary !== p.title ? <span> · {p.summary}</span> : null}</li>)}
                  </ul>
                )}
              </li>
            ) : renderOne(group.items[0]))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
