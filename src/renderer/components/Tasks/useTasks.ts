import { useEffect, useState } from 'react';
import type { TaskConflict } from '../../../shared/conflict';
import type { Proposal, Task, TaskProblem } from '../../../shared/tasks';
import { useAppStore } from '../../store';

export interface TasksState {
  tasks: Task[];
  problems: TaskProblem[];
  conflicts: TaskConflict[];
  dirs: { project: string | null; team: string | null };
  proposals: Proposal[];
  loaded: boolean;
}

const EMPTY: TasksState = { tasks: [], problems: [], conflicts: [], dirs: { project: null, team: null }, proposals: [], loaded: false };

async function fetchState(): Promise<TasksState> {
  const [list, proposals] = await Promise.all([window.appAPI.tasks.list(), window.appAPI.tasks.proposals()]);
  return { ...list, proposals, loaded: true };
}

/**
 * Tasks and pending proposals, kept current: reloads when files change on disk
 * (a teammate's edit arriving through a synced folder, an applied proposal)
 * and when the active project changes.
 */
export function useTasks(): TasksState {
  const [state, setState] = useState<TasksState>(EMPTY);
  const project = useAppStore((s) => s.selectedProjectPath);

  useEffect(() => {
    let alive = true;
    let latest = 0;
    const load = () => {
      const mine = ++latest;
      fetchState().then(
        (next) => { if (alive && mine === latest) setState(next); },
        (err: unknown) => console.error('Failed to load tasks:', err),
      );
    };
    load();
    const off = window.appAPI.tasks.onChanged(load);
    return () => { alive = false; off(); };
  }, [project]);

  return state;
}

/** Number of proposals waiting for the user, for the sidebar badge. */
export function useProposalCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => {
      window.appAPI.tasks.proposals().then(
        (list) => { if (alive) setCount(list.length); },
        () => undefined,
      );
    };
    load();
    const off = window.appAPI.tasks.onChanged(load);
    return () => { alive = false; off(); };
  }, []);
  return count;
}
