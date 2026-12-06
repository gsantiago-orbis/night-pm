import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Streamdown, type Components } from 'streamdown';
import { code } from '@streamdown/code';
import { math } from '@streamdown/math';
import { mermaid } from '@streamdown/mermaid';
import { cn } from '../../lib/utils';

interface MarkdownProps {
  children: string;
  className?: string;
}

const PLUGINS = { code, math, mermaid };

const CALLOUT_MARKER = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\n?/i;

type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

const CALLOUT_TITLES: Record<CalloutKind, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};

/**
 * GitHub-style alert detection: a blockquote whose first text is `[!NOTE]`, `[!TIP]`, ...
 * Returns the kind plus the quote's children with the marker removed, or null for a plain quote.
 */
export function splitCallout(children: ReactNode): { kind: CalloutKind; body: ReactNode } | null {
  const items = Children.toArray(children);
  const at = items.findIndex(isValidElement);
  if (at === -1) return null;
  const first = items[at] as ReactElement<{ children?: ReactNode }>;
  const inner = Children.toArray(first.props.children);
  const lead = inner[0];
  if (typeof lead !== 'string') return null;
  const match = CALLOUT_MARKER.exec(lead);
  if (!match) return null;

  const rest = lead.slice(match[0].length);
  if (rest) inner[0] = rest;
  else inner.shift();
  items[at] = cloneElement(first, undefined, ...inner);
  return { kind: match[1].toLowerCase() as CalloutKind, body: items };
}

/** Remote images load on render, which lets untrusted text trigger network requests. Show a link instead. */
const REMOTE_IMAGE = /^https?:/i;

const components: Components = {
  blockquote: ({ children }) => {
    const callout = splitCallout(children);
    if (!callout) return <blockquote>{children}</blockquote>;
    return (
      <div role="note" className={cn('md-callout', `md-callout-${callout.kind}`)}>
        <span className="md-callout-title">{CALLOUT_TITLES[callout.kind]}</span>
        {callout.body}
      </div>
    );
  },
  img: ({ src, alt }) => {
    if (typeof src !== 'string' || !src) return null;
    if (REMOTE_IMAGE.test(src)) {
      return (
        <a href={src} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
          {alt ? `Image: ${alt}` : 'Open image'}
        </a>
      );
    }
    return <img src={src} alt={alt ?? ''} className="max-w-full rounded-md" />;
  },
};

export function Markdown({ children, className }: MarkdownProps) {
  return (
    <Streamdown
      mode="static"
      plugins={PLUGINS}
      components={components}
      className={cn(
        'markdown-body break-words text-foreground space-y-2 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
        className,
      )}
    >
      {children}
    </Streamdown>
  );
}
