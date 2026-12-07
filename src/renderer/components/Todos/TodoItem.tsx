import { useState } from 'react';
import { Circle, CheckCircle, WarningCircle, PencilSimple, Trash, FileText, Hash, ArrowSquareOut } from '@phosphor-icons/react';
import { format, parseISO } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Markdown } from '@/components/ui/markdown';
import type { Todo } from '../../types';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { CopyButton } from './CopyButton';
import { isLongDescription } from './todoText';
import { linkLabel } from '../../../shared/tasks';
import { isSafeExternalUrl } from '../../../shared/url';

interface TodoItemProps {
  todo: Todo;
  onToggle?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  accentColor?: string;
  projectName?: string;
  /** Absolute path of the todos.json that holds this todo. */
  filePath?: string;
}

const STATUS_CONFIG = {
  created: { icon: Circle, color: 'text-primary', bg: 'bg-primary/10', label: 'To Do' },
  blocked: { icon: WarningCircle, color: 'text-tone-yellow', bg: 'bg-tone-yellow/10', label: 'Blocked' },
  done: { icon: CheckCircle, color: 'text-tone-green', bg: 'bg-tone-green/10', label: 'Done' },
};

export function TodoItem({ todo, onToggle, onEdit, onDelete, accentColor, projectName, filePath }: TodoItemProps) {
  const [expanded, setExpanded] = useState(false);
  const [copiedKey, copy] = useCopyFeedback();
  const descId = `todo-desc-${todo.id}`;
  const long = isLongDescription(todo.description);
  const config = STATUS_CONFIG[todo.status];
  const Icon = config.icon;

  return (
    <div
      className={`group flex items-start gap-3 p-3 rounded-lg hover:brightness-110 transition-all ${accentColor ? '' : config.bg}`}
      style={accentColor ? { backgroundColor: `${accentColor}10`, borderLeft: `3px solid ${accentColor}` } : undefined}
    >
      <button onClick={onToggle} className={`mt-0.5 ${config.color}`} disabled={!onToggle}>
        <Icon size={18} weight="duotone" />
      </button>
      <div className="flex-1 min-w-0">
        <div className={`text-sm font-medium ${todo.status === 'done' ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
          {projectName && <span className="text-[11px] font-semibold mr-1.5" style={{ color: accentColor }}>{projectName}:</span>}
          {todo.title}
        </div>
        {todo.description && (
          <div id={descId}>
            {expanded ? (
              <Markdown className="text-xs text-muted-foreground mt-1">{todo.description}</Markdown>
            ) : (
              <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2 whitespace-pre-line">{todo.description}</div>
            )}
          </div>
        )}
        {long && (
          <button
            type="button"
            className="mt-0.5 text-[11px] text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring rounded-sm"
            aria-expanded={expanded}
            aria-controls={descId}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        )}
        {todo.links && todo.links.length > 0 && (
          <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Links">
            {todo.links.map((link) => (
              <li key={link.url}>
                {isSafeExternalUrl(link.url) ? (
                  <a href={link.url} target="_blank" rel="noreferrer noopener" title={link.url} className="inline-flex max-w-[220px] items-center gap-1 rounded bg-secondary px-1.5 py-0.5 text-[11px] text-primary hover:underline">
                    <ArrowSquareOut size={11} className="shrink-0" />
                    <span className="truncate">{linkLabel(link)}</span>
                  </a>
                ) : (
                  <span title="This link type cannot be opened from here" className="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">{linkLabel(link)}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-3 mt-1.5 text-[10px] text-muted-foreground">
          {todo.dueDate && <span>Due: {format(parseISO(todo.dueDate), 'MMM d, yyyy')}</span>}
          <span>Created: {format(parseISO(todo.createdOn), 'MMM d, yyyy')}</span>
        </div>
      </div>
      <div className="flex gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
        {filePath && <CopyButton icon={FileText} label="Copy file path" copied={copiedKey === 'path'} onCopy={() => copy('path', filePath)} />}
        <CopyButton icon={Hash} label="Copy todo ID" copied={copiedKey === 'id'} onCopy={() => copy('id', todo.id)} />
          {onEdit && <Button variant="ghost" size="icon" className="h-6 w-6" aria-label="Edit task" onClick={onEdit}><PencilSimple size={13} /></Button>}
          {onDelete && <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" aria-label="Delete task" onClick={onDelete}><Trash size={13} /></Button>}
      </div>
    </div>
  );
}
