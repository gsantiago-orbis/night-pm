import type { CSSProperties } from 'react';
import { DEFAULT_STATUSES, type StatusDef, type TaskStatus } from '../../../shared/tasks';

/** Theme classes for the built-in statuses. A colour from tasksConfig.json overrides them with an inline style. */
const BUILTIN: Record<string, { dot: string; softDot: string; badge: string; edge: string }> = {
  todo: { dot: 'bg-muted-foreground', softDot: 'bg-muted-foreground/50', badge: 'bg-secondary text-muted-foreground', edge: 'border-l-muted-foreground/40' },
  doing: { dot: 'bg-primary', softDot: 'bg-primary', badge: 'bg-primary/15 text-primary', edge: 'border-l-primary' },
  blocked: { dot: 'bg-tone-red', softDot: 'bg-tone-red', badge: 'bg-tone-red/15 text-tone-red', edge: 'border-l-tone-red' },
  done: { dot: 'bg-tone-green', softDot: 'bg-tone-green', badge: 'bg-tone-green/15 text-tone-green', edge: 'border-l-tone-green' },
};
const NEUTRAL = BUILTIN.todo;

interface Look {
  className: string;
  style?: CSSProperties;
}

/** The configured definition for an id; a status that is no longer configured still shows under its own id. */
export function statusDef(statuses: readonly StatusDef[], id: TaskStatus): StatusDef {
  return statuses.find((s) => s.id === id) ?? DEFAULT_STATUSES.find((s) => s.id === id) ?? { id, label: id };
}

function tone(def: StatusDef) {
  return BUILTIN[def.id] ?? NEUTRAL;
}

export function statusDot(def: StatusDef, soft = false): Look {
  return def.color ? { className: '', style: { backgroundColor: def.color } } : { className: soft ? tone(def).softDot : tone(def).dot };
}

export function statusBadge(def: StatusDef): Look {
  return def.color ? { className: '', style: { color: def.color, backgroundColor: `${def.color}26` } } : { className: tone(def).badge };
}

export function statusEdge(def: StatusDef): Look {
  return def.color ? { className: '', style: { borderLeftColor: def.color } } : { className: tone(def).edge };
}
