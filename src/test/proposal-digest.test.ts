import { describe, expect, it } from 'vitest';
import { describeNewProposals } from '../shared/proposal-digest';

const p = (title: string, kind: 'create' | 'update' | 'delete' = 'update', proposedBy = 'claude-code') => ({ title, kind, proposedBy });

describe('describeNewProposals', () => {
  it('names the agent and the change for a single proposal', () => {
    expect(describeNewProposals([p('Write spec')])).toEqual({ title: 'Change proposed by claude-code', body: 'Change: Write spec\nNothing is changed until you apply it.' });
  });
  it('counts several, lists the first three and says how many more', () => {
    const r = describeNewProposals([p('A', 'create'), p('B'), p('C', 'delete'), p('D'), p('E')]);
    expect(r.title).toBe('5 changes proposed by claude-code');
    expect(r.body).toBe('New task: A\nChange: B\nDelete: C\nand 2 more\nNothing is changed until you apply it.');
  });
  it('does not name one agent when several made them', () => {
    expect(describeNewProposals([p('A', 'update', 'x'), p('B', 'update', 'y')]).title).toBe('2 changes proposed by 2 agents');
  });
});
