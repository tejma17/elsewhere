-- Shared group members can see AI source badges; preferences and pending
-- reviews remain account-private. Only the Edge function may call this after
-- checking the caller's current Firestore group membership.
begin;
create index if not exists sp_ai_group_activity_created
 on sharepenny_mcp_private.ai_beta_events(group_id,created_at desc);
create or replace function public.sp_ai_group_events(p_group_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if p_group_id is null or p_group_id='personal' or p_group_id !~ '^[A-Za-z0-9_-]{1,128}$' then
  raise exception 'Choose a shared group';
 end if;
 return coalesce((select jsonb_agg(to_jsonb(e)) from (
  select uid,operation,expense_id,action,attribution,confirmed,confirmed_at,created_at
  from sharepenny_mcp_private.ai_beta_events
  where group_id=p_group_id order by created_at desc limit 5000
 ) e),'[]'::jsonb);
end $$;
revoke all on function public.sp_ai_group_events(text) from public,anon,authenticated;
grant execute on function public.sp_ai_group_events(text) to service_role;
commit;
