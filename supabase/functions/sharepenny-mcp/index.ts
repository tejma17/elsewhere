import {createMcpHandler,McpServer} from 'npm:@modelcontextprotocol/server@2.4.0';
import {z} from 'npm:zod@4.6.7';
import {createSharepennyMcp} from './handler.mjs';
const supabaseUrl=Deno.env.get('SUPABASE_URL')||'';
Deno.serve(createSharepennyMcp({createMcpHandler,McpServer,z,config:{
  supabaseUrl,serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  encryptionKey:Deno.env.get('SHAREPENNY_TOKEN_KEY'),firebaseKey:Deno.env.get('SHAREPENNY_FIREBASE_KEY'),
  firebaseProject:Deno.env.get('SHAREPENNY_FIREBASE_PROJECT')||'sharepenny',
  notificationsEnabled:Deno.env.get('SHAREPENNY_NOTIFICATIONS_ENABLED')==='true',
  notificationWorkerSecret:Deno.env.get('SHAREPENNY_NOTIFICATION_WORKER_SECRET'),
  resourceUrl:Deno.env.get('SHAREPENNY_MCP_URL')||supabaseUrl+'/functions/v1/sharepenny-mcp',
  siteUrl:Deno.env.get('SHAREPENNY_SITE_URL')||'https://sharepenny.web.app',
  origins:(Deno.env.get('SHAREPENNY_MCP_ORIGINS')||'https://chatgpt.com,https://claude.ai,https://gemini.google.com').split(',').map(value=>value.trim()).filter(Boolean),
}}));
