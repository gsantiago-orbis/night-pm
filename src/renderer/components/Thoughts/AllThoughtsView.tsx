import { useMemo } from 'react';
import { X, Lightning, Eye, EyeSlash } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAppStore } from '../../store';
import { useAsyncData } from '../../hooks/useAsyncData';
import { useToggledNames } from '../../hooks/useToggledNames';
import { ThoughtCard } from './ThoughtCard';
import { scanAllThoughtsInRoots, mergeVisibleThoughts, type ProjectThoughts } from './thoughts-data';
import { rootsKey } from '../../../shared/roots';

interface Props {
  onClose: () => void;
}

const NO_PROJECTS: ProjectThoughts[] = [];

export function AllThoughtsView({ onClose }: Props) {
  const rootPaths = useAppStore((s) => s.rootPaths);
  const key = rootPaths.length > 0 ? rootsKey(rootPaths) : null;
  const { data, loading } = useAsyncData(key, scanAllThoughtsInRoots);
  const [hiddenNames, toggleProject] = useToggledNames(key);

  const projects = data ?? NO_PROJECTS;
  const visibleThoughts = useMemo(() => mergeVisibleThoughts(projects, hiddenNames), [projects, hiddenNames]);
  const visibleProjectCount = projects.filter((p) => !hiddenNames.has(p.name)).length;

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Lightning size={18} className="text-primary" weight="duotone" />
          <h2 className="text-sm font-semibold text-foreground">All Thoughts</h2>
          <span className="text-xs text-muted-foreground">
            {visibleThoughts.length} thought{visibleThoughts.length !== 1 ? 's' : ''} across {visibleProjectCount} project{visibleProjectCount !== 1 ? 's' : ''}
          </span>
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose} title="Close">
          <X size={16} />
        </Button>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">Loading thoughts...</div>
      ) : (
        <div className="flex-1 flex flex-col p-4 overflow-auto">
          {projects.length > 0 && (
            <div className="flex items-center gap-3 mb-3 flex-wrap">
              <span className="text-[11px] text-muted-foreground font-medium">Projects:</span>
              {projects.map((p) => {
                const visible = !hiddenNames.has(p.name);
                return (
                  <button
                    key={p.path}
                    className={cn(
                      'flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] transition-all border',
                      visible ? 'border-transparent' : 'border-border opacity-40',
                    )}
                    style={visible ? { backgroundColor: `${p.color}20`, color: p.color } : undefined}
                    onClick={() => toggleProject(p.name)}
                    title={visible ? `Hide ${p.name}` : `Show ${p.name}`}
                  >
                    {visible ? <Eye size={12} /> : <EyeSlash size={12} />}
                    {p.name}
                    <span className="text-[10px] opacity-70">({p.thoughts.length} thoughts)</span>
                  </button>
                );
              })}
            </div>
          )}

          {visibleThoughts.length === 0 ? (
            <div className="text-sm text-muted-foreground text-center py-8">
              {projects.length === 0 ? 'No thoughts recorded in any project yet' : 'All projects are hidden'}
            </div>
          ) : (
            <div className="space-y-3">
              {visibleThoughts.map((t, i) => (
                <ThoughtCard key={`${t._projectName}-${t.createdOn}-${i}`} thought={t} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
