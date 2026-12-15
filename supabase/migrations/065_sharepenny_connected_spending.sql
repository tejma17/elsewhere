-- Isolated owner-beta connection storage. No ledger, Auth, rules or existing
-- MCP table changes. All values are encrypted by the Edge Function.
begin;
create schema if not exists sharepenny_spending_private;
revoke all on schema sharepenny_spending_private from public,anon,authenticated;
create table if not exists sharepenny_spending_private.records(
 key text primary key check(length(key)=43), cipher text not null default '',
 revision bigint not null default 0, expires_at timestamptz,
 lease uuid, lease_until timestamptz, updated_at timestamptz not null default now()
);
alter table sharepenny_spending_private.records enable row level security;
revoke all on sharepenny_spending_private.records from public,anon,authenticated;
create or replace function public.sp_connected_spending_store(p_action text,p_key text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare r sharepenny_spending_private.records; lease_id uuid;
begin
 if p_key is null or p_key!~'^[A-Za-z0-9_-]{43}$' then raise exception 'Invalid storage key';end if;
 if p_action='get' then
  select * into r from sharepenny_spending_private.records where key=p_key and (expires_at is null or expires_at>now());
  return case when r.key is null or r.cipher='' then null else jsonb_build_object('cipher',r.cipher,'revision',r.revision) end;
 elsif p_action='take' then
  delete from sharepenny_spending_private.records where key=p_key and expires_at>now() returning * into r;
  return case when r.key is null then null else jsonb_build_object('cipher',r.cipher,'revision',r.revision) end;
 elsif p_action='lock' then
  lease_id:=gen_random_uuid();
  insert into sharepenny_spending_private.records(key,lease,lease_until) values(p_key,lease_id,now()+interval '170 seconds')
   on conflict(key) do update set lease=excluded.lease,lease_until=excluded.lease_until where sharepenny_spending_private.records.lease_until is null or sharepenny_spending_private.records.lease_until<now()
   returning * into r;
  return case when r.key is null then null else jsonb_build_object('lease',lease_id) end;
 elsif p_action='unlock' then
  update sharepenny_spending_private.records set lease=null,lease_until=null where key=p_key and lease=(p_data->>'lease')::uuid;return '{}';
 elsif p_action='put' then
  if jsonb_typeof(p_data->'cipher') is distinct from 'string' or length(p_data->>'cipher')>12000000 then raise exception 'Invalid encrypted record';end if;
  if coalesce((p_data->>'revision')::bigint,0)=0 then
   insert into sharepenny_spending_private.records(key) values(p_key) on conflict do nothing;
  end if;
  update sharepenny_spending_private.records set cipher=p_data->>'cipher',revision=revision+1,
   expires_at=case when p_data->>'expiresAt' is null then null else (p_data->>'expiresAt')::timestamptz end,updated_at=now()
   where key=p_key and revision=(p_data->>'revision')::bigint
    and (lease_until is null or lease_until<now() or lease=(p_data->>'lease')::uuid)
   returning * into r;
  if r.key is null then raise exception 'Connection changed. Try again.';end if;
  return jsonb_build_object('revision',r.revision);
 end if;
 raise exception 'Unsupported connection storage action';
end $$;
revoke all on function public.sp_connected_spending_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_connected_spending_store(text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
