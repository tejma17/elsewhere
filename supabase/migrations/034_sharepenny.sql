-- SharePenny owns linked ledgers. Supabase holds connection credentials and an
-- immutable group reference only; no remote amounts, splits or financial history.
begin;
alter table public.trips add column expense_provider text not null default 'elsewhere'
  check(expense_provider in ('elsewhere','sharepenny')),
  add column sharepenny_group_id text,
  add column sharepenny_linked_by uuid references public.profiles;
create unique index ew_sharepenny_one_trip on public.trips(sharepenny_group_id) where sharepenny_group_id is not null;
alter table public.trips add constraint ew_sharepenny_reference check(
  (expense_provider='elsewhere' and sharepenny_group_id is null and sharepenny_linked_by is null)
  or (expense_provider='sharepenny' and sharepenny_group_id is not null and sharepenny_group_id ~ '^[A-Za-z0-9_-]{1,128}$' and sharepenny_linked_by is not null));

create table elsewhere_private.sharepenny_accounts (
  user_id uuid primary key references auth.users on delete cascade,
  firebase_uid text not null, display_name text not null, email text not null,
  token_cipher text, connected_at timestamptz not null default now()
);
create table elsewhere_private.sharepenny_requests (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  challenge text not null, status text not null default 'pending' check(status in ('pending','approved','claimed')),
  firebase_uid text, display_name text, email text, token_cipher text,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '10 minutes'
);
revoke all on all tables in schema elsewhere_private from public,anon,authenticated;

create function public.ew_sharepenny_service(p_action text,p_actor uuid default null,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare r elsewhere_private.sharepenny_requests; a elsewhere_private.sharepenny_accounts; t public.trips; i uuid;
begin
  if p_action='start' then
    if not exists(select 1 from public.profiles where id=p_actor) then raise exception 'Sign in to elsewhere first'; end if;
    delete from elsewhere_private.sharepenny_requests where expires_at<now()-interval '1 day';
    if (select count(*) from elsewhere_private.sharepenny_requests where user_id=p_actor and created_at>now()-interval '10 minutes')>=10 then raise exception 'Please wait a few minutes before connecting again'; end if;
    if coalesce(p_data->>'challenge','') !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Reopen Connect SharePenny'; end if;
    insert into elsewhere_private.sharepenny_requests(user_id,challenge) values(p_actor,p_data->>'challenge') returning id into i;
    return jsonb_build_object('id',i);
  elsif p_action in ('approve','status','claim','request') then
    select * into r from elsewhere_private.sharepenny_requests where id=(p_data->>'id')::uuid for update;
    if r.id is null or r.expires_at<now() then raise exception 'This connection expired. Start again in elsewhere'; end if;
    if p_action='request' then return jsonb_build_object('user_id',r.user_id,'challenge',r.challenge,'status',r.status); end if;
    if p_action='approve' then
      if r.status<>'pending' or r.challenge is distinct from p_data->>'challenge' then raise exception 'Reopen Connect SharePenny'; end if;
      update elsewhere_private.sharepenny_requests set status='approved',firebase_uid=p_data->>'firebase_uid',display_name=p_data->>'display_name',email=p_data->>'email',token_cipher=p_data->>'token_cipher' where id=r.id;
      return '{}';
    end if;
    if r.user_id is distinct from p_actor then raise exception 'This connection belongs to another account' using errcode='42501'; end if;
    if p_action='status' then return jsonb_build_object('status',r.status); end if;
    if r.status<>'approved' or r.challenge is distinct from p_data->>'challenge' then raise exception 'Reopen Connect SharePenny'; end if;
    select * into a from elsewhere_private.sharepenny_accounts where user_id=p_actor for update;
    if a.firebase_uid is not null and a.firebase_uid<>r.firebase_uid and exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id where p.user_id=p_actor and t.expense_provider='sharepenny') then
      raise exception 'Reconnect the same SharePenny account used for your linked trips';
    end if;
    insert into elsewhere_private.sharepenny_accounts(user_id,firebase_uid,display_name,email,token_cipher)
      values(p_actor,r.firebase_uid,r.display_name,r.email,r.token_cipher)
      on conflict(user_id) do update set firebase_uid=excluded.firebase_uid,display_name=excluded.display_name,email=excluded.email,token_cipher=excluded.token_cipher,connected_at=now();
    update elsewhere_private.sharepenny_requests set status='claimed',token_cipher=null where id=r.id;
    return jsonb_build_object('connected',true,'display_name',r.display_name,'email',r.email);
  elsif p_action='account' then
    select * into a from elsewhere_private.sharepenny_accounts where user_id=p_actor;
    return case when a.user_id is null then '{}'::jsonb else to_jsonb(a) end;
  elsif p_action='disconnect' then
    update elsewhere_private.sharepenny_accounts set token_cipher=null where user_id=p_actor;
    return '{}';
  elsif p_action='rotate_token' then
    update elsewhere_private.sharepenny_accounts set token_cipher=p_data->>'token_cipher' where user_id=p_actor and token_cipher=p_data->>'previous';
    return '{}';
  elsif p_action='people' then
    return coalesce((select jsonb_object_agg(a.user_id,a.firebase_uid) from elsewhere_private.sharepenny_accounts a join public.participants p on p.user_id=a.user_id where p.trip_id=(p_data->>'trip_id')::uuid and p.active),'{}');
  elsif p_action='link' then
    select * into t from public.trips where id=(p_data->>'trip_id')::uuid and deleted_at is null for update;
    if t.id is null or not exists(select 1 from public.participants where trip_id=t.id and user_id=p_actor and active and role='admin') then raise exception 'Only trip admins can link SharePenny' using errcode='42501'; end if;
    if t.expense_provider='sharepenny' then
      if t.sharepenny_group_id=p_data->>'group_id' then return jsonb_build_object('linked',true); end if;
      raise exception 'This trip is permanently linked to its SharePenny group. You cannot change groups';
    end if;
    if t.version<>(p_data->>'version')::integer then raise exception 'This trip changed. Review the people and link again' using errcode='40001'; end if;
    -- Service-only finalisation after Firestore atomically reserves this trip.
    update public.trips set expense_provider='sharepenny',sharepenny_group_id=p_data->>'group_id',sharepenny_linked_by=p_actor,finance_epoch=finance_epoch+1,version=version+1 where id=t.id;
    insert into public.change_log(trip_id,actor_id,entity,entity_id,after_data) values(t.id,p_actor,'expense_provider',t.id,jsonb_build_object('provider','sharepenny','group_id',p_data->>'group_id'));
    return jsonb_build_object('linked',true);
  end if;
  raise exception 'Unsupported connection action';
