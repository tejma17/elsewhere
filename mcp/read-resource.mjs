import {documentReaderResourceUri} from './document-reader.mjs';
import {readAppHtml} from './read-app.generated.mjs';
export function registerDocumentReaderResource(server,siteUrl){
  const origin=new URL(siteUrl).origin,csp={frameDomains:[origin],resourceDomains:[origin],connectDomains:[]};
  server.registerResource('document-reader',documentReaderResourceUri,{mimeType:'text/html;profile=mcp-app',description:'Prepare shared PDF/DOCX/image text locally with free libraries, without changing uploads.'},async()=>({contents:[{uri:documentReaderResourceUri,mimeType:'text/html;profile=mcp-app',text:readAppHtml,_meta:{ui:{csp},'openai/widgetCSP':{frame_domains:[origin],resource_domains:[origin],connect_domains:[]}}}]}));
}
