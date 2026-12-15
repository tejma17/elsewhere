import {createMetricsHandler} from './handler.mjs';
import {firebaseDirectory} from './directory.mjs';
Deno.serve(createMetricsHandler({directory:firebaseDirectory({credentials:Deno.env.get('SHAREPENNY_USAGE_DIRECTORY_READER')||''}),config:{
  supabaseUrl:Deno.env.get('SUPABASE_URL'),serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  firebaseKey:Deno.env.get('SHAREPENNY_FIREBASE_KEY'),siteUrl:'https://sharepenny.web.app',ownerEmail:'tejasmane1710@gmail.com'
}}));
