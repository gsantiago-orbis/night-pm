import { useEffect, useRef } from 'react';
import { ArrowUp, ArrowDown, X, TextAa } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatMatchCount } from './find-matches';

export interface FindBarProps {
  query: string;
  caseSensitive: boolean;
  /** Number of matches. */
  total: number;
  /** Zero-based index of the current match, -1 when none. */
  current: number;
  /** Changes whenever the bar should (re)focus and select its input. */
  focusToken: number;
  onQueryChange: (query: string) => void;
  onCaseSensitiveChange: (value: boolean) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
}

/** Floating find bar shared by the markdown editor and the plain text viewer. */
export function FindBar(props: FindBarProps) {
  const { query, caseSensitive, total, current, focusToken, onQueryChange, onCaseSensitiveChange, onNext, onPrevious, onClose } = props;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusToken]);

  return (
    <div
      role="search"
      className="absolute top-2 right-4 z-20 flex items-center gap-1 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <Input
        ref={inputRef}
        value={query}
        placeholder="Find"
        aria-label="Find in document"
        className="h-7 w-48 text-xs md:text-xs"
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey) onPrevious(); else onNext(); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
        }}
      />
      <span className="min-w-16 px-1 text-center text-[10px] text-muted-foreground tabular-nums" aria-live="polite">
        {formatMatchCount(query, total, current)}
      </span>
      <Button
        variant="ghost" size="icon" className={cn('h-7 w-7', caseSensitive && 'bg-primary/20 text-primary')}
        aria-label="Match case" aria-pressed={caseSensitive} title="Match case"
        onClick={() => onCaseSensitiveChange(!caseSensitive)}
      >
        <TextAa size={14} />
      </Button>
      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={total === 0} onClick={onPrevious}>
        <ArrowUp size={14} />
      </Button>
      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Next match" title="Next match (Enter)" disabled={total === 0} onClick={onNext}>
        <ArrowDown size={14} />
      </Button>
      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Close find" title="Close (Esc)" onClick={onClose}>
        <X size={14} />
      </Button>
    </div>
  );
}
