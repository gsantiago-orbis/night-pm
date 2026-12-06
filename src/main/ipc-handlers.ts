import { ipcMain, dialog, shell, BrowserWindow } from 'electron';
import * as fs from 'node:fs';
import * as fsPromises from 'node:fs/promises';
import * as path from 'node:path';
import { BRAND } from '../brand';
import { checkAbsolutePath, checkOpenable } from './open-path';
import { duplicateFile } from './duplicate';

const watchers = new Map<string, fs.FSWatcher>();
const dirWatchers = new Map<string, fs.FSWatcher>();
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

function notifyAllWindows(channel: string, ...args: unknown[]) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, ...args);
    }
  }
}

export function registerIpcHandlers() {
  // Reveal a file in the OS file manager (Finder / Explorer). Absolute paths only.
  ipcMain.handle('shell:showItemInFolder', (_event, filePath: unknown) => {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return false;
    shell.showItemInFolder(filePath);
    return true;
  });

  // Open a file or folder with the operating system's default program.
  ipcMain.handle('shell:openPath', async (_event, filePath: unknown): Promise<{ ok: boolean; error?: string }> => {
    const check = checkOpenable(filePath);
    if (!check.ok) return check;
    const target = filePath as string;
    try {
      await fsPromises.stat(target);
    } catch {
      return { ok: false, error: 'The file no longer exists.' };
    }
    const failure = await shell.openPath(target); // '' on success, else an error message
    return failure ? { ok: false, error: failure } : { ok: true };
  });

  // Move to the Trash / Recycle Bin, so a deletion from the tree can be undone in the file manager.
  ipcMain.handle('shell:trashItem', async (_event, filePath: unknown): Promise<{ ok: boolean; error?: string }> => {
    const check = checkAbsolutePath(filePath);
    if (!check.ok) return check;
    try {
      await shell.trashItem(filePath as string);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not move the item to the Trash.' };
    }
  });

  ipcMain.handle('fs:watch', (_event, filePath: string) => {
    if (watchers.has(filePath)) return;
    try {
      const watcher = fs.watch(filePath, () => {
        if (debounceTimers.has(filePath)) {
          clearTimeout(debounceTimers.get(filePath)!);
        }
        debounceTimers.set(
          filePath,
          setTimeout(async () => {
            debounceTimers.delete(filePath);
            try {
              const content = await fsPromises.readFile(filePath, 'utf-8');
              notifyAllWindows('fs:fileChanged', filePath, content);
            } catch {
              // file may have been deleted
            }
          }, 300),
        );
      });
      watchers.set(filePath, watcher);
    } catch {
      // file doesn't exist yet, that's ok
    }
  });

  ipcMain.handle('fs:unwatch', (_event, filePath: string) => {
    const watcher = watchers.get(filePath);
    if (watcher) {
      watcher.close();
      watchers.delete(filePath);
    }
    const timer = debounceTimers.get(filePath);
    if (timer) {
      clearTimeout(timer);
      debounceTimers.delete(filePath);
    }
  });

  ipcMain.handle('fs:readDir', async (_event, dirPath: string) => {
    const entries = await fsPromises.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((e) => !e.name.startsWith('.'))
      .map((entry) => ({
        name: entry.name,
        path: path.join(dirPath, entry.name),
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile(),
      }))
      .sort((a, b) => {
        if (a.isDirectory && !b.isDirectory) return -1;
        if (!a.isDirectory && b.isDirectory) return 1;
        return a.name.localeCompare(b.name);
      });
  });

  ipcMain.handle('fs:readFile', async (_event, filePath: string) => {
    try {
      return await fsPromises.readFile(filePath, 'utf-8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw err;
    }
  });

  ipcMain.handle(
    'fs:writeFile',
    async (_event, filePath: string, content: string) => {
      await fsPromises.writeFile(filePath, content, 'utf-8');
    },
  );

  ipcMain.handle(
    'fs:createFile',
    async (_event, filePath: string, content: string) => {
      await fsPromises.writeFile(filePath, content, 'utf-8');
    },
  );

  // Copy a file next to itself ("a copy.md"); resolves with the new path, or ok:false with a message.
  ipcMain.handle('fs:duplicate', async (_event, filePath: unknown): Promise<{ ok: boolean; path?: string; error?: string }> => {
    const check = checkAbsolutePath(filePath);
    if (!check.ok) return check;
    try {
      const stat = await fsPromises.stat(filePath as string);
      if (!stat.isFile()) return { ok: false, error: 'Only files can be duplicated.' };
      return { ok: true, path: await duplicateFile(filePath as string) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not duplicate the file.' };
    }
  });

  ipcMain.handle('fs:createDir', async (_event, dirPath: string) => {
    await fsPromises.mkdir(dirPath, { recursive: true });
  });

  ipcMain.handle('fs:deleteFile', async (_event, filePath: string) => {
    await fsPromises.unlink(filePath);
  });

  ipcMain.handle('fs:deleteDir', async (_event, dirPath: string) => {
    await fsPromises.rm(dirPath, { recursive: true, force: true });
  });

  ipcMain.handle(
    'fs:rename',
    async (_event, oldPath: string, newPath: string) => {
      await fsPromises.rename(oldPath, newPath);
    },
  );

  ipcMain.handle('fs:stat', async (_event, filePath: string) => {
    const stat = await fsPromises.stat(filePath);
    return {
      size: stat.size,
      isDirectory: stat.isDirectory(),
      isFile: stat.isFile(),
      mtime: stat.mtimeMs,
      ctime: stat.ctimeMs,
    };
  });

  ipcMain.handle('fs:exists', async (_event, filePath: string) => {
    return fs.existsSync(filePath);
  });

  ipcMain.handle('fs:watchDir', (_event, dirPath: string) => {
    if (dirWatchers.has(dirPath)) return;
    try {
      const watcher = fs.watch(dirPath, { recursive: true }, () => {
        const key = `dir:${dirPath}`;
        if (debounceTimers.has(key)) clearTimeout(debounceTimers.get(key)!);
        debounceTimers.set(key, setTimeout(() => {
          debounceTimers.delete(key);
          notifyAllWindows('fs:dirChanged', dirPath);
        }, 500));
      });
      dirWatchers.set(dirPath, watcher);
    } catch { /* directory may not exist */ }
  });

  ipcMain.handle('fs:unwatchDir', (_event, dirPath: string) => {
    const watcher = dirWatchers.get(dirPath);
    if (watcher) { watcher.close(); dirWatchers.delete(dirPath); }
    const key = `dir:${dirPath}`;
    const timer = debounceTimers.get(key);
    if (timer) { clearTimeout(timer); debounceTimers.delete(key); }
  });

  ipcMain.handle('dialog:openDirectory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:saveFile', async (_event, defaultName: string, filters?: { name: string; extensions: string[] }[]) => {
    const result = await dialog.showSaveDialog({
      defaultPath: defaultName,
      filters: filters ?? [{ name: 'All Files', extensions: ['*'] }],
    });
    if (result.canceled || !result.filePath) return null;
    return result.filePath;
  });

  ipcMain.handle('export:html', async (_event, filePath: string, html: string) => {
    await fsPromises.writeFile(filePath, html, 'utf-8');
  });

  ipcMain.handle('export:captureUrl', async (_event, url: string, width: number, height: number) => {
    const win = new BrowserWindow({
      show: false,
      width: Math.max(width, 800),
      height: Math.max(height, 600),
      webPreferences: { offscreen: true },
    });
    try {
      await win.loadURL(url);
      await new Promise((r) => setTimeout(r, 3000));
      const image = await win.webContents.capturePage();
      return `data:image/png;base64,${image.toPNG().toString('base64')}`;
    } catch {
      return null;
    } finally {
      win.destroy();
    }
  });

  ipcMain.handle('export:pdf', async (_event, filePath: string, html: string) => {
    const win = new BrowserWindow({ show: false, width: 800, height: 600 });
    try {
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      const pdfBuffer = await win.webContents.printToPDF({
        printBackground: true,
      });
      await fsPromises.writeFile(filePath, pdfBuffer);
    } finally {
      win.destroy();
    }
  });

  ipcMain.handle('dialog:openFile', async (_event, filters?: { name: string; extensions: string[] }[]) => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: filters ?? [{ name: 'All Files', extensions: ['*'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle(
    'project:scaffold',
    async (_event, parentPath: string, name: string) => {
      const projectPath = path.join(parentPath, name);
      await fsPromises.mkdir(projectPath, { recursive: true });
      await fsPromises.mkdir(path.join(projectPath, 'docs'), {
        recursive: true,
      });

      const projectMeta = {
        name,
        description: 'Project description goes here.',
        whoAmI: '',
        created: new Date().toISOString(),
        tags: [],
      };
      await fsPromises.writeFile(
        path.join(projectPath, BRAND.projectFile),
        JSON.stringify(projectMeta, null, 2),
        'utf-8',
      );
      await fsPromises.writeFile(
        path.join(projectPath, 'info.md'),
        `# ${name}\n\nProject description goes here.\n`,
        'utf-8',
      );
      await fsPromises.writeFile(
        path.join(projectPath, 'calendar.json'),
        '[]',
        'utf-8',
      );
      await fsPromises.writeFile(
        path.join(projectPath, 'todos.json'),
        '[]',
        'utf-8',
      );
      await fsPromises.writeFile(
        path.join(projectPath, 'contacts.json'),
        '[]',
        'utf-8',
      );
      await fsPromises.writeFile(
        path.join(projectPath, 'thoughts.json'),
        '[]',
        'utf-8',
      );
      await fsPromises.writeFile(
        path.join(projectPath, 'ideas.json'),
        '[]',
        'utf-8',
      );
      await fsPromises.writeFile(
        path.join(projectPath, 'secrets.json'),
        '[]',
        'utf-8',
      );
      await fsPromises.writeFile(
        path.join(projectPath, 'standup.json'),
        '[]',
        'utf-8',
      );

      return projectPath;
    },
  );
}
