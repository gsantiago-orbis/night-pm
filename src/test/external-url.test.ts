import { describe, it, expect } from 'vitest';
import { isSafeExternalUrl } from '../main/external-url';

describe('isSafeExternalUrl', () => {
  it.each(['https://example.com/a?b=1', 'http://localhost:3000', 'mailto:someone@example.com'])('allows %s', (url) => {
    expect(isSafeExternalUrl(url)).toBe(true);
  });

  it.each([
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<script>1</script>',
    'vscode://open?x=1',
    'smb://host/share',
    '/relative/path',
    '',
    'not a url',
  ])('refuses %s', (url) => {
    expect(isSafeExternalUrl(url)).toBe(false);
  });
});
