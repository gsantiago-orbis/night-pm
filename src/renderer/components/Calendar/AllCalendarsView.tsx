import { X, CalendarBlank } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '../../store';
import { CalendarView } from './CalendarView';
import { useAsyncData } from '../../hooks/useAsyncData';
import { rootsFromKey, rootsKey } from '../../../shared/roots';
import type { CalendarEvent, OpenFile } from '../../types';

interface Props {
  onClose: () => void;
}

const NO_EVENTS: CalendarEvent[] = [];

async function scanCalendars(dir: string): Promise<CalendarEvent[]> {
  const all: CalendarEvent[] = [];
  try {
    const entries = await window.appAPI.fs.readDir(dir);
    for (const entry of entries) {
      if (entry.isFile && entry.name === 'calendar.json') {
        try {
          const raw = await window.appAPI.fs.readFile(entry.path);
          const events: CalendarEvent[] = JSON.parse(raw);
          const projectName = dir.split('/').pop() || 'Unknown';
          for (const evt of events) {
            all.push({ ...evt, title: `[${projectName}] ${evt.title}` });
          }
        } catch { /* skip malformed */ }
      }
      if (entry.isDirectory && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
        const sub = await scanCalendars(entry.path);
        all.push(...sub);
      }
    }
  } catch { /* skip unreadable */ }
  return all;
}

/** The events of every project across all roots (a roots key from `rootsKey`). */
export async function scanCalendarsInRoots(key: string): Promise<CalendarEvent[]> {
  const perRoot = await Promise.all(rootsFromKey(key).map(scanCalendars));
  return perRoot.flat();
}

export function AllCalendarsView({ onClose }: Props) {
  const rootPaths = useAppStore((s) => s.rootPaths);
  const { data, loading } = useAsyncData(rootPaths.length > 0 ? rootsKey(rootPaths) : null, scanCalendarsInRoots);
  const mergedEvents = data ?? NO_EVENTS;

  const dummyFile: OpenFile = { path: '__all_calendars__', name: 'All Calendars', content: '[]' };

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <CalendarBlank size={18} className="text-primary" weight="duotone" />
          <h2 className="text-sm font-semibold text-foreground">All Calendars</h2>
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
          <X size={16} />
        </Button>
      </div>
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">Loading calendars...</div>
      ) : (
        <CalendarView file={dummyFile} extraEvents={mergedEvents} projectLabel="Showing events from all projects" />
      )}
    </div>
  );
}
