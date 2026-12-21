import { app, BrowserWindow, ipcMain, Menu, Notification, shell, Tray } from 'electron';
import { describeNewProposals } from './shared/proposal-digest';
import type { Proposal } from './shared/tasks';
import { normalizeRoots, scanRootsMerged } from './shared/roots';
import { loginItemOptions, quitWhenWindowsClosed, startedHidden } from './main/background';
import started from 'electron-squirrel-startup';
import { registerIpcHandlers } from './main/ipc-handlers';
import { createMainWindow, getAppIcon, getMainWindow, getThoughtsWindow, registerWindowIpc } from './main/windows';
import { registerShortcuts, unregisterShortcuts } from './main/shortcuts';
import { startConversation, sendFollowup, stopConversation, listSessions, getActiveProviderId } from './main/engine';
import { getSetting, loadSettings, saveSettings } from './main/settings';
import { configureTaskService, resolveTaskDirs, taskService } from './main/tasks';
import { registerTaskIpc } from './main/tasks/ipc';
import { broadcastInbox, listMyInboxByRoot, loadDeviceId, onInboxChanged, registerInboxIpc } from './main/inbox/ipc';
import { createInboxNotifier, type SeenState } from './main/inbox/notifier';
import { createReminderChecker } from './main/tasks/reminders';
import * as nodePath from 'node:path';
import { detectProviders } from './main/detect-providers';
import { applyLoginPath } from './main/shell-path';
import { trackThought, withActionRecording } from './main/thought-actions';
import { isProjectDirectory, scanProjectTree } from './main/utils';
import { restoreActiveProject } from './main/startup-project';
import { startMcpHttpServer, stopMcpHttpServer, getStatus as getMcpStatus } from './main/mcp-http';
import * as fsPromises from 'node:fs/promises';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BRAND } from './brand';

if (started) {
  app.quit();
}

app.setName(BRAND.displayName);

let activeProjectPath: string | null = null;
/** Every folder scanned for projects, in sidebar order. */
let rootDirPaths: string[] = [];

/**
 * Set the active project and save the settings.
 * Send a message to the main window to notify the renderer that the active project has changed.
 * @param projectPath
 */
function setActiveProject(projectPath: string) {
  activeProjectPath = projectPath;
  void saveSettings({ selectedProjectPath: projectPath });
  sendToWindow(getMainWindow(), 'app:activeProjectChanged', projectPath);
}

function sendToWindow(win: BrowserWindow | null, channel: string, ...args: unknown[]) {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, ...args);
  }
}

// Keep a reference so the menu model isn't GC'd; avoids macOS "representedObject is not a WeakPtrToElectronMenuModelAsNSObject" warning.
let applicationMenu: Electron.Menu | null = null;

