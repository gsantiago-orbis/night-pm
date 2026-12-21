import { contextBridge, ipcRenderer } from "electron";

function onIpc(channel: string, callback: (...args: unknown[]) => void) {
  const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]) =>
    callback(...args);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

contextBridge.exposeInMainWorld("appAPI", {
  app: {
    setActiveProject: (p: string) =>
      ipcRenderer.invoke("app:setActiveProject", p),
    onActiveProjectChanged: (cb: (projectPath: string) => void) =>
      onIpc("app:activeProjectChanged", cb as (...a: unknown[]) => void),
  },
  window: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    maximize: () => ipcRenderer.invoke("window:maximize"),
    close: () => ipcRenderer.invoke("window:close"),
    onFullscreenChanged: (cb: (v: boolean) => void) =>
      onIpc("window:fullscreen-changed", cb as (...a: unknown[]) => void),
  },
  settings: {
    get: () => ipcRenderer.invoke("settings:get"),
    set: (s: Record<string, unknown>) => ipcRenderer.invoke("settings:set", s),
  },
  ai: {
    thought: (text: string, filePath?: string, projectPath?: string) =>
      ipcRenderer.invoke("ai:thought", text, filePath, projectPath),
    thoughtFollowup: (text: string, filePath?: string) =>
      ipcRenderer.invoke("ai:thought-followup", text, filePath),
    abort: (filePath?: string) => ipcRenderer.invoke("ai:abort", filePath),
    consoleRun: (cmd: string) => ipcRenderer.invoke("ai:console-run", cmd),
    consoleFollowup: (text: string) =>
      ipcRenderer.invoke("ai:console-followup", text),
    consoleAbort: () => ipcRenderer.invoke("ai:console-abort"),
    listSessions: () => ipcRenderer.invoke("ai:sessions-list"),
    resumeSession: (id: string) => ipcRenderer.invoke("ai:session-resume", id),
    hide: () => ipcRenderer.invoke("thoughts:hide"),
    detectProviders: () => ipcRenderer.invoke("ai:detect-providers"),
    getActiveProvider: () => ipcRenderer.invoke("ai:get-active-provider"),
    onMessage: (cb: (msg: unknown) => void) => onIpc("ai:message", cb),
    onProgress: (cb: (msg: unknown) => void) => onIpc("ai:progress", cb),
    onDone: (cb: (result: unknown) => void) => onIpc("ai:done", cb),
    onConsoleMessage: (cb: (msg: unknown) => void) =>
      onIpc("ai:console-message", cb),
    onConsoleProgress: (cb: (msg: unknown) => void) =>
      onIpc("ai:console-progress", cb),
    onConsoleDone: (cb: (result: unknown) => void) =>
      onIpc("ai:console-done", cb),
  },
  fs: {
    readDir: (p: string) => ipcRenderer.invoke("fs:readDir", p),
    readFile: (p: string) => ipcRenderer.invoke("fs:readFile", p),
    writeFile: (p: string, c: string) =>
      ipcRenderer.invoke("fs:writeFile", p, c),
    createFile: (p: string, c: string) =>
      ipcRenderer.invoke("fs:createFile", p, c),
    createDir: (p: string) => ipcRenderer.invoke("fs:createDir", p),
    duplicate: (p: string) => ipcRenderer.invoke("fs:duplicate", p),
    deleteFile: (p: string) => ipcRenderer.invoke("fs:deleteFile", p),
    deleteDir: (p: string) => ipcRenderer.invoke("fs:deleteDir", p),
    rename: (o: string, n: string) => ipcRenderer.invoke("fs:rename", o, n),
    stat: (p: string) => ipcRenderer.invoke("fs:stat", p),
    exists: (p: string) => ipcRenderer.invoke("fs:exists", p),
    watch: (p: string) => ipcRenderer.invoke("fs:watch", p),
    unwatch: (p: string) => ipcRenderer.invoke("fs:unwatch", p),
    onFileChanged: (cb: (path: string, content: string) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, p: string, c: string) =>
        cb(p, c);
      ipcRenderer.on("fs:fileChanged", handler);
      return () => {
        ipcRenderer.removeListener("fs:fileChanged", handler);
      };
    },
    watchDir: (p: string) => ipcRenderer.invoke("fs:watchDir", p),
    unwatchDir: (p: string) => ipcRenderer.invoke("fs:unwatchDir", p),
    onDirChanged: (cb: (dirPath: string) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, p: string) => cb(p);
      ipcRenderer.on("fs:dirChanged", handler);
      return () => {
        ipcRenderer.removeListener("fs:dirChanged", handler);
      };
    },
  },
  tasks: {
    list: () => ipcRenderer.invoke("tasks:list"),
    proposals: () => ipcRenderer.invoke("tasks:proposals"),
    apply: (id: string, opts?: { confirmDelete?: boolean }) => ipcRenderer.invoke("tasks:apply", id, opts),
    reject: (id: string) => ipcRenderer.invoke("tasks:reject", id),
    save: (req: unknown) => ipcRenderer.invoke("tasks:save", req),
    delete: (req: unknown, confirmDelete: boolean) => ipcRenderer.invoke("tasks:delete", req, confirmDelete),
    resolveConflict: (req: unknown) => ipcRenderer.invoke("tasks:resolveConflict", req),
    listArchived: () => ipcRenderer.invoke("tasks:listArchived"),
    restore: (req: unknown) => ipcRenderer.invoke("tasks:restore", req),
    importTodos: () => ipcRenderer.invoke("tasks:importTodos"),
    saveConfig: (config: unknown) => ipcRenderer.invoke("tasks:saveConfig", config),
    saveReport: (content: string, date: string) => ipcRenderer.invoke("tasks:saveReport", content, date),
    onChanged: (callback: () => void) => {
      const handler = () => callback();
      ipcRenderer.on("tasks:changed", handler);
      return () => { ipcRenderer.removeListener("tasks:changed", handler); };
    },
    /** Fires when the user clicks a notification; `proposals` means the proposals list was wanted. */
    onOpen: (callback: (target?: string) => void) => {
      const handler = (_event: unknown, target?: string) => callback(typeof target === 'string' ? target : undefined);
      ipcRenderer.on("tasks:open", handler);
      return () => { ipcRenderer.removeListener("tasks:open", handler); };
    },
  },
  inbox: {
    list: () => ipcRenderer.invoke("inbox:list"),
    markRead: (refs: unknown) => ipcRenderer.invoke("inbox:markRead", refs),
    markUnread: (refs: unknown) => ipcRenderer.invoke("inbox:markUnread", refs),
    archive: (refs: unknown) => ipcRenderer.invoke("inbox:archive", refs),
    unarchive: (refs: unknown) => ipcRenderer.invoke("inbox:unarchive", refs),
    onChanged: (callback: () => void) => {
      const handler = () => callback();
      ipcRenderer.on("inbox:changed", handler);
      return () => { ipcRenderer.removeListener("inbox:changed", handler); };
    },
  },
  shell: {
    showItemInFolder: (filePath: string) => ipcRenderer.invoke("shell:showItemInFolder", filePath),
    openPath: (filePath: string) => ipcRenderer.invoke("shell:openPath", filePath),
    trashItem: (filePath: string) => ipcRenderer.invoke("shell:trashItem", filePath),
  },
  dialog: {
    openDirectory: () => ipcRenderer.invoke("dialog:openDirectory"),
    openFile: (filters?: { name: string; extensions: string[] }[]) =>
      ipcRenderer.invoke("dialog:openFile", filters),
    saveFile: (defaultName: string, filters?: { name: string; extensions: string[] }[]) =>
      ipcRenderer.invoke("dialog:saveFile", defaultName, filters),
  },
  export: {
    html: (filePath: string, html: string) =>
      ipcRenderer.invoke("export:html", filePath, html),
    pdf: (filePath: string, html: string) =>
      ipcRenderer.invoke("export:pdf", filePath, html),
    captureUrl: (url: string, width: number, height: number) =>
      ipcRenderer.invoke("export:captureUrl", url, width, height) as Promise<string | null>,
  },
  project: {
    scaffold: (p: string, n: string) =>
      ipcRenderer.invoke("project:scaffold", p, n),
    list: () => ipcRenderer.invoke("project:list"),
    isProject: (p: string) => ipcRenderer.invoke("project:isProject", p),
  },
  mcp: {
    status: () => ipcRenderer.invoke("mcp:status"),
    restart: () => ipcRenderer.invoke("mcp:restart"),
  },
});
