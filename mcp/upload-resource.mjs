import { uploadAppHtml } from "./upload-app.generated.mjs";
import { uploadResourceUri } from "./document-upload.mjs";

export function registerUploadResource(server, resourceUrl) {
  const csp = { connectDomains: [new URL(resourceUrl).origin,"https://files.oaiusercontent.com","https://*.oaiusercontent.com"], resourceDomains: [] };
  server.registerResource("document-upload",uploadResourceUri,{mimeType:"text/html;profile=mcp-app",description:"Upload a ticket, booking or other travel document to your own Drive and attach it to the selected stay or journey."},async()=>({contents:[{uri:uploadResourceUri,mimeType:"text/html;profile=mcp-app",text:uploadAppHtml,_meta:{ui:{csp},"openai/widgetCSP":{connect_domains:csp.connectDomains,resource_domains:[]}}}]}));
}
