/**
 * File classification for the file tree: which icon a file gets, and whether it
 * can be shown as text inside the app or must be opened by another program.
 * Pure data, no React, so it is cheap to test and to extend.
 */

export type FileKind =
  | 'word' | 'excel' | 'powerpoint' | 'visio' | 'onenote' | 'outlook' | 'project' | 'publisher' | 'office-other'
  | 'pdf' | 'csv' | 'image' | 'svg' | 'video' | 'audio' | 'archive' | 'font' | 'disk-image' | 'binary' | 'database'
  | 'notebook' | 'markdown' | 'text' | 'log' | 'json' | 'config' | 'env' | 'shell'
  | 'javascript' | 'typescript' | 'react' | 'html' | 'css' | 'python' | 'rust' | 'c' | 'cpp' | 'csharp' | 'sql' | 'vue' | 'code'
  | 'lock' | 'secret' | 'git' | 'docker' | 'make' | 'license' | 'unknown';

const EXTENSIONS: Record<FileKind, readonly string[]> = {
  // Microsoft Office and the OpenDocument / Apple equivalents of each application.
  word: ['doc', 'docx', 'docm', 'dot', 'dotx', 'dotm', 'rtf', 'odt', 'ott', 'pages', 'wpd'],
  excel: ['xls', 'xlsx', 'xlsm', 'xlsb', 'xlt', 'xltx', 'xltm', 'xlam', 'ods', 'ots', 'numbers'],
  powerpoint: ['ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'ppsm', 'pot', 'potx', 'potm', 'odp', 'otp', 'key', 'sldx'],
  visio: ['vsd', 'vsdx', 'vsdm', 'vss', 'vssx', 'vst', 'vstx', 'drawio'],
  onenote: ['one', 'onetoc2'],
  outlook: ['msg', 'eml', 'pst', 'ost', 'oft', 'emlx'],
  project: ['mpp', 'mpt', 'mpx'],
  publisher: ['pub'],
  'office-other': ['accdb', 'mdb', 'odg', 'odf', 'vsto', 'xps', 'oxps'],
  pdf: ['pdf'],
  csv: ['csv', 'tsv'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'icns', 'tif', 'tiff', 'heic', 'heif', 'avif', 'psd', 'ai', 'raw', 'cr2', 'nef', 'dng'],
  svg: ['svg'],
  video: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'wmv', 'flv', 'mpg', 'mpeg', '3gp'],
  audio: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'mid', 'midi'],
  archive: ['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'zst', 'lz', 'lzma', 'cab', 'jar', 'war', 'apk', 'ipa', 'whl', 'nupkg', 'vsix'],
  font: ['ttf', 'otf', 'woff', 'woff2', 'eot'],
  'disk-image': ['dmg', 'iso', 'img', 'vhd', 'vhdx', 'vmdk', 'pkg', 'deb', 'rpm'],
  binary: ['exe', 'dll', 'so', 'dylib', 'bin', 'app', 'msi', 'class', 'o', 'a', 'lib', 'obj', 'wasm', 'pyc', 'node', 'com', 'scr'],
  database: ['db', 'sqlite', 'sqlite3', 'mdf', 'ldf', 'parquet', 'duckdb'],
  notebook: ['ipynb'],
  markdown: ['md', 'mdx', 'markdown'],
  text: ['txt', 'text', 'rst', 'adoc', 'org', 'tex', 'nfo'],
  log: ['log', 'out', 'err'],
  json: ['json', 'jsonc', 'json5', 'jsonl', 'ndjson', 'geojson', 'webmanifest'],
  config: ['yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'editorconfig', 'xml', 'plist', 'xsd', 'xsl', 'xslt', 'reg'],
  env: ['env'],
  shell: ['sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd', 'command'],
  javascript: ['js', 'mjs', 'cjs'],
  typescript: ['ts', 'mts', 'cts'],
  react: ['jsx', 'tsx'],
  html: ['html', 'htm', 'xhtml'],
  css: ['css', 'scss', 'sass', 'less', 'styl'],
  python: ['py', 'pyw', 'pyi'],
  rust: ['rs'],
  c: ['c', 'h'],
  cpp: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx'],
  csharp: ['cs', 'csx', 'csproj', 'sln', 'vb', 'fs', 'fsx'],
  sql: ['sql', 'psql', 'mysql'],
  vue: ['vue', 'svelte', 'astro'],
  code: ['go', 'java', 'kt', 'kts', 'swift', 'rb', 'php', 'lua', 'dart', 'r', 'scala', 'ex', 'exs', 'erl', 'hs', 'clj', 'pl', 'groovy', 'gradle', 'zig', 'nim', 'jl', 'm', 'mm', 'graphql', 'gql', 'proto', 'tf', 'hcl', 'bicep', 'vbs', 'vba', 'asm'],
  lock: ['lock', 'lockb'],
  secret: ['pem', 'crt', 'cer', 'der', 'p12', 'pfx', 'gpg', 'asc', 'pub-key', 'jks', 'keystore'],
  git: [],
  docker: [],
  make: ['mk', 'cmake'],
  license: [],
  unknown: [],
};

const EXTENSION_TO_KIND = new Map<string, FileKind>();
for (const [kind, list] of Object.entries(EXTENSIONS) as [FileKind, readonly string[]][]) {
  for (const ext of list) if (!EXTENSION_TO_KIND.has(ext)) EXTENSION_TO_KIND.set(ext, kind);
}

/** Whole-name matches (lower case); these win over the extension. */
const NAMES: Record<string, FileKind> = {
  dockerfile: 'docker', 'docker-compose.yml': 'docker', 'docker-compose.yaml': 'docker', '.dockerignore': 'docker', 'compose.yaml': 'docker', 'compose.yml': 'docker',
  makefile: 'make', gnumakefile: 'make', justfile: 'make', rakefile: 'make', 'cmakelists.txt': 'make',
  '.gitignore': 'git', '.gitattributes': 'git', '.gitmodules': 'git', '.gitkeep': 'git', '.mailmap': 'git',
  license: 'license', 'license.md': 'license', 'license.txt': 'license', licence: 'license', copying: 'license', notice: 'license',
  'package-lock.json': 'lock', 'pnpm-lock.yaml': 'lock', 'yarn.lock': 'lock', 'cargo.lock': 'lock', 'poetry.lock': 'lock', 'bun.lockb': 'lock',
  '.npmrc': 'config', '.nvmrc': 'config', '.prettierrc': 'config', '.eslintrc': 'config', '.babelrc': 'config', '.editorconfig': 'config',
  '.bashrc': 'shell', '.zshrc': 'shell', '.profile': 'shell', '.bash_profile': 'shell',
};

/**
 * Kinds that cannot be read as UTF-8 text. Opening one in the text viewer shows
 * garbage, so the tree hands these to the operating system's default program.
 */
const EXTERNAL = new Set<FileKind>([
  'word', 'excel', 'powerpoint', 'visio', 'onenote', 'outlook', 'project', 'publisher', 'office-other',
  'pdf', 'image', 'video', 'audio', 'archive', 'font', 'disk-image', 'binary', 'database',
]);

/** The lower-case extension without its dot, or '' for names like `Makefile` and `.gitignore`. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function fileKind(name: string): FileKind {
  const lower = name.toLowerCase();
  const byName = NAMES[lower];
  if (byName) return byName;
  if (lower === '.env' || lower.startsWith('.env.')) return 'env';
  if (lower.startsWith('dockerfile.') || lower.endsWith('.dockerfile')) return 'docker';
  if (lower.startsWith('readme')) return extensionOf(lower) === 'md' ? 'markdown' : 'text';
  // A dotfile with no further dot (`.npmrc`, `.foorc`) is configuration; `.x.json` falls through to its extension.
  const ext = extensionOf(lower) || (lower.startsWith('.') && lower.indexOf('.', 1) < 0 ? 'cfg' : '');
  return EXTENSION_TO_KIND.get(ext) ?? 'unknown';
}

/** True when the file is a document or media format that has to be opened outside the app. */
export function opensExternally(name: string): boolean {
  return EXTERNAL.has(fileKind(name));
}

/** Human-readable name of an Office application for tooltips, or null for non-Office files. */
export function officeAppName(name: string): string | null {
  switch (fileKind(name)) {
    case 'word': return 'Word document';
    case 'excel': return 'Excel workbook';
    case 'powerpoint': return 'PowerPoint presentation';
    case 'visio': return 'Visio diagram';
    case 'onenote': return 'OneNote notebook';
    case 'outlook': return 'Outlook item';
    case 'project': return 'Project plan';
    case 'publisher': return 'Publisher document';
    default: return null;
  }
}
