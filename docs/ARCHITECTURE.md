# Architecture

This document describes the technical architecture of FalconPM for contributors who want to understand how the pieces fit together.

## Overview

FalconPM is an Electron app with three processes:

1. **Main Process** (Node.js) -- manages windows, IPC, settings, AI provider connections, and MCP tools.
2. **Renderer Process** (React) -- the UI. Communicates with the main process exclusively through IPC via the preload bridge.
3. **AI Engine** (external) -- an AI CLI (Claude Code, Gemini CLI, Codex, or OpenCode) that FalconPM spawns or connects to as a subprocess.

```
+-----------------------+         +----------------------+
|   Renderer (React)    |  IPC    |    Main Process      |
|                       |<------->|                      |
|  Sidebar / FileTree   |         |  engine.ts           |
|  TabBar / ContentArea |         |  providers/claude.ts  |
|  ThoughtsOverlay      |         |  providers/gemini.ts  |
|  AIConsole            |         |  providers/codex.ts   |
|  SettingsPanel        |         |  providers/opencode.ts|
|  CalendarView         |         |  mcp-tools.ts        |
|  TodosView            |         |  settings.ts         |
|  ContactsView         |         |  keychain.ts         |
|  IdeasView            |         |  ipc-handlers.ts     |
|  SecretsView          |         |                      |
|  ProjectInfoView      |         |                      |
|  DocChatPanel         |         |                      |
|  AllCalendarsView     |         |                      |
+-----------------------+         +----------+-----------+
                                             |
                                    spawns / connects
                                             |
                                  +----------v-----------+
                                  |   AI Engine (CLI)     |
                                  |   Claude / Gemini /   |
                                  |   Codex / OpenCode    |
                                  +-----------------------+
```

## Data Model

All data is stored as plain files in the project directory. There is no database.

### Project Structure

A folder is a project if and only if it contains a `project.fpm` file.

```
my-project/
  project.fpm          # Project identity (JSON)
  info.md               # Project description, Markdown
  calendar.json         # Array of CalendarEvent objects
  todos.json            # Array of Todo objects
  contacts.json         # Array of Contact objects
  thoughts.json         # Array of Thought objects
  ideas.json            # Array of Idea objects
  secrets.json          # Array of Secret objects (private)
  docs/                 # Markdown documents
    meeting-notes.md
    design-spec.md
  .falconpm/             # FalconPM config (optional)
    AGENT.md            # Shared AI instructions
    CLAUDE.md           # Claude-specific instructions
    GEMINI.md           # Gemini-specific instructions
    mcp.json            # Additional MCP servers
    agents.json         # Custom agent definitions
```

### Data Schemas

**ProjectInfo (project.fpm)**
```json
{ "name": "string", "description": "string", "whoAmI": "string", "created": "ISO8601", "tags": ["string"] }
```

**CalendarEvent**
```json
{ "id": "uuid", "title": "string", "description": "string", "start": "ISO8601", "end": "ISO8601", "allDay": false, "createdOn": "ISO8601", "recurrence": { "frequency": "daily|weekly|monthly|yearly", "interval": 1, "endDate": "ISO8601" } }
```

**Todo**
```json
{ "id": "uuid", "title": "string", "description": "string", "dueDate": "ISO8601", "createdOn": "ISO8601", "updatedOn": "ISO8601", "status": "created|blocked|done" }
```

**Contact**
```json
{ "id": "uuid", "name": "string", "title": "string", "info": "string", "relatedContacts": [{ "relatedContactId": "uuid", "relationship": "string" }] }
```

**Thought**
```json
{ "thought": "string", "actionsTriggered": ["string"], "createdOn": "ISO8601" }
```

**Idea**
```json
{ "id": "uuid", "title": "string", "description": "string", "createdOn": "ISO8601", "tags": ["string"] }
```

**Secret**
```json
{ "id": "uuid", "text": "string", "createdOn": "ISO8601" }
```

## Project Identity and Context

The `project.fpm` file serves as the project identifier. When a project is active, `engine.ts` reads this file and prepends the project context (name, description, whoAmI, tags) to every AI conversation's system prompt -- thoughts, console, and document chat sessions alike.

This means the AI always knows which project it's working on and what role the user plays.

### Nested Project Discovery

