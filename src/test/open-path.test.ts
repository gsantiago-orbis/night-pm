import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterAll } from 'vitest';
import { checkAbsolutePath, checkOpenable, launchesPrograms } from '../main/open-path';
import { duplicateFile, duplicateName } from '../main/duplicate';

describe('launchesPrograms', () => {
  it.each(['setup.exe', 'run.BAT', 'a.cmd', 'x.ps1', 'Tool.app', 'a.command', 'a.sh', 'lib.jar', 'inst.msi', 'a.lnk', 'a.pkg', 'x.AppImage', 'a.desktop'])(
    'refuses %s',
    (name) => expect(launchesPrograms(name, 'darwin')).toBe(true),
  );
  it.each(['report.docx', 'deck.pptx', 'sheet.xlsx', 'a.pdf', 'notes.md', 'photo.png', 'Makefile', 'archive.zip', 'a.msg'])(
    'allows %s',
    (name) => expect(launchesPrograms(name, 'darwin')).toBe(false),
  );
  it('refuses plain .js only on Windows, where Script Host would run it', () => {
    expect(launchesPrograms('a.js', 'win32')).toBe(true);
    expect(launchesPrograms('a.js', 'darwin')).toBe(false);
    expect(launchesPrograms('a.js', 'linux')).toBe(false);
  });
});

describe('path checks', () => {
  it('requires a non-empty absolute string', () => {
    for (const bad of [undefined, null, 42, '', 'relative/a.md', './a.md', {}]) expect(checkAbsolutePath(bad).ok).toBe(false);
    expect(checkAbsolutePath('/tmp/a.md').ok).toBe(true);
  });
  it('checkOpenable explains why a runnable file is refused', () => {
    const result = checkOpenable('/p/setup.exe', 'linux');
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/setup\.exe.*can run programs/);
    expect(checkOpenable('/p/report.docx', 'linux').ok).toBe(true);
    expect(checkOpenable('relative.docx', 'linux').ok).toBe(false);
  });
});

describe('duplicateName', () => {
  it.each([
    ['report.docx', 1, 'report copy.docx'],
    ['report.docx', 2, 'report copy 2.docx'],
    ['archive.tar.gz', 1, 'archive.tar copy.gz'],
    ['Makefile', 1, 'Makefile copy'],
    ['.env', 1, '.env copy'],
    ['.env', 3, '.env copy 3'],
  ])('%s #%i -> %s', (name, attempt, expected) => expect(duplicateName(name, attempt)).toBe(expected));
});

describe('duplicateFile', () => {
  const dirs: string[] = [];
  const tmp = async () => { const d = await fs.mkdtemp(path.join(os.tmpdir(), 'dup-')); dirs.push(d); return d; };
  afterAll(async () => { await Promise.all(dirs.map((d) => fs.rm(d, { recursive: true, force: true }))); });

  it('copies bytes exactly (binary safe) and never overwrites', async () => {
    const dir = await tmp();
    const src = path.join(dir, 'deck.pptx');
    const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x80]);
    await fs.writeFile(src, bytes);
    const first = await duplicateFile(src);
    const second = await duplicateFile(src);
    const third = await duplicateFile(first);
    expect(path.basename(first)).toBe('deck copy.pptx');
    expect(path.basename(second)).toBe('deck copy 2.pptx');
    expect(path.basename(third)).toBe('deck copy copy.pptx');
    expect((await fs.readFile(first)).equals(bytes)).toBe(true);
    expect((await fs.readFile(src)).equals(bytes)).toBe(true);
  });
  it('rejects when the source is missing', async () => {
    const dir = await tmp();
    await expect(duplicateFile(path.join(dir, 'nope.md'))).rejects.toThrow();
  });
});
