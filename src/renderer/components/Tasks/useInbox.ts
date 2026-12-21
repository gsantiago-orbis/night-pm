import { useCallback, useEffect, useState } from 'react';
import type { InboxItem } from '../../../shared/inbox';
import { useAppStore } from '../../store';
import type { InboxRef } from '../../types';

export interface InboxState {
  items: InboxItem[];
  unread: number;
  hasIdentity: boolean;
  loaded: boolean;
  reload: () => void;
}

export const refOf = (item: InboxItem): InboxRef => ({ id: item.id, scope: item.scope, recipient: item.recipient });

/**
 * The user's inbox, kept current: reloads when an event arrives (delivered here or through the synced
 * folder), when read state changes on another device, when tasks change, and when the project changes.
 */
export function useInbox(): InboxState {
  const [state, setState] = useState<Omit<InboxState, 'reload'>>({ items: [], unread: 0, hasIdentity: true, loaded: false });
  const [tick, setTick] = useState(0);
  const project = useAppStore((s) => s.selectedProjectPath);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    let latest = 0;
    const load = () => {
      const mine = ++latest;
      window.appAPI.inbox.list().then(
        (res) => { if (alive && mine === latest) setState({ items: res.items, unread: res.items.filter((i) => !i.read && !i.archived).length, hasIdentity: res.hasIdentity, loaded: true }); },
        (err: unknown) => console.error('Failed to load the inbox:', err),
      );
    };
    load();
    const offInbox = window.appAPI.inbox.onChanged(load);
    const offTasks = window.appAPI.tasks.onChanged(load);
    return () => { alive = false; offInbox(); offTasks(); };
  }, [project, tick]);

  return { ...state, reload };
}
