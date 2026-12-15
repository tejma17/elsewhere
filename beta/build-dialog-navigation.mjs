// Only the owner beta bundles this lifecycle adapter. Public dialogs and their
// permission/data handlers remain untouched on disk and in the public build.
export function betaDialogNavigationSource(source,modulePath){
 const replace=(before,after)=>{if(!source.includes(before))throw new Error('Pocket dialog navigation adapter needs review: '+before.slice(0,90));source=source.replace(before,after);};
 source=`import {createPocketDialogNavigation} from ${JSON.stringify(modulePath)};\n`+source;
 replace('    focusBefore = null;',`    focusBefore = null;
  const pocketDialogs=createPocketDialogNavigation({modal,getLifecycle:()=>({cleanup,focusBefore}),setLifecycle:next=>{cleanup=next.cleanup;focusBefore=next.focusBefore;}});`);
 replace('    cleanup();\n    cleanup = onClose;\n    focusBefore = document.activeElement;', '    const pocketFocusBefore=pocketDialogs.beforePresent();\n    cleanup = onClose;\n    focusBefore = pocketFocusBefore;');
 const closeStart=source.indexOf('    modal.onclose = () => {'),closeEnd=source.indexOf('    applyDialogTripTheme(modal);',closeStart);
 if(closeStart<0||closeEnd<0)throw new Error('Pocket dialog close lifecycle needs review');
 source=source.slice(0,closeStart)+'    modal.onclose = () => pocketDialogs.closed();\n'+source.slice(closeEnd);
 replace('    onMount?.(form);','    pocketDialogs.mounted();\n    onMount?.(form);\n    pocketDialogs.ready(form);');
 // A retained parent can finish an async operation while a child is active.
 // Restore its busy button even while detached; never replay its submit.
 replace('        if (btn?.isConnected) {','        if (btn?.isConnected || (btn && pocketDialogs.retains(form))) {');
 // Read-only work may finish for a suspended parent. Keep its original owner /
 // closed guards, while allowing the retained controls to receive the result.
 replace('current = () => active && modal.open && form.isConnected;', 'current = () => active && modal.open && (form.isConnected || pocketDialogs.retains(form));');
 replace('if (closed || !form.isConnected || request !== tripRequest || owner !== ctx.store.user?.id) return;', 'if (closed || (!form.isConnected && !pocketDialogs.retains(form)) || request !== tripRequest || owner !== ctx.store.user?.id) return;');
 replace('if (closed || !form.isConnected || request !== tripRequest) return;', 'if (closed || (!form.isConnected && !pocketDialogs.retains(form)) || request !== tripRequest) return;');
 replace('if (closed || !form.isConnected || ctx.store.user?.id !== owner) return;', 'if (closed || (!form.isConnected && !pocketDialogs.retains(form)) || ctx.store.user?.id !== owner) return;');
 replace('if (!closed && form.isConnected)', 'if (!closed && (form.isConnected || pocketDialogs.retains(form)))');
 // The review footer returns to the retained AI draft rather than constructing
 // another copy of the previous step on top of itself.
 replace("if(back)form.querySelector('#edit-original-plan').onclick=back;", "if(back)form.querySelector('#edit-original-plan').onclick=()=>pocketDialogs.backOr(back);");
 return source;
}
