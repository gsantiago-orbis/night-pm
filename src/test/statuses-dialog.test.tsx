// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STATUSES } from '../shared/tasks';
import { StatusesDialog } from '../renderer/components/Tasks/StatusesDialog';

const saveConfig = vi.fn();
beforeEach(() => {
  saveConfig.mockReset().mockResolvedValue({ ok: true, path: '/x/tasksConfig.json' });
  (window as unknown as { appAPI: unknown }).appAPI = { tasks: { saveConfig } };
});
afterEach(cleanup);

describe('StatusesDialog', () => {
  it('renames, recolours, adds before Done, and saves the whole list', async () => {
    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(<StatusesDialog statuses={DEFAULT_STATUSES} onClose={onClose} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText('Name of todo'), { target: { value: 'Backlog' } });
    fireEvent.change(screen.getByLabelText('Colour of Blocked'), { target: { value: '#ff0000' } });
    fireEvent.click(screen.getByRole('button', { name: /add status/i }));
    fireEvent.change(screen.getByLabelText('Name of new-status'), { target: { value: 'In review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveConfig).toHaveBeenCalled());
    const sent = saveConfig.mock.calls[0][0].statuses;
    expect(sent.map((s: { id: string }) => s.id)).toEqual(['todo', 'doing', 'blocked', 'new-status', 'done']);
    expect(sent[0].label).toBe('Backlog');
    expect(sent[2].color).toBe('#ff0000');
    expect(sent[3].label).toBe('In review');
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('/x/tasksConfig.json'));
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps To do and Done, and reorders', () => {
    render(<StatusesDialog statuses={DEFAULT_STATUSES} onClose={() => undefined} onSaved={() => undefined} />);
    expect((screen.getByRole('button', { name: 'Remove To do' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Remove Done' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Remove Blocked' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Move Blocked up' }));
    const names = screen.getAllByRole('listitem').map((li) => (li.querySelector('code') as HTMLElement).textContent);
    expect(names).toEqual(['todo', 'blocked', 'doing', 'done']);
  });

  it('shows the save error and stays open', async () => {
    saveConfig.mockResolvedValue({ ok: false, error: 'disk full' });
    const onClose = vi.fn();
    render(<StatusesDialog statuses={DEFAULT_STATUSES} onClose={onClose} onSaved={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toContain('disk full');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('blocks saving an empty name', () => {
    render(<StatusesDialog statuses={DEFAULT_STATUSES} onClose={() => undefined} onSaved={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Name of doing'), { target: { value: ' ' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
