-- Separate OAuth state for Sharepenny. No Elsewhere user or financial table changes.
begin;
create schema if not exists sharepenny_mcp_private;
revoke all on schema sharepenny_mcp_private from public, anon, authenticated;
create table if not exists sharepenny_mcp_private.records (
  kind text not null check(kind in ('client','request','connection','code','access','refresh','rate','link')),
  key text not null,
  value jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key(kind,key)
);
create index if not exists sp_mcp_expiry on sharepenny_mcp_private.records(expires_at);
create index if not exists sp_mcp_owner on sharepenny_mcp_private.records((value->>'uid')) where kind='connection';
alter table sharepenny_mcp_private.records enable row level security;
revoke all on sharepenny_mcp_private.records from public, anon, authenticated;

create or replace function public.sp_mcp_store(p_action text,p_kind text default '',p_key text default '',p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare r sharepenny_mcp_private.records; c sharepenny_mcp_private.records; n integer; v jsonb; cid text;
begin
  if p_action='get' then
    select * into r from sharepenny_mcp_private.records where kind=p_kind and key=p_key and expires_at>now();
    return case when r.key is null then null else r.value||jsonb_build_object('id',r.key,'created_at',r.created_at,'expires_at',r.expires_at) end;
  elsif p_action='put' then
    delete from sharepenny_mcp_private.records where expires_at<now();
    insert into sharepenny_mcp_private.records(kind,key,value,expires_at) values(p_kind,p_key,p_data->'value',(p_data->>'expires_at')::timestamptz);
    return '{}';
  elsif p_action='save_link' then
    insert into sharepenny_mcp_private.records(kind,key,value,expires_at) values('link',p_key,p_data,now()+interval '365 days') on conflict(kind,key) do update set value=excluded.value,expires_at=excluded.expires_at;return '{}';
  elsif p_action='throttle' then
    delete from sharepenny_mcp_private.records where kind='rate' and expires_at<now();
    perform pg_advisory_xact_lock(hashtextextended('sp-mcp-rate:'||p_key,0));
    select coalesce((value->>'count')::integer,0) into n from sharepenny_mcp_private.records where kind='rate' and key=p_key and expires_at>now();
    n:=coalesce(n,0)+1;
    insert into sharepenny_mcp_private.records(kind,key,value,expires_at) values('rate',p_key,jsonb_build_object('count',n),now()+interval '2 minutes')
      on conflict(kind,key) do update set value=excluded.value,expires_at=excluded.expires_at;
    return jsonb_build_object('allowed',n<=least(greatest((p_data->>'limit')::integer,1),10000));
  elsif p_action='deny' then
    select * into r from sharepenny_mcp_private.records where kind='request' and key=p_key and expires_at>now() for update;
    if r.key is null or coalesce((r.value->>'used')::boolean,false) then return null; end if;
    update sharepenny_mcp_private.records set value=value||'{"used":true}'::jsonb where kind='request' and key=p_key;return r.value;
  elsif p_action='approve' then
    select * into r from sharepenny_mcp_private.records where kind='request' and key=p_key and expires_at>now() for update;
    if r.key is null or coalesce((r.value->>'used')::boolean,false) then return jsonb_build_object('error','invalid_request'); end if;
    if not ((p_data->'scope') <@ (r.value->'scope')) then return jsonb_build_object('error','invalid_scope'); end if;
    update sharepenny_mcp_private.records set value=value||'{"used":true}'::jsonb where kind='request' and key=p_key;
    cid:=p_data->>'connection';
    v:=jsonb_build_object('uid',p_data->>'uid','client_id',r.value->>'client_id','client_name',r.value->>'client_name','scope',p_data->'scope','cipher',p_data->>'cipher','revoked',false);
    insert into sharepenny_mcp_private.records(kind,key,value,expires_at) values('connection',cid,v,now()+interval '90 days');
    insert into sharepenny_mcp_private.records(kind,key,value,expires_at) values('code',p_data->>'code_hash',r.value||jsonb_build_object('connection',cid,'scope',p_data->'scope'),now()+interval '2 minutes');
    update sharepenny_mcp_private.records set expires_at=now()+interval '365 days' where kind='client' and key=r.value->>'client_id';
    return jsonb_build_object('redirect_uri',r.value->>'redirect_uri','state',r.value->>'state');
  elsif p_action='exchange' then
    if p_kind not in ('code','refresh') then return jsonb_build_object('error','invalid_grant'); end if;
    select * into r from sharepenny_mcp_private.records where kind=p_kind and key=p_key and expires_at>now() for update;
    if r.key is null or r.value->>'client_id' is distinct from p_data->>'client_id' or r.value->>'resource' is distinct from p_data->>'resource'
      or (p_kind='code' and (r.value->>'redirect_uri' is distinct from p_data->>'redirect_uri' or r.value->>'challenge' is distinct from p_data->>'challenge')) then
      return jsonb_build_object('error','invalid_grant');
    end if;
    cid:=r.value->>'connection';
    select * into c from sharepenny_mcp_private.records where kind='connection' and key=cid and expires_at>now() for update;
    if c.key is null or (c.value->>'revoked')::boolean then return jsonb_build_object('error','invalid_grant'); end if;
    if coalesce((r.value->>'used')::boolean,false) then
      update sharepenny_mcp_private.records set value=value||'{"revoked":true}'::jsonb where kind='connection' and key=cid;
      return jsonb_build_object('error','invalid_grant');
    end if;
    update sharepenny_mcp_private.records set value=value||'{"used":true}'::jsonb where kind=p_kind and key=p_key;
    v:=jsonb_build_object('connection',cid,'client_id',r.value->>'client_id','resource',r.value->>'resource','scope',r.value->'scope');
    insert into sharepenny_mcp_private.records(kind,key,value,expires_at) values('access',p_data->>'access_hash',v,now()+interval '15 minutes'),('refresh',p_data->>'refresh_hash',v,least(c.expires_at,now()+interval '30 days'));
    return jsonb_build_object('scope',v->'scope');
  elsif p_action='authenticate' then
    select * into r from sharepenny_mcp_private.records where kind='access' and key=p_key and expires_at>now();
    select * into c from sharepenny_mcp_private.records where kind='connection' and key=r.value->>'connection' and expires_at>now();
    if r.key is null or c.key is null or (c.value->>'revoked')::boolean then return null; end if;
    return c.value||jsonb_build_object('id',c.key,'resource',r.value->>'resource','scope',r.value->'scope');
  elsif p_action='connections' then
    return coalesce((select jsonb_agg(jsonb_build_object('id',key,'name',value->>'client_name','scope',value->'scope','created_at',created_at,'expires_at',expires_at)) from sharepenny_mcp_private.records where kind='connection' and value->>'uid'=p_key and not (value->>'revoked')::boolean and expires_at>now()),'[]'::jsonb);
  elsif p_action='revoke' then
    update sharepenny_mcp_private.records set value=value||'{"revoked":true}'::jsonb where kind='connection' and key=p_key and value->>'uid'=p_data->>'uid';
    return '{}';
  elsif p_action='revoke_token' then
    select * into r from sharepenny_mcp_private.records where kind in ('access','refresh') and key=p_key and value->>'client_id'=p_data->>'client_id';
    update sharepenny_mcp_private.records set value=value||'{"revoked":true}'::jsonb where kind='connection' and key=r.value->>'connection';return '{}';
  elsif p_action='rotate_firebase' then
    update sharepenny_mcp_private.records set value=value||jsonb_build_object('cipher',p_data->>'cipher') where kind='connection' and key=p_key and value->>'cipher'=p_data->>'previous' and not (value->>'revoked')::boolean;return '{}';
  end if;
  raise exception 'Unsupported Sharepenny connector storage action';
end $$;
revoke all on function public.sp_mcp_store(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_mcp_store(text,text,text,jsonb) to service_role;
commit;
