import type { Picks, TaskConflict } from '../shared/conflict';
import type { ApplyResult, Proposal, StatusDef, Task, TaskLink, TaskProblem, TaskScope } from '../shared/tasks';
import type { InboxItem } from '../shared/inbox';
export interface DirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isFile: boolean;
}

export interface FileStat {
  size: number;
  isDirectory: boolean;
  isFile: boolean;
  mtime: number;
  ctime: number;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  start: string;
  end: string;
  allDay: boolean;
  createdOn: string;
  recurrence?: {
    frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
    interval?: number;
    endDate?: string;
  };
}

export interface Todo {
  id: string;
  title: string;
  description: string;
  dueDate: string;
  createdOn: string;
  updatedOn: string;
  status: 'created' | 'blocked' | 'done';
  /** Documents, tickets or threads attached to the to-do. */
  links?: TaskLink[];
}

export interface RelatedContact {
  relatedContactId: string;
  relationship: string;
}

export interface Contact {
  id: string;
  name: string;
  title: string;
  info: string;
  relatedContacts: RelatedContact[];
}

export interface Thought {
  thought: string;
  /**
   * Names of the AI tools that ran as a side effect of processing this thought, for
   * example `todo_add_task`, `contact_add`, `calendar_add_event`. This is NOT a tag or
   * label list. It is filled by the main process from the tool calls the AI session
   * actually made (see src/main/thought-actions.ts), not by the model.
   */
  actionsTriggered: string[];
  createdOn: string;
}

export interface ProjectInfo {
  name: string;
  description: string;
  whoAmI: string;
  created: string;
  tags: string[];
}

export interface Idea {
  id: string;
  title: string;
  description: string;
  createdOn: string;
  tags?: string[];
}

export interface Secret {
  id: string;
  text: string;
  createdOn: string;
}

export interface Standup {
  id: string;
  date: string;
  startDate?: string;
  endDate?: string;
  summary: string;
  done: string[];
  inProgress: string[];
  blocked: string[];
  /** Tasks not started but due within a week; absent in standups saved before tasks were included. */
  comingUp?: string[];
  events: string[];
  createdOn: string;
}

export interface ProjectEntry {
  name: string;
  description: string;
  path: string;
  children: ProjectEntry[];
}

export interface OpenFile {
  path: string;
  name: string;
  content?: string;
}

export type ProviderId = 'claude' | 'gemini' | 'codex' | 'opencode';

export interface ClaudeSettings {
  authMode: 'auto' | 'vertex' | 'api-key';
  anthropicApiKey: string;
  vertexProjectId: string;
  vertexRegion: string;
  model: string;
  permissionMode: string;
  effort: string;
}

export interface GeminiSettings {
  apiKey: string;
  model: string;
}

export interface CodexSettings {
  apiKey: string;
  model: string;
}

export interface OpenCodeSettings {
  provider: string;
  apiKey: string;
  model: string;
}

export interface AppSettings {
  provider: ProviderId;

  claude: ClaudeSettings;
  gemini: GeminiSettings;
  codex: CodexSettings;
  opencode: OpenCodeSettings;

  maxTurns: number;
  skills: string[];
  lastProjectPath: string;
  /** The folders scanned for projects, in sidebar order. */
  rootPaths: string[];
  selectedProjectPath: string;
  /** Shared folder for team tasks. Empty = not configured. */
  teamTasksFolder: string;
  myName: string;
  remindersEnabled: boolean;
  reminderHour: number;
  runInBackground: boolean;
  theme: 'light' | 'dark';
}

export type AIMessage =
  | { type: 'text'; text: string; isPartial?: boolean }
  | { type: 'tool_use'; id: string; tool: string; input: unknown }
  | { type: 'tool_result'; id?: string; tool?: string; output: string; isError?: boolean }
  | { type: 'tool_progress'; tool: string; elapsedSeconds: number }
  | { type: 'thinking'; text: string }
  | { type: 'error'; message: string }
  | { type: 'system'; text?: string; model?: string; tools?: string[]; mcpServers?: unknown[] };

export type AIResult = {
  type: 'result';
  cost: number;
  inputTokens: number;
  outputTokens: number;
  numTurns: number;
  stopReason: string | null;
  sessionId: string;
  isError: boolean;
  result?: string;
  errors?: string[];
};

