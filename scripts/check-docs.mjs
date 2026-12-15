// Check authored documentation without fetching URLs or reading local secrets.
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const candidates = new Set(execFileSync('git', [
  'ls-files', '--cached', '--others', '--exclude-standard', '-z',
], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean));
for (const file of execFileSync('git', ['ls-files', '--deleted', '-z'], {
  cwd: root, encoding: 'utf8',
}).split('\0').filter(Boolean)) candidates.delete(file);
const areaReadmes = new Set([
  'public/README.md', 'beta/README.md', 'scripts/README.md', 'tests/README.md',
  'supabase/README.md', 'supabase/functions/README.md', 'supabase/migrations/README.md',
]);
const files = [...candidates].filter(file => file.endsWith('.md') && (
  !file.includes('/') || file.startsWith('docs/') || file.startsWith('mcp/') || areaReadmes.has(file)
)).sort();
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const errors = [], documents = new Map();
const portable = path => path.split(sep).join('/');

function withoutFences(source) {
  let fence = '';
  return source.split('\n').map(line => {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker && !fence) { fence = marker[1]; return ''; }
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = '';
      return '';
    }
    return line;
  }).join('\n');
}

async function document(file) {
  if (documents.has(file)) return documents.get(file);
  const source = await readFile(resolve(root, file), 'utf8');
  const prose = withoutFences(source), anchors = new Set(), duplicates = new Map();
  for (const line of prose.split('\n')) {
    const heading = line.match(/^ {0,3}#{1,6}\s+(.+?)\s*#*$/);
    if (!heading) continue;
    const slug = heading[1].replace(/<[^>]+>/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\-\s]/gu, '').replace(/\s/g, '-');
    const count = duplicates.get(slug) || 0;
    duplicates.set(slug, count + 1);
    anchors.add(slug + (count ? '-' + count : ''));
  }
  for (const match of prose.matchAll(/<(?:a|[^>]+)\b[^>]*\bid=["']([^"']+)["']/g)) anchors.add(match[1]);
  const value = { source, prose, anchors };
  documents.set(file, value);
  return value;
}

let checkedLinks = 0;
async function checkLink(file, href) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return;
  checkedLinks++;
  const [rawPath, rawAnchor] = href.split('#');
  let path, anchor;
  try { path = decodeURIComponent(rawPath.split('?')[0]); anchor = decodeURIComponent(rawAnchor || ''); }
  catch { errors.push(`${file}: invalid link encoding: ${href}`); return; }
  const absolute = path.startsWith('/') ? resolve(root, '.' + path) : resolve(root, dirname(file), path || '.');
  const target = path ? portable(relative(root, absolute)) : file;
  if (target === '..' || target.startsWith('../') || isAbsolute(target)) {
    errors.push(`${file}: link leaves the repository: ${href}`); return;
  }
  const directory = [...candidates].some(candidate => candidate.startsWith(target + '/'));
  if (!candidates.has(target) && !directory) {
    errors.push(`${file}: missing or ignored target: ${href}`); return;
  }
  if (anchor && target.endsWith('.md') && !(await document(target)).anchors.has(anchor)) {
    errors.push(`${file}: missing heading anchor: ${href}`);
  }
}

for (const file of files) {
  const { source, prose } = await document(file);
  const links = prose.replace(/(`+)[\s\S]*?\1/g, '');
  for (const match of links.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^\n]*?["'])?\s*\)/g)) {
    await checkLink(file, match[1] || match[2]);
  }
  for (const match of links.matchAll(/^ {0,3}\[[^\]^]+\]:\s*<?([^\s>]+)>?/gm)) await checkLink(file, match[1]);
  for (const match of source.matchAll(/\bnpm run ([\w:-]+)/g)) {
    if (!Object.hasOwn(pkg.scripts, match[1])) errors.push(`${file}: unknown npm script: ${match[1]}`);
  }
}

if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log(`Documentation checks passed: ${files.length} Markdown files, ${checkedLinks} local links; npm script references valid.`);
}