Projects can be nested arbitrarily (e.g., "Company" containing "Product A" and "Product B"). There can be several roots (`rootPaths` in the settings, in sidebar order). The `project_list` MCP tool recursively scans every root and returns one list of all projects, each top-level project tagged with its `root`. A root that cannot be read, such as a synced library that is offline, contributes nothing and does not hide the others. A settings file from before multiple roots has only `lastProjectPath`, which becomes the single root the first time it is read. Non-project folders are traversed but not included as nodes.

## Provider System

The provider system is the core abstraction that lets FalconPM work with multiple AI engines.

### Interface

Every provider implements `AIProvider` from `src/main/providers/types.ts`:

```typescript
interface AIProvider {
  readonly id: ProviderId;
  readonly displayName: string;
  startSession(opts: StartSessionOpts): Promise<void>;
  sendFollowup(key, text, send, ...channels): Promise<void>;
  stopSession(key: string): void;
  listSessions(projectPath: string): Promise<SessionInfo[]>;
}
```

### Engine

`src/main/engine.ts` is the orchestrator. It:

1. Initializes all four providers with their async config getters.
2. Reads `settings.provider` to determine which one is active.
3. Loads project context from `project.fpm` and project instructions (AGENT.md + provider override).
4. Optionally appends document context for doc-chat sessions.
5. Delegates `startConversation`, `sendFollowup`, `stopConversation`, and `listSessions` to the active provider.

### Message Flow

```
User types thought
       |
       v
ThoughtsOverlay calls window.appAPI.ai.thought(text)
       |
       v
preload.ts -> ipcRenderer.invoke('ai:thought', text)
       |
       v
main.ts IPC handler -> engine.startConversation(...)
       |
       v
engine.ts -> loadProjectContext + loadInstructions -> activeProvider.startSession(opts)
       |
       v
Provider adapter (e.g. claude.ts) -> spawns AI process, sends prompt
       |
       v
AI process streams responses back
       |
       v
Provider adapter -> sends to renderer via IPC channels (ai:message, ai:progress, ai:done)
       |
       v
ThoughtsOverlay receives messages and renders them
```

### Normalized Message Types

All providers emit the same message types to the renderer:

| Type | Description |
|------|-------------|
| `text` | Assistant text response |
| `tool_use` | AI is calling a tool (name + input) |
| `tool_result` | Tool execution result |
| `tool_progress` | Tool is still running (elapsed time) |
| `thinking` | AI reasoning (if supported) |
| `error` | Error message |
| `system` | System info (model, tools, MCP servers) |

## Calendar System

The calendar supports three view modes:

- **Month view**: Traditional grid with events overlaid on days.
- **Week view**: 7-column hourly grid with events positioned by time.
- **Day view**: Single-column hourly grid.

### Recurring Events

Events can have a `recurrence` field with `frequency` (daily/weekly/monthly/yearly), optional `interval` (every N units), and optional `endDate`. Recurring events are expanded into virtual instances at render time within the visible date range. The base event is stored once; instances are generated on the fly.

### All-Calendars View

Accessible from the sidebar calendar icon. Scans all project directories under every root in `rootPaths` for `calendar.json` files, merges events, and prefixes titles with the project name.

## Document Editor AI Chat

The TipTap markdown editor includes a toggleable AI chat side panel (`DocChatPanel`). This panel reuses the thought system -- when the user sends a message, it calls the same `ai:thought` IPC with the file path as context. The AI engine reads the file directly using its file access tools rather than having the content injected into the system prompt.

Each document chat uses the conversation key `doc:<filePath>` so documents have independent chat histories. Messages are routed to the sender window (`event.sender`), so the ThoughtsOverlay (in its own window) and DocChatPanel (in the main window) never cross-talk. Document chat messages are also logged to `thoughts.json` (prefixed with the filename) for a unified thought history.

## File Explorer

### Context Menu and Inline Creation

Right-clicking a folder shows a context menu with **New Doc**, **New File**, **New Folder**, and **New Project**. Selecting any of these expands the folder and inserts an inline text input at the top of its children. The user types a name and presses Enter to create, or Escape to cancel. "New Doc" automatically appends `.md` and seeds the file with a `# Title` heading. Renaming also uses an inline input.

### Active Project Selection

