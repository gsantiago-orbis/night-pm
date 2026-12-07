import { useMemo, useState } from 'react';
import { Copy, FloppyDisk } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { buildStatusReport, renderReportMarkdown } from '../../../shared/report';
import type { Task } from '../../../shared/tasks';
import { copyText } from '../../lib/clipboard';

interface ReportDialogProps {
  tasks: Task[];
  canSave: boolean;
  onClose: () => void;
}

/** A status report built from the board, ready to copy into a message or save in the project. */
export function ReportDialog({ tasks, canSave, onClose }: ReportDialogProps) {
  const [days, setDays] = useState(7);
  const [now] = useState(() => new Date());
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const report = useMemo(() => buildStatusReport(tasks, now, { days }), [tasks, now, days]);
  const markdown = useMemo(() => renderReportMarkdown(report), [report]);

  async function copy() {
    const ok = await copyText(markdown);
    setFailed(!ok);
    setMessage(ok ? 'Copied.' : 'Could not copy to the clipboard.');
  }

  async function save() {
    try {
      const result = await window.appAPI.tasks.saveReport(markdown, report.date);
      setFailed(!result.ok);
      setMessage(result.ok ? `Saved to ${result.path}` : result.error);
    } catch (err) {
      setFailed(true);
      setMessage(err instanceof Error ? err.message : 'Could not save the report.');
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>Status report</DialogTitle>
          <DialogDescription>Built from the board: finished, in progress, blocked, overdue and coming up, per team member.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 text-xs">
          <Label htmlFor="report-days" className="font-normal">Period</Label>
          <Input id="report-days" type="number" min={1} max={90} value={days} onChange={(e) => setDays(Math.min(90, Math.max(1, Math.floor(Number(e.target.value) || 1))))} className="h-7 w-16 text-xs" />
          <span className="text-muted-foreground">days back and ahead</span>
        </div>
        <pre aria-label="Report" className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-secondary/40 p-3 text-xs">{markdown}</pre>
        {message && <p role={failed ? 'alert' : 'status'} className={failed ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{message}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" disabled={!canSave} title={canSave ? 'Save in the project\'s reports folder' : 'Open a project to save'} onClick={() => void save()}>
            <FloppyDisk size={14} /> Save to project
          </Button>
          <Button size="sm" className="gap-1.5" onClick={() => void copy()}><Copy size={14} /> Copy</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
