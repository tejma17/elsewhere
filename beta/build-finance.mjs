// Build-time presentation adapter. API calls and mutations keep the source workspace handlers.
export function betaSharePennyPresentation(source,modulePath,pocketModulePath=modulePath.replace(/finance\.js$/,'pocket-finance.js')){
 const replace=(before,after)=>{if(!source.includes(before))throw new Error('Beta finance adapter needs review: '+before.slice(0,80));source=source.replace(before,after);};
 // paint() reads the already-loaded source ledger and its selected currency.
 // Adapt after the live DOM patch, including asynchronous history/reload paints.
 replace('const content=html=>updateLiveContent(root,html);','const content=html=>{updateLiveContent(root,html);refinePocketSharePennyFinance(root,ledger,currency);};');
 // Reading a receipt does not enter the source editor or recalculate shares.
 // The explicit Edit action resolves the current source-owned record again.
 replace("        if(action==='expense')return expense(snapshot,button.dataset.id?ledger.expenses.find(x=>x.id===button.dataset.id):null);", "        if(action==='expense-details'){const record=ledger.expenses.find(x=>x.id===button.dataset.id&&!x.deleted);return presentPocketExpenseDetails({present,summary:sharePennyExpenseSummary(ledger,record),edit:record?.can_edit?()=>{const current=ledger?.expenses.find(x=>x.id===record.id&&!x.deleted);if(current?.can_edit)return expense(snapshot,current);}:null});}\n        if(action==='expense')return expense(snapshot,button.dataset.id?ledger.expenses.find(x=>x.id===button.dataset.id):null);");
 // Use the existing source tab state/handler; no separate balance fetch or
 // settlement model is introduced by the beta presentation.
 replace("[['overview','Expenses'],['charts','Charts'],['history','History']]", "[['overview','Expenses'],['charts','Charts'],['history','History'],['settlements','Settlements']]");
 replace('<h2>Trip expenses</h2><p><span class="sp-badge">SharePenny</span> ${e(g.name)} · <span data-sp-sync-note role="status">Updates automatically while online</span></p>', '<p class="beta-finance-group">${e(g.name)}</p><span data-sp-sync-note role="status" hidden>Updates automatically while online</span>');
 const historyStart=source.indexOf("      if(tab==='history'){");
 const historyEnd=source.indexOf('      const total=',historyStart);
 if(historyStart<0||historyEnd<0)throw new Error('Beta SharePenny history adapter needs review');
 source=source.slice(0,historyStart)+"      if(tab==='history'){content(heading+sharePennyHistory(historyRows,ledger)+controls);return;}\n"+source.slice(historyEnd);
 const chartStart=source.indexOf("      if(tab==='charts'){");
 const chartEnd=source.indexOf('      content(heading+`<div class="expense-layout">',chartStart);
 if(chartStart<0||chartEnd<0)throw new Error('Beta SharePenny chart adapter needs review');
 source=source.slice(0,chartStart)+"      if(tab==='charts'){content(heading+sharePennyCharts(ledger,c,snapshot.trip)+controls);return;}\n"+source.slice(chartEnd);
 replace('<article class="expense-row" data-live-key="expense:${e(x.id)}"><span class="expense-symbol">${icon(\'receipt\')}</span>', '<article class="expense-row" data-live-key="expense:${e(x.id)}" data-expense-category="${e(x.category)}" data-beta-relation="${expenseRelation(x,g.person_id)}"><span class="expense-symbol">${expenseCategoryGlyph(x.category)}</span>');
 const overview=source.indexOf('      content(heading+`<div class="expense-layout">'),aside=source.indexOf('<aside class="stack">',overview),end=source.indexOf('</aside></div>`+controls);',aside);
 if(overview<0||aside<0||end<0)throw new Error('Beta SharePenny balances adapter needs review');
 source=source.slice(0,aside)+'${sharePennyBalances(ledger,c,transfers)}'+source.slice(end+'</aside>'.length);
 return `import {sharePennyCharts,sharePennyHistory,sharePennyBalances,expenseCategoryGlyph,expenseRelation} from ${JSON.stringify(modulePath)};\nimport {refinePocketSharePennyFinance} from ${JSON.stringify(pocketModulePath)};\nimport {sharePennyExpenseSummary,presentPocketExpenseDetails} from ${JSON.stringify(pocketModulePath.replace(/pocket-finance\.js$/,'pocket-expense-details.js'))};\n`+source;
}
