// Writes the files in a guide (code blocks that start with a "file:" line) into a folder.
// Usage: node copy-files.mjs <guide.md> <folder> [only this path ...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const [guide, folder, ...only] = process.argv.slice(2);
if (!guide || !folder) {
  console.error('Usage: node copy-files.mjs <guide.md> <folder> [only this path ...]');
  process.exit(1);
}

const block = /^```\w*\r?\n(?:\/\/|#|--|\/\*) file: (\S+)[^\n]*\n(.*?)^```/gms;
const files = new Map([...readFileSync(guide, 'utf8').matchAll(block)].map(([, path, code]) => [path, code]));

const missing = only.filter((path) => !files.has(path));
if (missing.length > 0) {
  console.error(`Not in ${guide}: ${missing.join(', ')}`);
  process.exit(1);
}

for (const [path, code] of files) {
  if (only.length > 0 && !only.includes(path)) continue;
  const target = join(folder, path); // "/etc/nginx/x" becomes "<folder>/etc/nginx/x"
  if (relative(resolve(folder), resolve(target)).startsWith('..')) throw new Error(`Outside ${folder}: ${path}`);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, code);
  console.log(target);
}
