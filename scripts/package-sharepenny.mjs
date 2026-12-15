// Owner-only packaging. No build/runtime dependency is added to the static site.
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const repo=new URL('../supabase/functions/_shared/sharepenny/',import.meta.url),source=new URL('domain.js',repo);
const hash=createHash('sha256').update(await readFile(source)).digest('hex');
await build({stdin:{contents:"export * from './domain.js';",resolveDir:fileURLToPath(repo)},bundle:true,format:'esm',platform:'neutral',target:'es2022',treeShaking:true,outfile:fileURLToPath(new URL('../supabase/functions/sharepenny/source-domain.mjs',import.meta.url)),banner:{js:`// Generated from the standalone SharePenny snapshot. Do not edit.\n// Source SHA-256: ${hash}\n// Regenerate: node scripts/package-sharepenny.mjs`}});
console.log('Packaged SharePenny financial rules for the managed API.');