app.on('ready', () => {
  void (async () => {
  // Finder-launched apps lack the login-shell PATH; resolve it before any provider runs.
  await applyLoginPath();
  const template: Electron.MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  applicationMenu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(applicationMenu);

  registerIpcHandlers();
  const proposalsFile = nodePath.join(app.getPath('userData'), 'task-proposals.json');
  const inboxDevice = loadDeviceId(app.getPath('userData'));
  configureTaskService({
    trash: (filePath) => shell.trashItem(filePath),
    me: () => getSetting('myName') ?? '',
    inbox: {
      device: () => inboxDevice,
      me: () => getSetting('myName') ?? '',
      delivered: broadcastInbox,
      failed: (message) => console.error('[inbox]', message),
    },
    store: {
      load: () => {
        try {
          return JSON.parse(fs.readFileSync(proposalsFile, 'utf-8'));
        } catch {
          return null;
        }
      },
      save: (data) => fs.writeFileSync(proposalsFile, JSON.stringify(data), 'utf-8'),
    },
  });
  registerTaskIpc(() => resolveTaskDirs(activeProjectPath, getSetting('teamTasksFolder')));
  registerInboxIpc(() => resolveTaskDirs(activeProjectPath, getSetting('teamTasksFolder')), () => getSetting('myName') ?? '', () => inboxDevice);
  registerWindowIpc();
  registerShortcuts();
  const hidden = startedHidden(process.argv, app.getLoginItemSettings().wasOpenedAtLogin && getSetting('runInBackground'));
  createMainWindow({ hidden });
  applyBackgroundSetting();
  startReminders();
  startProposalNotifications();
  startInboxNotifications();

  const settings = await loadSettings();
  // A saved selection that is no longer a project is forgotten, and cleared from the settings.
  activeProjectPath = await restoreActiveProject(settings.selectedProjectPath, isProjectDirectory, () => void saveSettings({ selectedProjectPath: '' }));
  rootDirPaths = settings.rootPaths;

  ipcMain.handle('settings:get', () => loadSettings());
  ipcMain.handle('settings:set', async (_event, newSettings: Record<string, unknown>) => {
    // The roots are cleaned once here, so what is kept in memory is what gets saved.
    if (Array.isArray(newSettings.rootPaths)) newSettings = { ...newSettings, rootPaths: normalizeRoots(newSettings.rootPaths) };
    const saved = await saveSettings(newSettings as Parameters<typeof saveSettings>[0]);
    rootDirPaths = saved.rootPaths;
    if ('runInBackground' in newSettings) applyBackgroundSetting();
    return saved;
  });

  // Only project folders (containing BRAND.projectFile) may become active. Returns whether it was accepted.
  ipcMain.handle('app:setActiveProject', async (_event, projectPath: string): Promise<boolean> => {
    if (typeof projectPath !== 'string' || !(await isProjectDirectory(projectPath))) return false;
    setActiveProject(projectPath);
    return true;
  });
  ipcMain.handle('project:isProject', async (_event, dirPath: string): Promise<boolean> =>
    typeof dirPath === 'string' && (await isProjectDirectory(dirPath)),
  );

  // ── Provider detection ──
  ipcMain.handle('ai:detect-providers', () => detectProviders());
  ipcMain.handle('ai:get-active-provider', () => getActiveProviderId());

  // ── MCP HTTP Server ──
  startMcpHttpServer(
    () => activeProjectPath,
    () => rootDirPaths,
    setActiveProject,
    () => resolveTaskDirs(null, getSetting('teamTasksFolder')).team,
  ).catch((e) => console.error('[MCP HTTP] Failed to start:', e));

  ipcMain.handle('mcp:status', () => getMcpStatus());
  ipcMain.handle('mcp:restart', async () => {
    await stopMcpHttpServer();
    return startMcpHttpServer(
      () => activeProjectPath,
      () => rootDirPaths,
      setActiveProject,
      () => resolveTaskDirs(null, getSetting('teamTasksFolder')).team,
    );
  });

  // ── Project listing ──
  ipcMain.handle('project:list', async () => {
    return scanRootsMerged(rootDirPaths, scanProjectTree);
  });

  // ── AI: Thoughts (also handles doc chat via optional filePath) ──
  ipcMain.handle('ai:thought', async (event, text: string, filePath?: string, projectPath?: string) => {
    const win = BrowserWindow.fromWebContents(event.sender) || getThoughtsWindow();

    if (projectPath && (await isProjectDirectory(projectPath))) {
      setActiveProject(projectPath);
    }

    const targetProject = activeProjectPath;
    if (!targetProject) {
      sendToWindow(win, 'ai:message', { type: 'error', message: 'No project selected. Open a directory in the sidebar, then double-click a project folder or right-click it and choose "Set as Active Project".' });
      return;
    }

    const thoughtsPath = path.join(targetProject, 'thoughts.json');
    let thoughts: unknown[] = [];
    try {
      const raw = await fsPromises.readFile(thoughtsPath, 'utf-8');
      thoughts = JSON.parse(raw);
    } catch { /* empty */ }
    const logText = filePath ? `Re ${path.basename(filePath)}: ${text}` : text;
    // actionsTriggered starts empty; the engine records the tools that actually run (see thought-actions.ts).
    const entry = { thought: logText, actionsTriggered: [] as string[], createdOn: new Date().toISOString() };
    thoughts.push(entry);
    await fsPromises.mkdir(path.dirname(thoughtsPath), { recursive: true });
    await fsPromises.writeFile(thoughtsPath, JSON.stringify(thoughts, null, 2), 'utf-8');

    const key = filePath ? `doc:${filePath}` : 'thought';
    trackThought(key, thoughtsPath, entry);
    const send = withActionRecording(key, (ch, ...args) => sendToWindow(win, ch, ...args), 'ai:message', 'ai:done');
    const prompt = filePath
      ? `The user is editing the document at: ${filePath}\n\n${text}`
      : text;

    await startConversation(
      key, targetProject, prompt, send,
      'ai:message', 'ai:progress', 'ai:done',
      { isThought: true, rootPaths: rootDirPaths, setActiveProject },
    );
  });

  ipcMain.handle('ai:thought-followup', async (event, text: string, filePath?: string) => {
    const win = BrowserWindow.fromWebContents(event.sender) || getThoughtsWindow();
    const key = filePath ? `doc:${filePath}` : 'thought';
    const send = withActionRecording(key, (ch, ...args) => sendToWindow(win, ch, ...args), 'ai:message', 'ai:done');
    await sendFollowup(key, text, send, 'ai:message', 'ai:progress', 'ai:done');
  });

  ipcMain.handle('ai:abort', (_event, filePath?: string) => {
    const key = filePath ? `doc:${filePath}` : 'thought';
    stopConversation(key);
  });

  // ── AI: Console ──
  ipcMain.handle('ai:console-run', async (event, command: string) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!activeProjectPath) {
      if (win) sendToWindow(win, 'ai:console-message', { type: 'error', message: 'No project selected. Open a directory in the sidebar, then double-click a project folder or right-click it and choose "Set as Active Project".' });
      return;
    }
    if (!win) return;
    const send = (ch: string, ...args: unknown[]) => sendToWindow(win, ch, ...args);

    await startConversation(
      'console', activeProjectPath, command, send,
      'ai:console-message', 'ai:console-progress', 'ai:console-done',
      { rootPaths: rootDirPaths, setActiveProject },
    );
  });

  ipcMain.handle('ai:console-followup', async (event, text: string) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    const send = (ch: string, ...args: unknown[]) => sendToWindow(win, ch, ...args);
    await sendFollowup('console', text, send, 'ai:console-message', 'ai:console-progress', 'ai:console-done');
  });

  ipcMain.handle('ai:console-abort', () => {
    stopConversation('console');
  });

  // ── Sessions ──
  ipcMain.handle('ai:sessions-list', async () => {
    if (!activeProjectPath) return [];
    return listSessions(activeProjectPath);
  });

  ipcMain.handle('ai:session-resume', async (_event, sessionId: string) => {
    if (!activeProjectPath) return;
    const win = getThoughtsWindow();
    const send = (ch: string, ...args: unknown[]) => sendToWindow(win, ch, ...args);
    await startConversation(
      'thought', activeProjectPath, '', send,
      'ai:message', 'ai:progress', 'ai:done',
      { isThought: true, resumeSessionId: sessionId, rootPaths: rootDirPaths, setActiveProject },
    );
  });

  })();
});