/** @deprecated Use AIMessage */
export type ClaudeMessage = AIMessage;
/** @deprecated Use AIResult */
export type ClaudeResult = AIResult;

export type SessionInfo = {
  sessionId: string;
  summary: string;
  lastModified: number;
  firstPrompt?: string;
};

export interface McpServerStatus {
  running: boolean;
  port: number | null;
  connections: number;
  url: string | null;
}

export interface ProviderAvailability {
  id: ProviderId;
  displayName: string;
  available: boolean;
  installUrl: string;
  description: string;
}

export interface ShellResult { ok: boolean; error?: string }

export interface ArchivedTask {
  file: string;
  scope: TaskScope;
  id: string;
  title: string;
  assignee: string;
  due: string;
  archivedAt: string;
}

export interface TasksAPI {
  list: () => Promise<{ tasks: Task[]; problems: TaskProblem[]; conflicts: TaskConflict[]; dirs: { project: string | null; team: string | null }; statuses: StatusDef[]; configWarnings: string[] }>;
  proposals: () => Promise<Proposal[]>;
  /** Write an approved proposal. A delete needs `confirmDelete: true`, passed only after a second prompt. */
  apply: (id: string, opts?: { confirmDelete?: boolean }) => Promise<ApplyResult>;
  reject: (id: string) => Promise<boolean>;
  save: (req: TaskSaveRequest) => Promise<{ ok: true; task: Task } | { ok: false; error: string }>;
  delete: (req: TaskDeleteRequest, confirmDelete: boolean) => Promise<{ ok: boolean; error?: string }>;
  /** Merge two files that share an id into the first one (using the choices) and move the second to the Trash. */
  resolveConflict: (req: { scope: TaskScope; id: string; fileA: string; fileB: string; hashA: string; hashB: string; picks: Picks }) => Promise<{ ok: true; task: Task } | { ok: false; error: string }>;
  /** Tasks that were deleted from the board (soft delete), newest first. */
  listArchived: () => Promise<ArchivedTask[]>;
  /** Move an archived task back to its folder; it never replaces a task that is already there. */
  restore: (req: { scope: TaskScope; file: string }) => Promise<{ ok: true; file: string } | { ok: false; error: string }>;
  /** Copy to-dos from todos.json into task files (same ids; nothing is overwritten or removed). */
  importTodos: () => Promise<{ ok: true; imported: number; skipped: number } | { ok: false; error: string }>;
  /** Save a status report as reports/status-YYYY-MM-DD.md in the project (never replaces an earlier one). */
  /** Write the board's statuses to tasksConfig.json (where it already is, else the team or project tasks folder). */
  saveConfig: (config: { statuses: StatusDef[] }) => Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  saveReport: (content: string, date: string) => Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  /** Fires when task files or pending proposals change. Returns an unsubscribe function. */
  onChanged: (callback: () => void) => () => void;
  /** Fires when the user clicks a notification; `proposals` means the proposals list was wanted. */
  onOpen: (callback: (target?: string) => void) => () => void;
}

export interface TaskFields {
  title?: string; status?: string; assignee?: string; createdBy?: string; due?: string; priority?: string;
  tags?: string[]; links?: TaskLink[]; addLinks?: TaskLink[]; removeLinks?: string[]; body?: string;
  remind?: string; repeat?: string; parent?: string; blockedBy?: string[]; rank?: number | null;
  addComment?: string; commentBy?: string;
}
export interface TaskSaveRequest { scope: TaskScope; id?: string; expectedHash?: string; fields: TaskFields }
export interface TaskDeleteRequest { scope: TaskScope; id: string; expectedHash?: string }

/** Which inbox event, for marking it read or unread. */
export interface InboxRef { id: string; scope: TaskScope; recipient: string }

export interface InboxAPI {
  /** The user's mentions and new links on their tasks, newest first. `hasIdentity` is false when "My name" is empty. */
  list: () => Promise<{ items: InboxItem[]; hasIdentity: boolean }>;
  markRead: (refs: InboxRef[]) => Promise<{ ok: true } | { ok: false; error: string }>;
  markUnread: (refs: InboxRef[]) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** Take items out of the inbox list (they count as read); unarchive brings them back. */
  archive: (refs: InboxRef[]) => Promise<{ ok: true } | { ok: false; error: string }>;
  unarchive: (refs: InboxRef[]) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** Fires when an inbox changes (a new event, or read state from another device). Returns an unsubscribe function. */
  onChanged: (callback: () => void) => () => void;
}

