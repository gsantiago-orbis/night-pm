import { useId, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { caretCoordinates } from '@/lib/caret';
import { initials } from '../../../shared/tasks';
import { applyMention, mentionAt, suggestPeople, type MentionQuery } from '../../../shared/mentions';

type Props = Omit<ComponentProps<'textarea'>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  /** Names that can be mentioned. */
  people: string[];
};

/**
 * A text box that suggests people after `@`. Arrow keys move through the list, Enter or Tab picks, Escape
 * closes it (without closing the dialog around it). Picking writes `@Full Name ` so the inbox can match it.
 */
export function MentionTextarea({ value, onValueChange, people, onKeyDown, className, ...rest }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [active, setActive] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  // Where the list opens: just under the line of the @ being typed, at its left edge.
  const [anchor, setAnchor] = useState<{ top: number; left: number }>({ top: 0, left: 8 });
  const options = useMemo(() => (mention ? suggestPeople(people, mention.query) : []), [mention, people]);
  const open = !!mention && options.length > 0 && dismissedAt !== mention.start;

  function track(text: string, caret: number) {
    const m = mentionAt(text, caret);
    setMention(m);
    const el = ref.current;
    if (m && el) {
      const at = caretCoordinates(el, m.start);
      // Keep the list inside the box horizontally; 256 px is its width.
      setAnchor({ top: at.top + at.height + 2, left: Math.max(0, Math.min(at.left, el.clientWidth - 256)) });
    }
    if (!m || m.start !== mention?.start || m.query !== mention?.query) setActive(0);
    if (!m) setDismissedAt(null);
  }

  function pick(name: string) {
    const el = ref.current;
    if (!mention || !el) return;
    const next = applyMention(value, mention, el.selectionStart ?? value.length, name);
    onValueChange(next.text);
    setMention(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  }

  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(options[Math.min(active, options.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDismissedAt(mention!.start);
        return;
      }
    }
    onKeyDown?.(e);
  }

  return (
    <div className="relative">
      <Textarea
        {...rest}
        ref={ref}
        value={value}
        className={className}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          onValueChange(e.target.value);
          track(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onKeyDown={keyDown}
        onKeyUp={(e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) track(value, e.currentTarget.selectionStart ?? value.length); }}
        onClick={(e) => track(value, e.currentTarget.selectionStart ?? value.length)}
        onBlur={() => setMention(null)}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label="People" style={{ top: anchor.top, left: anchor.left }} className="absolute z-50 max-h-56 w-64 overflow-y-auto rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md">
          {options.map((name, i) => (
            <li
              key={name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn('flex cursor-pointer items-center gap-2 rounded px-2 py-1', i === active && 'bg-accent text-accent-foreground')}
              onMouseEnter={() => setActive(i)}
              // mousedown, not click: the text box must keep focus so the caret position is still known.
              onMouseDown={(e) => { e.preventDefault(); pick(name); }}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[9px] font-semibold" aria-hidden>{initials(name)}</span>
              <span className="truncate">{name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
