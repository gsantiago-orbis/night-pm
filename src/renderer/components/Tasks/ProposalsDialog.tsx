import { useState } from 'react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { Check, GitCommit, Robot, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { ApplyResult, Proposal } from '../../../shared/tasks';
import { wordDiff } from '../../../shared/word-diff';
import { trashLabel } from '../../lib/platform';
import { DiffText } from './DiffText';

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

function Changes({ proposal }: { proposal: Proposal }) {
  return (
    <dl className="space-y-1.5 text-xs">
      {proposal.changes.map((change) => {
        // When a value is edited (not added or removed), mark just the words that changed.
        const inline = proposal.kind === 'update' && change.from && change.to ? wordDiff(change.from, change.to) : null;
        return (
        <div key={change.field} className="grid grid-cols-[5.5rem_1fr] gap-2">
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

  async function apply(proposal: Proposal) {
    setBusy(proposal.id);
    try {
      // `confirmDelete` is sent only from the second prompt below.
      const result = await window.appAPI.tasks.apply(proposal.id, proposal.kind === 'delete' ? { confirmDelete: true } : undefined);
      setOutcomes((prev) => [{ key: Date.now() + prev.length, title: proposal.title, ok: result.ok, text: describeResult(result) }, ...prev]);
    } catch (err) {
      setOutcomes((prev) => [{ key: Date.now() + prev.length, title: proposal.title, ok: false, text: err instanceof Error ? err.message : 'The change could not be applied.' }, ...prev]);
    } finally {
      setBusy(null);
      setConfirmingDelete(null);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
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

        {proposals.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No changes are waiting for you.</p>
        ) : (
          <ul className="space-y-3">
            {proposals.map((proposal) => (
              <li key={proposal.id} className="space-y-2.5 rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide', KIND[proposal.kind].tone)}>{KIND[proposal.kind].label}</span>
                  <span className="text-sm font-medium text-foreground">{proposal.title}</span>
                  <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Robot size={12} /> {proposal.proposedBy} · {formatDistanceToNow(parseISO(proposal.createdAt), { addSuffix: true })}
                    {proposal.scope === 'team' && <span className="ml-1 rounded bg-secondary px-1 uppercase">Team</span>}
                  </span>
                </div>

                <Changes proposal={proposal} />

                {confirmingDelete === proposal.id ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-md bg-tone-red/10 px-3 py-2 text-xs">
                    <span className="flex-1 text-foreground">This moves “{proposal.title}” to the {trashLabel.replace('Move to ', '')}. Delete it?</span>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmingDelete(null)}>Keep it</Button>
                    <Button variant="destructive" size="sm" disabled={busy === proposal.id} onClick={() => void apply(proposal)}>{trashLabel}</Button>
                  </div>
                ) : (
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" disabled={busy === proposal.id} onClick={() => void window.appAPI.tasks.reject(proposal.id)}>Reject</Button>
                    {proposal.kind === 'delete' ? (
                      <Button variant="destructive" size="sm" onClick={() => setConfirmingDelete(proposal.id)}>Review delete…</Button>
                    ) : (
                      <Button size="sm" disabled={busy === proposal.id} onClick={() => void apply(proposal)}><Check size={13} /> Apply</Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
