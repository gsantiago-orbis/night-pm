// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { rootsKey } from '../shared/roots';
import { scanAllTodosInRoots } from '../renderer/components/Todos/AllTodosView';
import { scanCalendarsInRoots } from '../renderer/components/Calendar/AllCalendarsView';
import { scanAllThoughtsInRoots } from '../renderer/components/Thoughts/thoughts-data';
import { BRAND } from '../brand';

const TEAM = '/sharepoint/FDE-Mission-Board';
const PERSONAL = '/laptop/Personal';

/** A small in-memory disk: file path -> text. Directories are whatever the file paths imply. */
let disk: Record<string, string>;

function install() {
  const children = (dir: string) => {
    const seen = new Map<string, boolean>();
    for (const file of Object.keys(disk)) {
      if (!file.startsWith(`${dir}/`)) continue;
      const [first, ...rest] = file.slice(dir.length + 1).split('/');
      seen.set(first, rest.length > 0);
    }
    return [...seen].map(([name, isDirectory]) => ({ name, path: `${dir}/${name}`, isDirectory, isFile: !isDirectory }));
  };
  (window as unknown as { appAPI: unknown }).appAPI = {
    fs: {
      readDir: async (dir: string) => {
        const list = children(dir);
        if (list.length === 0) throw new Error(`cannot read ${dir}`);
        return list;
      },
      readFile: async (file: string) => {
        if (!(file in disk)) throw new Error(`no such file ${file}`);
        return disk[file];
      },
    },
  };
}

const todo = (title: string) => ({ id: title, title, status: 'created' });
const thought = (text: string) => ({ thought: text, createdOn: '2026-12-08T10:00:00.000Z' });

beforeEach(() => {
  disk = {
    [`${TEAM}/Team-Members/${BRAND.projectFile}`]: JSON.stringify({ name: 'Team-Members' }),
    [`${TEAM}/Team-Members/todos.json`]: JSON.stringify([todo('Ship sea giraffe')]),
    [`${TEAM}/Team-Members/calendar.json`]: JSON.stringify([{ id: 'c1', title: 'Gate review', date: '2026-12-10' }]),
    [`${TEAM}/Team-Members/thoughts.json`]: JSON.stringify([thought('team thought')]),
    [`${PERSONAL}/My-Tasks/${BRAND.projectFile}`]: JSON.stringify({ name: 'My-Tasks' }),
    [`${PERSONAL}/My-Tasks/todos.json`]: JSON.stringify([todo('Buy cable')]),
    [`${PERSONAL}/My-Tasks/calendar.json`]: JSON.stringify([{ id: 'c2', title: 'Dentist', date: '2026-12-11' }]),
    [`${PERSONAL}/My-Tasks/thoughts.json`]: JSON.stringify([thought('personal thought')]),
  };
  install();
});

describe('all-projects views read every root', () => {
  it('to-dos come from both roots, and the second root does not reuse the first root’s colours', async () => {
    const projects = await scanAllTodosInRoots(rootsKey([TEAM, PERSONAL]));
    expect(projects.map((p) => p.name)).toEqual(['Team-Members', 'My-Tasks']);
    expect(projects[0].color).not.toBe(projects[1].color);
  });

  it('calendar events come from both roots', async () => {
    const events = await scanCalendarsInRoots(rootsKey([TEAM, PERSONAL]));
    expect(events.map((e) => e.title).sort()).toEqual(['[My-Tasks] Dentist', '[Team-Members] Gate review']);
  });

  it('thoughts come from both roots, with colours that run on', async () => {
    const projects = await scanAllThoughtsInRoots(rootsKey([TEAM, PERSONAL]));
    expect(projects.map((p) => p.name)).toEqual(['Team-Members', 'My-Tasks']);
    expect(projects[0].color).not.toBe(projects[1].color);
  });

  it('root order decides the order of projects', async () => {
    const projects = await scanAllTodosInRoots(rootsKey([PERSONAL, TEAM]));
    expect(projects.map((p) => p.name)).toEqual(['My-Tasks', 'Team-Members']);
  });

  it('one root that cannot be read (offline library) leaves the other root’s data in every view', async () => {
    const key = rootsKey(['/sharepoint/offline', PERSONAL]);
    expect((await scanAllTodosInRoots(key)).map((p) => p.name)).toEqual(['My-Tasks']);
    expect((await scanCalendarsInRoots(key)).map((e) => e.title)).toEqual(['[My-Tasks] Dentist']);
    expect((await scanAllThoughtsInRoots(key)).map((p) => p.name)).toEqual(['My-Tasks']);
  });

  it('one root behaves as before', async () => {
    expect((await scanAllTodosInRoots(rootsKey([TEAM]))).map((p) => p.name)).toEqual(['Team-Members']);
  });
});
