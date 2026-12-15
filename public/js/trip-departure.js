import {createSharePennyClient} from './sharepenny-client.js';
import {friendlyMessage} from './errors.js';

// Called immediately before the existing leave RPC or a confirmed MCP review.
// Source checks never leave a SharePenny group or alter its people/ledger.
export async function prepareTripDeparture(client,trip){
  const {data,error}=await client.from('trips').select('expense_provider').eq('id',trip).single();
  if(error)throw new Error(friendlyMessage(error));
  if(data.expense_provider==='sharepenny')await createSharePennyClient(()=>client).call('prepare_leave_trip',{trip_id:trip});
}
