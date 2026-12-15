import {createJourneyBetaHandler} from './handler.mjs';
import {payload} from './release.mjs';
Deno.serve(createJourneyBetaHandler({supabaseUrl:Deno.env.get('SUPABASE_URL'),publishableKey:Deno.env.get('SUPABASE_ANON_KEY'),payload}));