app.on('window-all-closed', () => {
  if (quitWhenWindowsClosed(process.platform, getSetting('runInBackground'))) app.quit();
});

let tray: Tray | null = null;

/** Start-at-login and the tray icon follow the "Keep running in the background" setting. */
function applyBackgroundSetting() {
  const on = getSetting('runInBackground');
  // Only touch the login item when there is something to change: asking to switch off an item that was never
  // registered fails on builds that are not code-signed, and logs an error at every start.
  if (app.isPackaged && (on || app.getLoginItemSettings().openAtLogin)) {
    try {
      app.setLoginItemSettings(loginItemOptions(on));
    } catch (err) {
      console.error('[background] Could not change the login item:', err);
    }
  }
  if (on && process.platform !== 'darwin' && !tray) {
    const icon = getAppIcon();
    if (!icon) return;
    tray = new Tray(icon.resize({ width: 16, height: 16 }));
    tray.setToolTip(BRAND.displayName);
    const show = () => {
      const win = getMainWindow() ?? createMainWindow();
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    };
    tray.setContextMenu(Menu.buildFromTemplate([{ label: `Open ${BRAND.displayName}`, click: show }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }]));
    tray.on('click', show);
  } else if (!on && tray) {
    tray.destroy();
    tray = null;
  }
}

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
});