export interface AppAPI {
  tasks: TasksAPI;
  inbox: InboxAPI;
  app: {
    /** Resolves true when accepted; false when the path is not a project folder (BRAND.projectFile missing). */
    setActiveProject: (projectPath: string) => Promise<boolean>;
    onActiveProjectChanged: (callback: (projectPath: string) => void) => () => void;
  };
  shell: {
    /** Reveal a file in Finder / Explorer. Resolves false for a non-absolute path. */
    showItemInFolder: (filePath: string) => Promise<boolean>;
    /** Open with the default program. `ok: false` carries a message for the user (missing file, or a type that runs programs). */
    openPath: (filePath: string) => Promise<ShellResult>;
    /** Move to the Trash / Recycle Bin (recoverable). */
    trashItem: (filePath: string) => Promise<ShellResult>;
  };
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
    onFullscreenChanged: (callback: (isFullscreen: boolean) => void) => () => void;
  };
  settings: {
    get: () => Promise<AppSettings>;
    set: (settings: Partial<AppSettings>) => Promise<AppSettings>;
  };
  ai: {
    thought: (text: string, filePath?: string, projectPath?: string) => Promise<void>;
    thoughtFollowup: (text: string, filePath?: string) => Promise<void>;
    abort: (filePath?: string) => Promise<void>;
    consoleRun: (command: string) => Promise<void>;
    consoleFollowup: (text: string) => Promise<void>;
    consoleAbort: () => Promise<void>;
    listSessions: () => Promise<SessionInfo[]>;
    resumeSession: (sessionId: string) => Promise<void>;
    hide: () => Promise<void>;
    detectProviders: () => Promise<ProviderAvailability[]>;
    getActiveProvider: () => Promise<ProviderId>;
    onMessage: (cb: (msg: AIMessage) => void) => () => void;
    onProgress: (cb: (msg: AIMessage) => void) => () => void;
    onDone: (cb: (result: AIResult) => void) => () => void;
    onConsoleMessage: (cb: (msg: AIMessage) => void) => () => void;
    onConsoleProgress: (cb: (msg: AIMessage) => void) => () => void;
    onConsoleDone: (cb: (result: AIResult) => void) => () => void;
  };
  fs: {
    readDir: (dirPath: string) => Promise<DirEntry[]>;
    readFile: (filePath: string) => Promise<string>;
    writeFile: (filePath: string, content: string) => Promise<void>;
    createFile: (filePath: string, content: string) => Promise<void>;
    createDir: (dirPath: string) => Promise<void>;
    /** Copy a file next to itself under a free name ("a copy.md"). */
    duplicate: (filePath: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
    deleteFile: (filePath: string) => Promise<void>;
    deleteDir: (dirPath: string) => Promise<void>;
    rename: (oldPath: string, newPath: string) => Promise<void>;
    stat: (filePath: string) => Promise<FileStat>;
    exists: (filePath: string) => Promise<boolean>;
    watch: (filePath: string) => Promise<void>;
    unwatch: (filePath: string) => Promise<void>;
    onFileChanged: (callback: (filePath: string, content: string) => void) => () => void;
    watchDir: (dirPath: string) => Promise<void>;
    unwatchDir: (dirPath: string) => Promise<void>;
    onDirChanged: (callback: (dirPath: string) => void) => () => void;
  };
  dialog: {
    openDirectory: () => Promise<string | null>;
    openFile: (filters?: { name: string; extensions: string[] }[]) => Promise<string | null>;
    saveFile: (defaultName: string, filters?: { name: string; extensions: string[] }[]) => Promise<string | null>;
  };
  export: {
    html: (filePath: string, html: string) => Promise<void>;
    pdf: (filePath: string, html: string) => Promise<void>;
    captureUrl: (url: string, width: number, height: number) => Promise<string | null>;
  };
  project: {
    scaffold: (parentPath: string, name: string) => Promise<string>;
    list: () => Promise<ProjectEntry[]>;
    isProject: (dirPath: string) => Promise<boolean>;
  };
  mcp: {
    status: () => Promise<McpServerStatus>;
    restart: () => Promise<McpServerStatus>;
  };
}

declare global {
  interface Window {
    appAPI: AppAPI;
  }
}
