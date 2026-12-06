import { Lightning } from '@phosphor-icons/react';
import { format, parseISO } from 'date-fns';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Markdown } from '@/components/ui/markdown';
import type { DisplayThought } from './thoughts-data';

export function ThoughtCard({ thought: t }: { thought: DisplayThought }) {
  return (
    <Card style={t._color ? { borderLeftWidth: 3, borderLeftColor: t._color } : undefined}>
      <CardContent className="p-3">
        {t._projectName && (
          <div className="text-[11px] font-semibold mb-1" style={{ color: t._color }}>{t._projectName}</div>
        )}
        <Markdown className="text-sm">{t.thought}</Markdown>
        <div className="flex items-center gap-3 mt-2">
          <span className="text-[10px] text-muted-foreground">{format(parseISO(t.createdOn), 'MMM d, yyyy h:mm a')}</span>
          {t.actionsTriggered.length > 0 && (
            <div className="flex items-center gap-1" title="AI tools that ran while this thought was processed">
              <Lightning size={10} className="text-tone-yellow" weight="fill" />
              {t.actionsTriggered.map((action) => (
                <Badge key={action} variant="outline" className="text-[10px] text-tone-yellow border-tone-yellow/30">{action}</Badge>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
