#!/usr/bin/env node
// Removes the app's settings and encrypted secrets files.
// Run via: npm run reset

import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const brand = JSON.parse(readFileSync(new URL('../brand.json', import.meta.url), 'utf-8'));
const folder = brand.displayName; // Electron userData folder = app name

const appData = process.platform === 'darwin'
  ? join(homedir(), 'Library', 'Application Support', folder)
  : process.platform === 'win32'
    ? join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), folder)
    : join(homedir(), '.config', folder);

for (const [label, file] of [
  ['settings file', `${brand.slug}-settings.json`],
  ['encrypted secrets file', `${brand.slug}-secrets.enc`],
]) {
  const p = join(appData, file);
  if (existsSync(p)) {
    unlinkSync(p);
    console.log(`  Removed ${label}.`);
  } else {
    console.log(`  No ${label} found.`);
  }
}
