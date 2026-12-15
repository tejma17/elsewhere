import {copyFile,access} from 'node:fs/promises';
import {constants} from 'node:fs';
const root=new URL('../',import.meta.url);
for(const [source,target] of [['public/config.example.js','public/config.js'],['firebase.template.json','firebase.json']]){
 try{await access(new URL(target,root));}
 catch{await copyFile(new URL(source,root),new URL(target,root),constants.COPYFILE_EXCL);console.log('Created '+target);}
}
