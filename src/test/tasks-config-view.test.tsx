// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TasksConfigView, withStatuses } from '../renderer/components/Tasks/TasksConfigView';
import { ContentArea } from '../renderer/components/ContentArea/ContentArea';
import { fileLook } from '../renderer/components/ui/FileIcon';
import { useAppStore } from '../renderer/store';

const writeFile = vi.fn();
beforeEach(() => {
  writeFile.mockReset().mockResolvedValue(undefined);
  (window as unknown as { appAPI: unknown }).appAPI = { fs: { writeFile } };
});
afterEach(cleanup);

const file = (content: string) => ({ path: '/p/tasksConfig.json', name: 'tasksConfig.json', content });
const btn = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('TasksConfigView', () => {
  it('shows the statuses from the file, with defaults when it is empty of them', () => {
    render(<TasksConfigView file={file('{"statuses":[{"id":"review","label":"In review","color":"purple"}]}')} />);
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('code')?.textContent)).toEqual(['todo', 'review', 'done']);
    expect(btn('Save').disabled).toBe(true);
  });

  it('edits and writes the file, keeping other keys', async () => {
    render(<TasksConfigView file={file('{"future":{"a":1},"statuses":[{"id":"todo","label":"To do"},{"id":"done","label":"Done"}]}')} />);
    fireEvent.change(screen.getByLabelText('Name of todo'), { target: { value: 'Backlog' } });
    fireEvent.change(screen.getByLabelText('Colour of Backlog'), { target: { value: '#ff0000' } });
    expect(btn('Save').disabled).toBe(false);
    fireEvent.click(btn('Save'));
    await waitFor(() => expect(writeFile).toHaveBeenCalled());
    const [path, text] = writeFile.mock.calls[0];
    expect(path).toBe('/p/tasksConfig.json');
    const written = JSON.parse(text);
    expect(written.future).toEqual({ a: 1 });
    expect(written.statuses).toEqual([{ id: 'todo', label: 'Backlog', color: '#ff0000' }, { id: 'done', label: 'Done' }]);
  });

  it('reverts edits and reports a broken file', () => {
    render(<TasksConfigView file={file('{oops')} />);
    expect(screen.getByRole('status').textContent).toContain('not valid JSON');
    fireEvent.change(screen.getByLabelText('Name of doing'), { target: { value: 'X' } });
    fireEvent.click(btn('Revert'));
    expect((screen.getByLabelText('Name of doing') as HTMLInputElement).value).toBe('In progress');
  });

  it('shows a write error', async () => {
    writeFile.mockRejectedValue(new Error('read-only'));
    render(<TasksConfigView file={file('{}')} />);
    fireEvent.change(screen.getByLabelText('Name of doing'), { target: { value: 'X' } });
    fireEvent.click(btn('Save'));
    expect((await screen.findByRole('alert')).textContent).toContain('read-only');
  });
});

describe('recognition', () => {
  it('withStatuses replaces a broken file with a valid one', () => {
    expect(JSON.parse(withStatuses('{oops', [{ id: 'todo', label: 'a' }]))).toEqual({ statuses: [{ id: 'todo', label: 'a' }] });
  });

  it('opens tasksConfig.json in the settings view, not as plain text', () => {
    useAppStore.setState({ openFiles: [file('{}')], activeFilePath: '/p/tasksConfig.json' });
    render(<ContentArea />);
    expect(screen.getByText('Task board settings')).toBeTruthy();
  });

  it('has its own icon', () => {
    expect(fileLook('tasksConfig.json')).not.toBe(fileLook('other.json'));
  });
});