Only a folder that contains the project identity file (`project.fpm`) can become the active project. Double-clicking a project folder, or choosing **Set as Active Project** from its context menu (the menu entry is disabled for plain folders), calls `app:setActiveProject`. Double-clicking a plain folder only expands or collapses it. Each root's heading in the sidebar can be selected by double-clicking it when that root is itself a project.

The check lives in the main process (`isProjectDirectory` in `src/main/utils.ts`) so it cannot be bypassed: `app:setActiveProject` resolves `false` for non-projects, the `project_set_active` MCP tool returns an error, the `projectPath` argument of `ai:thought` is ignored unless it is a project, and a persisted selection that is no longer a project is dropped at startup.

### Auto-Refresh

The sidebar registers a recursive directory watcher on each root path via `fs.watch(dirPath, { recursive: true })`. When files are created, deleted, or renamed, the watcher fires a debounced (500ms) `fs:dirChanged` event. The event names the folder that changed, so the sidebar re-reads only that root's tree.

Each expanded `FileTreeItem` wraps the parent's `onRefresh` callback so that it re-reads its own children before propagating the refresh upward. This ensures renames, deletions, and creations inside nested folders are immediately reflected without collapsing the tree.

## Inbox

The inbox tells each person about task changes that concern them: an `@mention` in a comment or the notes, a task assigned to them, a comment on a task they are assigned to or created, and a link added to a task assigned to them. It is files, like everything else, and it lives next to the tasks so it travels through the same synced folder:

```
<project>/.inbox/                       (team tasks: <team folder>/.inbox/)
  hanat-samatar/                        one folder per person (recipientKey of their name)
    tmp/<id>.<device>.<pid>.<rand>      being written; never read; removed after a day if abandoned
    items/<id>.json                     one event; complete the moment it appears; never changed again
    read/<id>~<device>                  empty marker: that device marked the event read
    archived/<id>~<device>              empty marker: that device archived the event (archived also counts as read)
```

**Who writes events.** The app that writes a task change: `userSave` (the board) and `apply` (an approved proposal) compare the task before and after (`inboxEventsFor` in `src/shared/inbox.ts`). A new comment that names `@Hanat Samatar`, or notes that newly name her, give her a `mention`. A new or changed assignee gets `assigned`. A new comment gives the assignee and the creator (`createdBy`) a `comment`, unless it already mentions them. A link that was not on the task before gives the assignee a `link`. Nobody is told about their own change. When the user applies a proposal, items it creates for the user arrive already read, because they just reviewed that change; a mention of the user stays unread. Names with spaces are matched against the people the board knows (assignees, comment authors and "My name"); anything else after `@` is kept as a handle. Delivery happens after the task file is written and never fails the save.

**Why one file per event, and not a list.** Mentions are written by many people at once, on different computers, through OneDrive or SharePoint sync. A shared file (`inbox.json`, or a log everyone appends to) breaks in every one of those cases: two appends on two computers become a sync "conflicted copy" and one of them is lost; a lock file does not travel through sync; and SQLite's own documentation says WAL mode does not work on a network or synced filesystem. The Maildir layout above needs no lock at all, because no file is ever written by two writers:

- Delivery writes and flushes a uniquely named file in `tmp/`, then renames it into `items/`. A rename inside one folder tree is atomic, so a reader sees no file or the whole file. Readers list `items/` only.
- An event's id is a hash of its content (what, for whom, which task, when, which words or link), and the file holds nothing else: no delivery time, no device. Two devices delivering the same event write byte-identical files under the same name, so a retry is harmless and a sync client has nothing to conflict on.
- Two different events are two different files, even in the same millisecond. There is no counter and no shared index to race on.
- Read state is one empty marker per event per device, created with `O_EXCL`. A device only ever creates its own markers, and an event is read when any of the person's devices has a marker. "Mark unread" removes the markers. The device id is kept in the app's own data folder (`inbox-device-id`), never in a synced one.
- Files that are not valid events (a sync client's `name (1).json`, a hand edit, a file still arriving) are skipped, never an error.

**Reading.** `inbox:list` lists the folders of the user's own names ("My name" in Settings, comma-separated) in the project and team inboxes. The app watches those `items/` and `read/` folders, so an event from a teammate's computer, or read state from the user's other computer, shows up as soon as sync brings it. The sidebar's **Inbox** entry (⌘⇧M / Ctrl+Shift+M) and the board's Inbox button show the unread count. The inbox can be filtered by kind, grouped by task, and archived; opening an item scrolls to and highlights the comment it is about.

**Notifications.** The main process (`src/main/inbox/notifier.ts`) shows a desktop notification for new unread, unarchived items while the window is not focused; several new items share one notification. The ids already seen are kept in the app's data folder (`inbox-seen.json`). The first time an inbox folder is seen (a new project, a new team folder), what is already in it is taken in silently, so switching projects never replays old items. Agents can read an inbox with the `inbox_list` MCP tool; there is no tool to mark anything read.

**Housekeeping.** Abandoned files in `tmp/` older than a day are removed at start and every six hours. Events are not expired: each is a few hundred bytes. Archive an old person's folder by hand if it ever matters.

## IPC Channels

All AI channels use the `ai:` prefix. Filesystem uses `fs:`. Settings use `settings:`.

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `ai:thought` | Renderer -> Main | Send a thought (optional filePath for doc chat) |
| `ai:thought-followup` | Renderer -> Main | Follow up in conversation (optional filePath) |
| `ai:abort` | Renderer -> Main | Cancel conversation (optional filePath for doc chat key) |
| `ai:console-run` | Renderer -> Main | Run console prompt |
| `ai:console-followup` | Renderer -> Main | Follow up in console |
| `ai:console-abort` | Renderer -> Main | Cancel console |
| `ai:message` | Main -> Renderer | Stream AI message (thoughts + doc chat) |
| `ai:progress` | Main -> Renderer | Tool progress (thoughts + doc chat) |
| `ai:done` | Main -> Renderer | Turn complete with result |
| `ai:console-message` | Main -> Renderer | Stream AI message (console) |
| `ai:console-done` | Main -> Renderer | Console turn complete |
| `ai:detect-providers` | Renderer -> Main | Check CLI availability |
| `ai:sessions-list` | Renderer -> Main | List past sessions |
| `ai:session-resume` | Renderer -> Main | Resume a session |
| `fs:watchDir` | Renderer -> Main | Start recursive dir watcher |
| `fs:unwatchDir` | Renderer -> Main | Stop recursive dir watcher |
| `fs:dirChanged` | Main -> Renderer | Directory contents changed |

## MCP Integration

FalconPM exposes its features as MCP tools in two ways:

1. **In-process** (Claude only): `src/main/mcp-tools.ts` uses `createSdkMcpServer()` from the Claude Agent SDK to create an in-process MCP server that gets passed directly to `query()`. The server accepts `projectPath`, optional `rootPaths` (for project scanning), and optional `setActiveProject` callback.

2. **HTTP/SSE server**: `src/main/mcp-http.ts` starts an HTTP server on localhost (default port 7877) when the app launches. It uses the standard `@modelcontextprotocol/sdk` SSE transport, so any MCP-compatible app (Claude Desktop, Cursor, Windsurf, Gemini CLI, etc.) can connect via the SSE endpoint. The server dynamically resolves the current active project path, so tool calls always operate on the project selected in FalconPM. Connection configs are available in **Settings > MCP Server**.

## Settings and Autosave

Settings are stored in `<userData>/falcon-pm-settings.json`. API keys are encrypted on disk via Electron's `safeStorage` API (uses macOS Keychain, Windows DPAPI, or libsecret on Linux under the hood).

The SettingsPanel uses immediate autosave: every change to a setting immediately calls `window.appAPI.settings.set()`. For AGENT.md and provider override `.md` files, writes happen on `onBlur` (when the textarea loses focus) since these are larger payloads hitting the filesystem.

A subtle "Auto-saved" indicator flashes in the header to confirm persistence.

## Window Management

- **Main window**: `titleBarStyle: 'hiddenInset'` with native macOS traffic lights. Title bar hidden in fullscreen.
- **Thoughts window**: Frameless, transparent, always-on-top overlay. Created once and shown/hidden via IPC. Activated by the global shortcut Shift+Cmd+Y.

## Testing

Provider integration tests live in `src/test/` and use [Vitest](https://vitest.dev/).

Each test creates a provider instance with real API keys from `.env`, sends a prompt through `startSession()`, and captures every `AIMessage` emitted via the `MessageCallback`.

Run with `npm test` or target a single provider with `npm run test:gemini`, etc.
