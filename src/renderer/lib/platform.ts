/** Name of the OS file manager action, as users of that OS know it. */
export const isMac = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');
export const revealLabel = isMac ? 'Reveal in Finder' : 'Show in File Explorer';
export const trashLabel = isMac ? 'Move to Trash' : 'Move to Recycle Bin';