end $$;
revoke all on function public.ew_sharepenny_service(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ew_sharepenny_service(text,uuid,jsonb) to service_role;

create function elsewhere_private.ew_sharepenny_immutable() returns trigger language plpgsql set search_path='' as $$
begin
  if old.expense_provider='sharepenny' and (new.expense_provider<>old.expense_provider or new.sharepenny_group_id is distinct from old.sharepenny_group_id or new.sharepenny_linked_by is distinct from old.sharepenny_linked_by) then
    raise exception 'The SharePenny group linked to this trip cannot be changed';
  end if;
  return new;
end $$;
create trigger ew_sharepenny_immutable before update on public.trips for each row execute function elsewhere_private.ew_sharepenny_immutable();

-- Direct writes, old RPCs and old offline queues cannot create a second ledger.
create function elsewhere_private.ew_sharepenny_native_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select 1 from public.trips where id=coalesce(new.trip_id,old.trip_id) and expense_provider='sharepenny') then
    -- An authorised trip reset may retire the old, separate native ledger. It
    -- cannot touch the SharePenny ledger or change any financial values.
    if tg_op='UPDATE' and new.deleted and new.reset_at is not null
      and new.reset_at is distinct from old.reset_at
      and (to_jsonb(new)-array['deleted','reset_at','version'])=(to_jsonb(old)-array['deleted','reset_at','version']) then return new; end if;
    raise exception 'This trip uses SharePenny expenses. Open Expenses while connected to continue' using errcode='42501';
  end if;
  if tg_op='DELETE' then return old; end if; return new;
end $$;
create trigger ew_sharepenny_native_guard before insert or update or delete on public.expenses for each row execute function elsewhere_private.ew_sharepenny_native_guard();
create trigger ew_sharepenny_native_guard before insert or update or delete on public.settlements for each row execute function elsewhere_private.ew_sharepenny_native_guard();

alter function public.ew_snapshot(uuid) rename to ew_snapshot_before_sharepenny;
revoke all on function public.ew_snapshot_before_sharepenny(uuid) from public,anon,authenticated;
create function public.ew_snapshot(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; t public.trips;
begin
  result:=public.ew_snapshot_before_sharepenny(p_trip);
  select * into t from public.trips where id=p_trip;
  result:=jsonb_set(result,'{trip}',result->'trip'||jsonb_build_object('expense_provider',t.expense_provider,'sharepenny_group_id',t.sharepenny_group_id,'sharepenny_linked_by',t.sharepenny_linked_by));
  if t.expense_provider='sharepenny' then result:=result||jsonb_build_object('expenses','[]'::jsonb,'settlements','[]'::jsonb,'history','[]'::jsonb); end if;
  return result;
end $$;
revoke all on function public.ew_snapshot(uuid) from public,anon;
grant execute on function public.ew_snapshot(uuid) to authenticated;

-- Financial history is fetched from SharePenny's API, never mirrored here.
alter function public.ew_finance_history(uuid,uuid) rename to ew_finance_history_before_sharepenny;
revoke all on function public.ew_finance_history_before_sharepenny(uuid,uuid) from public,anon,authenticated;
create function public.ew_finance_history(p_trip uuid,p_entity uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_require_member(p_trip);
  if exists(select 1 from public.trips where id=p_trip and expense_provider='sharepenny') then return '[]'; end if;
  return public.ew_finance_history_before_sharepenny(p_trip,p_entity);
end $$;
revoke all on function public.ew_finance_history(uuid,uuid) from public,anon;
grant execute on function public.ew_finance_history(uuid,uuid) to authenticated;
create or replace function public.ew_trip_totals() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(t.id,coalesce(e.total,'0')),'{}'::jsonb)
  from public.trips t left join (select trip_id,sum(base_minor)::text total from public.expenses where not deleted group by trip_id)e on e.trip_id=t.id
  where public.ew_is_member(t.id) and t.expense_provider='elsewhere';
$$;
revoke all on function elsewhere_private.ew_sharepenny_immutable(),elsewhere_private.ew_sharepenny_native_guard() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
