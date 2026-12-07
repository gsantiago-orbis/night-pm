import { describe, expect, it } from 'vitest';
import { withRetry } from '../main/tasks/task-store';

const err = (code: string) => Object.assign(new Error(code), { code });

describe('withRetry', () => {
  it('tries again when a file is momentarily locked (EBUSY, EPERM, EACCES)', async () => {
    for (const code of ['EBUSY', 'EPERM', 'EACCES']) {
      let calls = 0;
      const result = await withRetry(async () => { if (++calls < 3) throw err(code); return 'ok'; }, 4, 1);
      expect(result).toBe('ok');
      expect(calls).toBe(3);
    }
  });
  it('gives up after the last attempt and passes on the error', async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls++; throw err('EBUSY'); }, 3, 1)).rejects.toMatchObject({ code: 'EBUSY' });
    expect(calls).toBe(3);
  });
  it('does not retry other errors', async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls++; throw err('ENOENT'); }, 4, 1)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(calls).toBe(1);
  });
});
