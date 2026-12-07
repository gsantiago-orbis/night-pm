import type { Proposal } from './tasks';

/** The text of one desktop notification for proposals that arrived close together. */
export function describeNewProposals(proposals: readonly Pick<Proposal, 'title' | 'proposedBy' | 'kind'>[]): { title: string; body: string } {
  const who = [...new Set(proposals.map((p) => p.proposedBy).filter(Boolean))];
  const by = who.length === 1 ? ` by ${who[0]}` : who.length > 1 ? ` by ${who.length} agents` : '';
  const n = proposals.length;
  const title = n === 1 ? `Change proposed${by}` : `${n} changes proposed${by}`;
  const verb = { create: 'New task', update: 'Change', delete: 'Delete' } as const;
  const lines = proposals.slice(0, 3).map((p) => `${verb[p.kind]}: ${p.title}`);
  if (n > 3) lines.push(`and ${n - 3} more`);
  return { title, body: `${lines.join('\n')}\nNothing is changed until you apply it.` };
}
