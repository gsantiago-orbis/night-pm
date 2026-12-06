import { describe, it, expect } from 'vitest';
import { fileKind, opensExternally, officeAppName, extensionOf } from '../renderer/lib/file-types';

describe('fileKind', () => {
  it.each([
    ['report.docx', 'word'], ['Plan.DOCX', 'word'], ['template.dotx', 'word'], ['notes.odt', 'word'],
    ['budget.xlsx', 'excel'], ['macro.xlsm', 'excel'], ['sheet.ods', 'excel'],
    ['deck.pptx', 'powerpoint'], ['show.ppsx', 'powerpoint'], ['talk.key', 'powerpoint'],
    ['flow.vsdx', 'visio'], ['mail.msg', 'outlook'], ['schedule.mpp', 'project'], ['book.one', 'onenote'], ['flyer.pub', 'publisher'],
    ['spec.pdf', 'pdf'], ['data.csv', 'csv'], ['logo.png', 'image'], ['logo.SVG', 'svg'], ['clip.mov', 'video'], ['song.mp3', 'audio'],
    ['backup.tar.gz', 'archive'], ['font.woff2', 'font'], ['app.dmg', 'disk-image'], ['tool.exe', 'binary'], ['x.sqlite', 'database'],
    ['a.md', 'markdown'], ['notes.txt', 'text'], ['run.log', 'log'], ['package.json', 'json'], ['ci.yml', 'config'],
    ['main.ts', 'typescript'], ['types.d.ts', 'typescript'], ['a.test.tsx', 'react'], ['x.mjs', 'javascript'], ['i.html', 'html'], ['s.scss', 'css'],
    ['tool.py', 'python'], ['lib.rs', 'rust'], ['m.c', 'c'], ['m.hpp', 'cpp'], ['P.cs', 'csharp'], ['q.sql', 'sql'], ['App.vue', 'vue'], ['main.go', 'code'],
    ['Dockerfile', 'docker'], ['Dockerfile.dev', 'docker'], ['Makefile', 'make'], ['.gitignore', 'git'], ['LICENSE', 'license'],
    ['.env', 'env'], ['.env.local', 'env'], ['pnpm-lock.yaml', 'lock'], ['yarn.lock', 'lock'], ['server.pem', 'secret'],
    ['README', 'text'], ['README.md', 'markdown'], ['.npmrc', 'config'], ['.foorc', 'config'], ['deploy.sh', 'shell'],
    ['mystery.zzz', 'unknown'], ['noextension', 'unknown'], ['trailingdot.', 'unknown'],
  ])('%s -> %s', (name, kind) => {
    expect(fileKind(name)).toBe(kind);
  });

  it('gives every extension exactly one kind (first listing wins)', () => {
    expect(fileKind('a.pub')).toBe('publisher');
    expect(fileKind('a.key')).toBe('powerpoint');
  });
});

describe('opensExternally', () => {
  it('sends Office documents, PDFs, media and archives to the default app', () => {
    for (const n of ['a.docx', 'a.xlsx', 'a.pptx', 'a.pdf', 'a.png', 'a.mp4', 'a.zip', 'a.exe', 'a.msg', 'a.mpp', 'a.vsdx']) {
      expect(opensExternally(n)).toBe(true);
    }
  });
  it('keeps text formats in the app', () => {
    for (const n of ['a.md', 'a.txt', 'a.json', 'a.csv', 'a.svg', 'a.ts', 'Makefile', '.env', 'a.unknownext', 'LICENSE']) {
      expect(opensExternally(n)).toBe(false);
    }
  });
});

describe('helpers', () => {
  it('extensionOf ignores a leading dot and lower-cases', () => {
    expect(extensionOf('.gitignore')).toBe('');
    expect(extensionOf('A.B.TXT')).toBe('txt');
    expect(extensionOf('noext')).toBe('');
  });
  it('officeAppName names Office files only', () => {
    expect(officeAppName('a.docx')).toBe('Word document');
    expect(officeAppName('a.pptx')).toBe('PowerPoint presentation');
    expect(officeAppName('a.md')).toBeNull();
  });
});
