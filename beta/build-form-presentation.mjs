// Private-beta presentation only. Keep public forms and all save callbacks intact.
export function betaFormPresentationSource(source,modulePath){
 const anchor='    bindDecimalInputs(form);';
 if(!source.includes(anchor))throw new Error('Pocket editor presentation adapter needs review');
 return `import {mountPocketEditor} from ${JSON.stringify(modulePath)};\n`+source.replace(anchor,`${anchor}
    const disposePocketEditor=mountPocketEditor(modal,form,{title,submit:Boolean(submit)}),originalEditorCleanup=cleanup;
    cleanup=()=>{disposePocketEditor();originalEditorCleanup();};`);
}