app.on('will-quit', () => {
  unregisterShortcuts();
  stopConversation('thought');
  stopConversation('console');
  stopMcpHttpServer().catch((e) => console.error('[MCP HTTP] Error stopping:', e));
});

/**
 * A desktop notification when an agent proposes changes, so a proposal is not only a badge nobody sees
 * (they expire after 24 hours). Proposals that arrive within a few seconds share one notification, and
 * nothing is shown while the window is already in front of the user.
 */
function startProposalNotifications() {
  let batch: Proposal[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  taskService.onProposed((proposal) => {
    batch.push(proposal);
    if (timer) return;
    timer = setTimeout(() => {
      const arrived = batch;
      batch = [];
      timer = null;
      const win = getMainWindow();
      if (win?.isFocused() || !Notification.isSupported()) return;
      const { title, body } = describeNewProposals(arrived);
      const n = new Notification({ title, body });
      n.on('click', () => {
        const target = getMainWindow() ?? createMainWindow();
        if (target.isMinimized()) target.restore();
        target.show();
        target.focus();
        target.webContents.send('tasks:open', 'proposals');
      });
      n.show();
    }, 4_000);
  });
}

/**
 * A desktop notification when something new lands in the user's inbox: a mention, an assignment, a comment on
 * their task or a link, including ones that arrive through the synced folder while the app is in the background.
 * Checked whenever an inbox folder changes and once a minute; clicking opens the inbox.
 */
function startInboxNotifications() {
  const file = nodePath.join(app.getPath('userData'), 'inbox-seen.json');
  const notifier = createInboxNotifier({
    list: () => listMyInboxByRoot(resolveTaskDirs(activeProjectPath, getSetting('teamTasksFolder')), getSetting('myName') ?? ''),
    load: () => {
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<SeenState>;
        return { roots: Array.isArray(data.roots) ? data.roots.filter((r) => typeof r === 'string') : [], ids: Array.isArray(data.ids) ? data.ids.filter((i) => typeof i === 'string') : [] };
      } catch {
        return null;
      }
    },
    save: (state) => {
      try {
        fs.writeFileSync(file, JSON.stringify(state), 'utf-8');
      } catch {
        // Not remembering only means an item may be announced again.
      }
    },
    focused: () => getMainWindow()?.isFocused() ?? false,
    notify: (title, body) => {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title, body });
      n.on('click', () => {
        const target = getMainWindow() ?? createMainWindow();
        if (target.isMinimized()) target.restore();
        target.show();
        target.focus();
        target.webContents.send('tasks:open', 'inbox');
      });
      n.show();
    },
  });
  // Items that arrive together share one notification.
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; void notifier.check(); }, 2_000);
  };
  onInboxChanged(soon);
  taskService.onProposalsChanged(soon);
  setTimeout(soon, 5_000);
  setInterval(soon, 60_000);
}

/** Desktop reminders for the user's own tasks: checked every minute and again whenever the board changes. */
function startReminders() {
  const stateFile = nodePath.join(app.getPath('userData'), 'reminder-state.json');
  const checker = createReminderChecker({
    listTasks: async () => (await taskService.list(resolveTaskDirs(activeProjectPath, getSetting('teamTasksFolder')))).tasks,
    settings: () => ({ myName: getSetting('myName'), enabled: getSetting('remindersEnabled'), hour: getSetting('reminderHour') }),
    notify: (title, body) => {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title, body, silent: false });
      n.on('click', () => {
        const win = getMainWindow();
        if (!win) return;
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        win.webContents.send('tasks:open');
      });
      n.show();
    },
    loadSeen: () => {
      try {
        const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf-8')) as { seen?: unknown };
        return Array.isArray(parsed.seen) ? parsed.seen.filter((t): t is string => typeof t === 'string') : [];
      } catch {
        return [];
      }
    },
    saveSeen: (seen) => {
      try {
        fs.writeFileSync(stateFile, JSON.stringify({ seen }), 'utf-8');
      } catch {
        // Losing the state only means a reminder may show twice.
      }
    },
    now: () => new Date(),
  });
  const run = () => void checker.check().catch(() => undefined);
  setTimeout(run, 5_000);
  setInterval(run, 60_000);
}
