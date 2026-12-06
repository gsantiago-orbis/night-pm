import { useMemo } from 'react';
import type { OpenFile, Thought } from '../../types';
import { logoUrl } from '../../assets';
import { useChildProjectData } from '../../hooks/useChildProjectData';
import { ChildrenToggleButton, ChildrenLegend } from '../ui/ChildrenToggleBar';
import { useJsonList } from '../../hooks/useJsonFile';
import { ThoughtCard } from './ThoughtCard';
import { sortThoughtsNewestFirst, type DisplayThought } from './thoughts-data';

interface ThoughtsListViewProps { file: OpenFile; }

export function ThoughtsListView({ file }: ThoughtsListViewProps) {
  const [thoughts] = useJsonList<Thought>(file);

  const {
    showChildren, toggleChildren, childProjects,
    loaded: childrenLoaded, childDisplayItems, toggleChildVisibility, hasProject,
  } = useChildProjectData<Thought>(file.path, 'thoughts.json');

  const allThoughts: DisplayThought[] = useMemo(() => [
    ...thoughts,
    ...childDisplayItems.map((d) => ({ ...d.item, _color: d._color, _projectName: d._projectName })),
  ], [thoughts, childDisplayItems]);

  const sorted = sortThoughtsNewestFirst(allThoughts);

  return (
    <div className="h-full flex flex-col p-4 overflow-auto">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <img src={logoUrl} alt="" className="w-5 h-5 dark:invert" draggable={false} />
          <h2 className="text-lg font-semibold text-foreground">Thoughts</h2>
          <span className="text-xs text-muted-foreground ml-2">{allThoughts.length} thought{allThoughts.length !== 1 ? 's' : ''}</span>
        </div>
        <ChildrenToggleButton showChildren={showChildren} onToggle={toggleChildren} hasProject={hasProject} />
      </div>
      <ChildrenLegend showChildren={showChildren} projects={childProjects} loaded={childrenLoaded} onToggleChild={toggleChildVisibility} />
      <p className="text-xs text-muted-foreground mb-4">
        Press <kbd className="px-1.5 py-0.5 bg-secondary rounded text-[10px]">Shift+Cmd+Y</kbd> to add a thought from anywhere.
      </p>
      {sorted.length === 0 ? (
        <div className="text-sm text-muted-foreground text-center py-8">No thoughts recorded yet</div>
      ) : (
        <div className="space-y-3">
          {sorted.map((t, i) => (
            <ThoughtCard key={`${t._projectName ?? 'own'}-${t.createdOn}-${i}`} thought={t} />
          ))}
        </div>
      )}
    </div>
  );
}
