import { cn } from '@/lib/utils';
import { recipientKey } from '../../../shared/inbox';
import { splitMentions } from '../../../shared/mentions';

interface MentionTextProps {
  text: string;
  /** Names the board knows, so full names with spaces are recognised. */
  people: string[];
  /** The user's own names: mentions of them stand out more. */
  me?: string[];
  className?: string;
}

/** Text with each @mention shown as a chip, matched exactly as the inbox matches them. */
export function MentionText({ text, people, me = [], className }: MentionTextProps) {
  const mine = new Set(me.map(recipientKey).filter(Boolean));
  return (
    <span className={className}>
      {splitMentions(text, people).map((part, i) =>
        part.mention ? (
          <span
            key={i}
            className={cn('rounded px-0.5 font-medium', mine.has(recipientKey(part.mention)) ? 'bg-primary text-primary-foreground' : 'bg-primary/15 text-primary')}
            title={mine.has(recipientKey(part.mention)) ? 'You' : undefined}
          >
            {part.text}
          </span>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </span>
  );
}
