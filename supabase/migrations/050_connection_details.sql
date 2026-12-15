-- Private authorisation timestamps and coarse device labels for connections.
begin;
create table elsewhere_private.connection_devices (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check(kind in ('ai','sharepenny')),
  client_id text not null,
  connected_at timestamptz not null,
  device text not null check(device in ('Mac','Windows','Android','iPhone','iPad','Linux','Device not recorded')),
  primary key(user_id,kind,client_id)
);
revoke all on elsewhere_private.connection_devices from public,anon,authenticated;

-- AI connections use the same private Account inbox and optional email category
-- as Drive/SharePenny. Token refreshes and unchanged grants are silent.
create or replace function elsewhere_private.ew_activity_email_major(p_type text) returns boolean
language sql immutable set search_path='' as $$
  select p_type=any(array['joined','left','removed','guest_joined','uploaded','expense_added','expense_updated','expense_removed','expense_restored','settlement_recorded','settlement_updated','settlement_reversed','settlement_restored','trip_updated','trip_archived','trip_restored','trip_content_reset','role_updated','invitation_updated','profile_updated','drive_connected','drive_disconnected','sharepenny_connected','sharepenny_disconnected','ai_connected','ai_disconnected']);
$$;
create function elsewhere_private.ew_ai_connection_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare person uuid; app_id uuid; app_name text; typ text; title text;
begin
  if tg_op='UPDATE' and (new.revoked_at is null)=(old.revoked_at is null) then return new;end if;
  if tg_op='INSERT' and new.revoked_at is not null then return new;end if;
  if tg_op='DELETE' and old.revoked_at is not null then return old;end if;
  if tg_op='DELETE' then person:=old.user_id;app_id:=old.client_id;typ:='ai_disconnected';
  else person:=new.user_id;app_id:=new.client_id;typ:=case when new.revoked_at is null then 'ai_connected' else 'ai_disconnected' end;end if;
  if typ='ai_disconnected' then delete from elsewhere_private.connection_devices where user_id=person and kind='ai' and client_id=app_id::text;end if;
  if not exists(select 1 from public.profiles where id=person) then return coalesce(new,old);end if;
  select left(coalesce(nullif(client_name,''),'AI app'),80) into app_name from auth.oauth_clients where id=app_id;
  app_name:=case when app_name~*'chatgpt|openai' then 'ChatGPT' when app_name~*'claude|anthropic' then 'Claude' when app_name~*'gemini|google' then 'Gemini' else coalesce(app_name,'AI app') end;
  title:=app_name||case when typ='ai_connected' then ' connected' else ' disconnected' end;
  insert into public.activity_notifications(recipient_id,category,event_type,event_key,actor_id,title,body,trip_name)
    values(person,'account',typ,txid_current()::text||':account:'||typ||':'||app_id::text,person,title,title||' for your elsewhere account.','Your account')
    on conflict(recipient_id,event_key) do nothing;
  return coalesce(new,old);
end $$;
revoke all on function elsewhere_private.ew_ai_connection_activity() from public,anon,authenticated;
create trigger ew_ai_connection_activity after insert or update or delete on auth.oauth_consents
  for each row execute function elsewhere_private.ew_ai_connection_activity();

-- Verify ownership against Auth / the private SharePenny connection. Never
-- accept caller-supplied timestamps, user IDs, client IDs or credentials.
create function public.ew_connection_details(p_authorization text default null,p_sharepenny boolean default false,p_device text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); connection_id text; stamp timestamptz; connection_kind text;
begin
  if owner_id is null then raise exception 'Sign in to view your connections.' using errcode='42501';end if;
  if p_authorization is not null or p_sharepenny then
    if nullif(auth.jwt()->>'client_id','') is not null then raise exception 'Open Connections in elsewhere to complete this step.' using errcode='42501';end if;
    if p_device is null or p_device not in ('Mac','Windows','Android','iPhone','iPad','Linux','Device not recorded') then raise exception 'Choose a supported device type.';end if;
    if p_sharepenny and p_authorization is not null then raise exception 'Complete one connection at a time.';end if;
    if p_sharepenny then
      select connected_at into stamp from elsewhere_private.sharepenny_accounts where user_id=owner_id and token_cipher is not null;
      connection_kind:='sharepenny';connection_id:='sharepenny';
    else
      if length(p_authorization)>200 then raise exception 'Reopen the connection from your AI app.';end if;
      select c.client_id::text,c.granted_at into connection_id,stamp
        from auth.oauth_authorizations a join auth.oauth_consents c on c.client_id=a.client_id and c.user_id=a.user_id
        where a.authorization_id=p_authorization and a.user_id=owner_id and a.status='approved' and c.revoked_at is null;
      connection_kind:='ai';
    end if;
    if stamp is null then raise exception 'Complete the connection before saving its device.' using errcode='42501';end if;
    insert into elsewhere_private.connection_devices(user_id,kind,client_id,connected_at,device)
      values(owner_id,connection_kind,connection_id,stamp,p_device)
      on conflict(user_id,kind,client_id) do update set connected_at=excluded.connected_at,device=excluded.device;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('kind',d.kind,'client_id',d.client_id,'connected_at',d.connected_at,'device',d.device))
    from elsewhere_private.connection_devices d where d.user_id=owner_id and (
      (d.kind='ai' and exists(select 1 from auth.oauth_consents c where c.user_id=owner_id and c.client_id::text=d.client_id and c.revoked_at is null and c.granted_at=d.connected_at))
      or (d.kind='sharepenny' and exists(select 1 from elsewhere_private.sharepenny_accounts a where a.user_id=owner_id and a.token_cipher is not null and a.connected_at=d.connected_at))
    )),'[]'::jsonb);
end $$;
revoke all on function public.ew_connection_details(text,boolean,text) from public,anon,authenticated;
grant execute on function public.ew_connection_details(text,boolean,text) to authenticated;
notify pgrst,'reload schema';
commit;
