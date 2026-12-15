import {readFile,access,stat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve,dirname,relative,extname} from 'node:path';
import {parse} from 'acorn';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('../',import.meta.url))),errors=[];
const pkg=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'));
if(pkg.name!=='elsewhere'||pkg.private!==true)errors.push('Keep the elsewhere package private.');
await access(resolve(root,'package-lock.json'));
const deleted=new Set(execFileSync('git',['ls-files','--deleted','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean));
const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(file=>file&&!deleted.has(file));
const forbidden=/^(?:tmp|output|dist|design-previews|node_modules|\.firebase)\/|^supabase\/\.(?:temp|branches)\/|(?:^|\/)\.env(?:\.|$)|^public\/config\.js$|^docs\/audits\//;
for(const file of files){
 if(forbidden.test(file)&&!file.endsWith('.example'))errors.push('Private/generated file is not excluded: '+file);
 const path=resolve(root,file),info=await stat(path);
 if(info.size>95*1024*1024)errors.push('Oversized Git file: '+file);
 if(!/\.(?:js|mjs|cjs|ts|json|toml|md|ya?ml|html|py|sql)$/.test(file))continue;
 const text=await readFile(path,'utf8');
 const secretPatterns=[/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\r\n]+[A-Za-z0-9+/=\r\n]{80,}/,/\bgh[pousr]_[A-Za-z0-9]{30,}\b/,/\bsb_secret_[A-Za-z0-9_-]{20,}\b/,/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/];
 if(secretPatterns.some(pattern=>pattern.test(text)))errors.push('Possible privileged credential: '+file);
 for(const token of text.matchAll(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)){
  try{const payload=JSON.parse(Buffer.from(token[0].split('.')[1],'base64url'));if(payload.role==='service_role')errors.push('Privileged JWT in '+file);}catch{}
 }
 if(!['.js','.mjs','.cjs'].includes(extname(file)))continue;
 let tree;try{tree=parse(text,{ecmaVersion:'latest',sourceType:'module',allowReturnOutsideFunction:extname(file)==='.cjs'});}catch(error){errors.push('JavaScript syntax: '+file+': '+error.message);continue;}
 for(const node of tree.body){
  const source=node.source?.value;if(typeof source!=='string'||!source.startsWith('.'))continue;
  const target=resolve(dirname(path),source);
  if(relative(root,target).startsWith('..')){errors.push('Import leaves the repository: '+file);continue;}
  try{await access(target);}catch{errors.push('Missing local import: '+file+' -> '+source);}
 }
}
for(const file of ['public/config.js','firebase.json','supabase/.temp/project-ref','node_modules/example','dist/example']){
 try{execFileSync('git',['check-ignore','-q',file],{cwd:root});}catch{errors.push('Missing Git exclusion: '+file);}
}
if(errors.length){for(const error of errors)console.error(error);process.exitCode=1;}
else console.log(`Workspace checks passed for ${files.length} Git candidate files; no privileged secret patterns found.`);
