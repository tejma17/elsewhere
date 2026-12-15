-- Owner-only pilot. Financial records and before/after history stay in Firestore.
-- Pending input is encrypted by the server and expires after 24 hours.
begin;
create table sharepenny_mcp_private.ai_beta_settings (
  uid text primary key, review_required boolean not null default true
);
create table sharepenny_mcp_private.ai_beta_events (
  uid text not null, operation uuid not null, group_id text not null,
  expense_id text not null, action text not null check(action in ('add','edit','delete','restore','undo')),
  attribution jsonb not null, confirmed boolean not null default false, confirmed_at timestamptz, created_at timestamptz not null default now(),
  primary key(uid,operation)
);
create index sp_ai_beta_expense on sharepenny_mcp_private.ai_beta_events(uid,group_id,expense_id,created_at);
create table sharepenny_mcp_private.ai_beta_reviews (
  uid text not null, operation uuid not null, fingerprint text not null,
  cipher text not null, state text not null default 'pending' check(state in ('pending','processing','approved','rejected','expired')),
  created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '24 hours',
  claimed_at timestamptz, primary key(uid,operation)
);
alter table sharepenny_mcp_private.ai_beta_settings enable row level security;
alter table sharepenny_mcp_private.ai_beta_events enable row level security;
alter table sharepenny_mcp_private.ai_beta_reviews enable row level security;
revoke all on sharepenny_mcp_private.ai_beta_settings,sharepenny_mcp_private.ai_beta_events,sharepenny_mcp_private.ai_beta_reviews from public,anon,authenticated;
create function public.sp_ai_beta_store(p_action text,p_uid text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare r sharepenny_mcp_private.ai_beta_reviews; result jsonb;
begin
 if p_uid is null or length(p_uid)<1 or length(p_uid)>128 then raise exception 'Invalid account';end if;
 if p_action='settings' then
  return jsonb_build_object('reviewRequired',coalesce((select review_required from sharepenny_mcp_private.ai_beta_settings where uid=p_uid),true));
 elsif p_action='settings_save' then
  if jsonb_typeof(p_data->'reviewRequired') is distinct from 'boolean' then raise exception 'Invalid preference';end if;
  insert into sharepenny_mcp_private.ai_beta_settings values(p_uid,(p_data->>'reviewRequired')::boolean)
   on conflict(uid) do update set review_required=excluded.review_required;
  return p_data;
 elsif p_action='event_prepare' then
  insert into sharepenny_mcp_private.ai_beta_events(uid,operation,group_id,expense_id,action,attribution)
   values(p_uid,(p_data->>'operation')::uuid,p_data->>'groupId',p_data->>'expenseId',p_data->>'action',p_data->'attribution') on conflict do nothing;
  select to_jsonb(e) into result from sharepenny_mcp_private.ai_beta_events e where uid=p_uid and operation=(p_data->>'operation')::uuid;
  if result->>'group_id' is distinct from p_data->>'groupId' or result->>'expense_id' is distinct from p_data->>'expenseId' then raise exception 'Operation already used';end if;
  return result;
 elsif p_action='event_confirm' then
  update sharepenny_mcp_private.ai_beta_events set confirmed=true,confirmed_at=coalesce(confirmed_at,(p_data->>'at')::timestamptz,now()) where uid=p_uid and operation=(p_data->>'operation')::uuid;
  return '{}';
 elsif p_action='event' then
  return (select to_jsonb(e) from sharepenny_mcp_private.ai_beta_events e where uid=p_uid and operation=(p_data->>'operation')::uuid);
 elsif p_action='events' then
  return coalesce((select jsonb_agg(to_jsonb(e)) from (select * from sharepenny_mcp_private.ai_beta_events where uid=p_uid and group_id=p_data->>'groupId' order by created_at desc limit 5000) e),'[]');
 elsif p_action='review_propose' then
  update sharepenny_mcp_private.ai_beta_reviews set cipher='',state=case when state in ('pending','processing') then 'expired' else state end where uid=p_uid and expires_at<now();
  if not exists(select 1 from sharepenny_mcp_private.ai_beta_reviews where uid=p_uid and operation=(p_data->>'operation')::uuid) and (select count(*) from sharepenny_mcp_private.ai_beta_reviews where uid=p_uid and state='pending')>=50 then raise exception 'Review pending changes before adding more';end if;
  insert into sharepenny_mcp_private.ai_beta_reviews(uid,operation,fingerprint,cipher) values(p_uid,(p_data->>'operation')::uuid,p_data->>'fingerprint',p_data->>'cipher') on conflict do nothing;
  select * into r from sharepenny_mcp_private.ai_beta_reviews where uid=p_uid and operation=(p_data->>'operation')::uuid;
  if r.fingerprint is distinct from p_data->>'fingerprint' then raise exception 'Operation already used for different input';end if;
  return to_jsonb(r);
 elsif p_action='review' then
  return (select to_jsonb(x)||jsonb_build_object('state',case when expires_at<=now() and state in ('pending','processing') then 'expired' else state end) from sharepenny_mcp_private.ai_beta_reviews x where uid=p_uid and operation=(p_data->>'operation')::uuid);
 elsif p_action='reviews' then
  return coalesce((select jsonb_agg(to_jsonb(x)) from (select * from sharepenny_mcp_private.ai_beta_reviews where uid=p_uid and expires_at>now() and state in ('pending','processing') order by created_at desc limit 50) x),'[]');
 elsif p_action='review_claim' then
  update sharepenny_mcp_private.ai_beta_reviews set state='processing',claimed_at=now() where uid=p_uid and operation=(p_data->>'operation')::uuid and expires_at>now() and (state='pending' or state='processing' and claimed_at<now()-interval '1 minute') returning * into r;
  return case when r.operation is null then null else to_jsonb(r) end;
 elsif p_action='review_finish' then
  if p_data->>'state' not in ('approved','rejected','pending') then raise exception 'Invalid state';end if;
  update sharepenny_mcp_private.ai_beta_reviews set state=p_data->>'state',claimed_at=null where uid=p_uid and operation=(p_data->>'operation')::uuid and expires_at>now()
   and (state='processing' or state='pending' and p_data->>'state'='rejected');
  return '{}';
 end if;
 raise exception 'Unsupported AI pilot action';
end $$;
revoke all on function public.sp_ai_beta_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_ai_beta_store(text,text,jsonb) to service_role;
select cron.schedule('sharepenny-ai-beta-cleanup','17 * * * *',$job$update sharepenny_mcp_private.ai_beta_reviews set cipher='',state=case when state in ('pending','processing') then 'expired' else state end where expires_at<now() and cipher<>'';$job$);
notify pgrst,'reload schema';
commit;
