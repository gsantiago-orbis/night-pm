import type { Icon } from '@phosphor-icons/react';
import {
  Package, BracketsCurly, ChartBar, Cube, Database, Envelope, File, FileC, FileCode, FileCpp, FileCsv, FileCSharp, FileCss,
  FileDashed, FileDoc, FileHtml, FileImage, FileJs, FileJsx, FileLock, FileMd, FilePdf, FilePpt, FilePy, FileRs, FileSql, FileSvg,
  FileText, FileTs, FileTsx, FileTxt, FileVideo, FileVue, FileXls, FileZip, FileAudio, Gear, GitBranch, HardDrive, Key, Notebook,
  NotePencil, Scales, Terminal, TextAa, Wrench, CalendarBlank, CheckSquare, Users, Brain, Lightbulb, Lock, Megaphone, ProjectorScreenChart, Kanban,
} from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import { extensionOf, fileKind, type FileKind } from '../../lib/file-types';
import { BRAND } from '../../../brand';

interface Look { Icon: Icon; tone: string }

const MUTED = 'text-muted-foreground';
const LOOKS: Record<FileKind, Look> = {
  // Office keeps each application's colour family so a folder of documents is scannable at a glance.
  word: { Icon: FileDoc, tone: 'text-tone-accent' },
  excel: { Icon: FileXls, tone: 'text-tone-green' },
  powerpoint: { Icon: FilePpt, tone: 'text-tone-peach' },
  visio: { Icon: FileDashed, tone: 'text-tone-accent2' },
  onenote: { Icon: NotePencil, tone: 'text-tone-accent2' },
  outlook: { Icon: Envelope, tone: 'text-tone-accent' },
  project: { Icon: ChartBar, tone: 'text-tone-green' },
  publisher: { Icon: FileText, tone: 'text-tone-accent2' },
  'office-other': { Icon: FileText, tone: MUTED },
  pdf: { Icon: FilePdf, tone: 'text-tone-red' },
  csv: { Icon: FileCsv, tone: 'text-tone-green' },
  image: { Icon: FileImage, tone: 'text-tone-accent2' },
  svg: { Icon: FileSvg, tone: 'text-tone-yellow' },
  video: { Icon: FileVideo, tone: 'text-tone-peach' },
  audio: { Icon: FileAudio, tone: 'text-tone-accent2' },
  archive: { Icon: FileZip, tone: 'text-tone-yellow' },
  font: { Icon: TextAa, tone: MUTED },
  'disk-image': { Icon: HardDrive, tone: MUTED },
  binary: { Icon: Cube, tone: MUTED },
  database: { Icon: Database, tone: 'text-tone-accent2' },
  notebook: { Icon: Notebook, tone: 'text-tone-peach' },
  markdown: { Icon: FileMd, tone: MUTED },
  text: { Icon: FileTxt, tone: MUTED },
  log: { Icon: FileText, tone: MUTED },
  json: { Icon: BracketsCurly, tone: 'text-tone-yellow' },
  config: { Icon: Gear, tone: MUTED },
  env: { Icon: Key, tone: 'text-tone-yellow' },
  shell: { Icon: Terminal, tone: 'text-tone-green' },
  javascript: { Icon: FileJs, tone: 'text-tone-yellow' },
  typescript: { Icon: FileTs, tone: 'text-tone-accent' },
  react: { Icon: FileTsx, tone: 'text-tone-accent2' },
  html: { Icon: FileHtml, tone: 'text-tone-peach' },
  css: { Icon: FileCss, tone: 'text-tone-accent2' },
  python: { Icon: FilePy, tone: 'text-tone-yellow' },
  rust: { Icon: FileRs, tone: 'text-tone-peach' },
  c: { Icon: FileC, tone: 'text-tone-accent' },
  cpp: { Icon: FileCpp, tone: 'text-tone-accent' },
  csharp: { Icon: FileCSharp, tone: 'text-tone-green' },
  sql: { Icon: FileSql, tone: 'text-tone-accent2' },
  vue: { Icon: FileVue, tone: 'text-tone-green' },
  code: { Icon: FileCode, tone: MUTED },
  lock: { Icon: FileLock, tone: MUTED },
  secret: { Icon: Key, tone: 'text-tone-red' },
  git: { Icon: GitBranch, tone: 'text-tone-peach' },
  docker: { Icon: Package, tone: 'text-tone-accent' },
  make: { Icon: Wrench, tone: MUTED },
  license: { Icon: Scales, tone: MUTED },
  unknown: { Icon: File, tone: MUTED },
};

/** FalconPM's own data files, recognised by exact name. */
const SPECIAL: Record<string, Look> = {
  'calendar.json': { Icon: CalendarBlank, tone: 'text-tone-peach' },
  'todos.json': { Icon: CheckSquare, tone: 'text-tone-green' },
  'contacts.json': { Icon: Users, tone: 'text-primary' },
  'thoughts.json': { Icon: Brain, tone: 'text-tone-accent2' },
  'ideas.json': { Icon: Lightbulb, tone: 'text-tone-yellow' },
  'secrets.json': { Icon: Lock, tone: MUTED },
  'standup.json': { Icon: Megaphone, tone: 'text-tone-accent2' },
  'tasksConfig.json': { Icon: Kanban, tone: 'text-primary' },
  [BRAND.projectFile]: { Icon: ProjectorScreenChart, tone: 'text-primary' },
};

/** The icon and colour for a file name. Exported so tests can assert the mapping without rendering. */
export function fileLook(name: string): Look {
  const special = SPECIAL[name];
  if (special) return special;
  if (fileKind(name) === 'react' && extensionOf(name) === 'jsx') return { Icon: FileJsx, tone: 'text-tone-accent2' };
  return LOOKS[fileKind(name)];
}

interface FileIconProps {
  name: string;
  size?: number;
  className?: string;
}

export function FileIcon({ name, size = 14, className }: FileIconProps) {
  const { Icon: Glyph, tone } = fileLook(name);
  return <Glyph size={size} className={cn('shrink-0', tone, className)} weight="duotone" aria-hidden="true" />;
}
