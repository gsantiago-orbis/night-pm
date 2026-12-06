// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FileTree } from '../renderer/components/Sidebar/FileTree';
import { useAppStore } from '../renderer/store';

const setActiveProject = vi.fn();
const readDir = vi.fn();

const dir = (name: string) => ({ name, path: `/root/${name}`, isDirectory: true, isFile: false });

beforeEach(() => {
  setActiveProject.mockReset();
  readDir.mockReset().mockResolvedValue([]);
  useAppStore.setState({ selectedProjectPath: null });
  (globalThis as unknown as { window: { appAPI: unknown } }).window.appAPI = {
    app: { setActiveProject },
    fs: { readDir },
    project: { isProject: vi.fn().mockResolvedValue(false) },
  };
});

describe('FileTree double-click', () => {
  it('does not change the active project when the main process rejects a non-project folder', async () => {
    setActiveProject.mockResolvedValue(false);
    render(<FileTree entries={[dir('docs')]} depth={0} basePath="/root" onRefresh={() => {}} />);
    fireEvent.doubleClick(screen.getByText('docs'));
    await waitFor(() => expect(setActiveProject).toHaveBeenCalledWith('/root/docs'));
    expect(useAppStore.getState().selectedProjectPath).toBeNull();
  });

  it('selects the folder once the main process accepts it as a project', async () => {
    setActiveProject.mockResolvedValue(true);
    render(<FileTree entries={[dir('MyProject')]} depth={0} basePath="/root" onRefresh={() => {}} />);
    fireEvent.doubleClick(screen.getByText('MyProject'));
    await waitFor(() => expect(useAppStore.getState().selectedProjectPath).toBe('/root/MyProject'));
  });
});
