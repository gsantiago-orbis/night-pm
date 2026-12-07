/**
 * Which URLs the app may hand to the operating system's default handler.
 * Everything else (file:, javascript:, custom schemes, malformed input) is refused,
 * so rendered markdown and task links can never launch local files or arbitrary protocol handlers.
 */
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export function isSafeExternalUrl(url: string): boolean {
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}
