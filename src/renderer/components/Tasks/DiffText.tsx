import { cn } from '@/lib/utils';
import type { Segment } from '../../../shared/word-diff';

/** Text with the changed words emphasised. `side` picks the colour: removed words are red, added words green. */
export function DiffText({ segments, side }: { segments: Segment[]; side: 'old' | 'new' }) {
  return (
    <>
      {segments.map((s, i) =>
        s.changed ? (
          <span key={i} className={cn('rounded-sm px-px font-medium', side === 'old' ? 'bg-tone-red/25 text-tone-red' : 'bg-tone-green/25 text-foreground')}>{s.text}</span>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}
