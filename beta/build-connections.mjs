// Owner build adapter. Reuse the public Connections UI with the beta's existing
// authenticated store; never run its standalone sign-in/consent entry point.
export function betaConnectionsSource(source){
 const rootLine='const root = document.getElementById("ai-page");';
 const start=source.indexOf(rootLine),boot=source.lastIndexOf('\nstart().catch(');
 if(start<0||boot<start)throw new Error('Beta Connections adapter needs review: page entry point changed.');
 const imports=source.slice(0,start);
 let body=source.slice(start+rootLine.length,boot);
 if(!body.includes('let client, user;')||!body.includes('async function connections()'))throw new Error('Beta Connections adapter needs review: account state changed.');
 body=body.replace('let client, user;','let client = store.client, user = store.authUser || store.user;');
 // A detached page must not put an async error into another account's screen.
 body=body.replace('document.getElementById("ai-error")','root.querySelector("#ai-error")');
 return `${imports}\nexport async function mountConnections(root, store) {\n${body}\nif (!root.isConnected) return;\nif (!client || !user) throw new Error("Sign in to manage your connections.");\nif (!navigator.onLine) throw new Error("Connect to the internet to manage your connections.");\nawait connections();\n}\n`;
}
