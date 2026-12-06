#!/usr/bin/env node
// Keeps package.json in line with brand.json (package.json cannot import anything).
//   node scripts/sync-brand.mjs          write name/productName
//   node scripts/sync-brand.mjs --check  exit 1 if out of sync (used by tests)
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const brand = JSON.parse(readFileSync(new URL('brand.json', root), 'utf-8'));
const pkgUrl = new URL('package.json', root);
const pkg = JSON.parse(readFileSync(pkgUrl, 'utf-8'));

const want = { name: `${brand.slug}-${brand.channel}`, productName: brand.displayName };
const stale = Object.entries(want).filter(([k, v]) => pkg[k] !== v);

if (process.argv.includes('--check')) {
  if (stale.length) {
    console.error('package.json is out of sync with brand.json:', stale.map(([k, v]) => `${k} should be "${v}"`).join('; '));
    process.exit(1);
  }
  process.exit(0);
}
Object.assign(pkg, want);
writeFileSync(pkgUrl, JSON.stringify(pkg, null, 2) + '\n');
console.log(stale.length ? `Updated package.json: ${stale.map(([k]) => k).join(', ')}` : 'package.json already in sync.');
