import {readdir,readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const mode=process.argv[2]||'unit';
if(!['unit','database'].includes(mode))throw Error('Choose unit or database.');
const files=[];
for(const name of (await readdir('tests')).sort()){
 if(!name.endsWith('.test.mjs'))continue;
 const source=await readFile('tests/'+name,'utf8');
 const database=/PGLITE_MODULE|fixtures\/activity-db|@electric-sql\/pglite/.test(source);
 if(database===(mode==='database'))files.push('tests/'+name);
}
if(!files.length)throw Error('No tests selected.');
const env={...process.env,MCP_TEST_MODULES:process.env.MCP_TEST_MODULES||resolve('node_modules')};
if(mode==='database')env.PGLITE_MODULE=process.env.PGLITE_MODULE||fileURLToPath(import.meta.resolve('@electric-sql/pglite'));
console.log(`Running ${files.length} ${mode} test files.`);
const child=spawn(process.execPath,['--test','--test-concurrency='+ (mode==='database'?'1':'4'),...files],{env,stdio:'inherit'});
child.on('error',error=>{console.error(error.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??1;});
