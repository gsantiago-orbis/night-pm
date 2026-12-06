import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** `report.docx` -> `report copy.docx`, then `report copy 2.docx`, ... Dotfiles keep their name intact (`.env copy`). */
export function duplicateName(name: string, attempt: number): string {
  const dot = name.lastIndexOf('.');
  const hasExt = dot > 0;
  const stem = hasExt ? name.slice(0, dot) : name;
  const ext = hasExt ? name.slice(dot) : '';
  return `${stem} copy${attempt > 1 ? ` ${attempt}` : ''}${ext}`;
}

/** Copy a file next to itself under a free name and return the new path. Never overwrites. */
export async function duplicateFile(filePath: string): Promise<string> {
  const dir = path.dirname(filePath);
  const name = path.basename(filePath);
  for (let attempt = 1; attempt <= 1000; attempt++) {
    const target = path.join(dir, duplicateName(name, attempt));
    try {
      await fs.copyFile(filePath, target, fs.constants.COPYFILE_EXCL);
      return target;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new Error(`Could not find a free name for a copy of ${name}`);
}
