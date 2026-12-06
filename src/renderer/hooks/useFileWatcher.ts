import { useEffect, useState } from 'react';
import { useAppStore } from '../store';

export function useFileWatcher() {
  const openFiles = useAppStore((s) => s.openFiles);
  const updateFileContent = useAppStore((s) => s.updateFileContent);
  // The paths currently being watched. A stable Set held in state (not a ref), so effects
  // and their cleanups all see the same object.
  const [watched] = useState(() => new Set<string>());

  useEffect(() => {
    const cleanup = window.appAPI.fs.onFileChanged(
      (filePath: string, content: string) => {
        updateFileContent(filePath, content);
      },
    );
    return cleanup;
  }, [updateFileContent]);

  useEffect(() => {
    const currentPaths = new Set(openFiles.map((f) => f.path));

    for (const p of currentPaths) {
      if (!watched.has(p)) {
        window.appAPI.fs.watch(p);
        watched.add(p);
      }
    }

    for (const p of watched) {
      if (!currentPaths.has(p)) {
        window.appAPI.fs.unwatch(p);
        watched.delete(p);
      }
    }
  }, [openFiles, watched]);

  useEffect(() => {
    return () => {
      for (const p of watched) {
        window.appAPI.fs.unwatch(p);
      }
      watched.clear();
    };
  }, [watched]);
}
