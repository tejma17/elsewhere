-- Trip membership and source-expense membership are independent. No source
-- amounts/people are deleted, copied or merged by departure or link recovery.
begin;
create table elsewhere_private.removed_trip_invites (
  trip_id uuid not null references public.trips on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  digest bytea not null, primary key(trip_id,user_id)
);
insert into elsewhere_private.removed_trip_invites
  select p.trip_id,p.user_id,i.digest from public.participants p join elsewhere_private.invites i on i.trip_id=p.trip_id where p.removed_at is not null;
create table elsewhere_private.sharepenny_departures (
  trip_id uuid not null references public.trips on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  group_id text not null, trip_version integer not null, member_version integer not null,
  source_revision text not null, expires_at timestamptz not null,
  primary key(trip_id,user_id)
);
create table elsewhere_private.sharepenny_recoveries (
  operation_id uuid primary key, trip_id uuid not null references public.trips on delete cascade,
  actor_id uuid not null references public.profiles, group_id text not null,
  reason text not null check(reason in ('deleted','missing')), transaction_id bigint not null,
  created_at timestamptz not null default now()
);
revoke all on elsewhere_private.removed_trip_invites,elsewhere_private.sharepenny_departures,elsewhere_private.sharepenny_recoveries from public,anon,authenticated;

create or replace function elsewhere_private.ew_participant_roles() returns trigger language plpgsql security definer set search_path='' as $$
declare fresh_invite boolean:=false;
begin
  perform 1 from public.trips where id=new.trip_id for update;
  if tg_op='INSERT' then
    if not exists(select 1 from public.participants where trip_id=new.trip_id) and new.user_id=auth.uid() then new.role:='admin';
    elsif new.role<>'user' then perform public.ew_require_admin(new.trip_id);end if;
    return new;
  end if;
  if new.trip_id<>old.trip_id or new.user_id<>old.user_id then raise exception 'Participant identity cannot be changed.';end if;
  if exists(select 1 from public.trips where id=new.trip_id and deleted_at is not null) then return new;end if;
  if new.active and not old.active and new.user_id=auth.uid() and old.removed_at is not null then
    fresh_invite:=exists(select 1 from elsewhere_private.invites i join elsewhere_private.removed_trip_invites r on r.trip_id=i.trip_id
      where i.trip_id=new.trip_id and r.user_id=new.user_id and i.enabled and i.digest<>r.digest);
    if not fresh_invite then raise exception 'This invitation predates your removal. Ask a trip admin for a newly generated code or approval.' using errcode='42501';end if;
  end if;
  if not fresh_invite and (new.role is distinct from old.role or new.removed_at is distinct from old.removed_at or (new.active is distinct from old.active and new.user_id<>auth.uid())) then
    perform public.ew_require_admin(new.trip_id);
  end if;
  if new.removed_at is distinct from old.removed_at and new.removed_at is not null then
    insert into elsewhere_private.removed_trip_invites select new.trip_id,new.user_id,digest from elsewhere_private.invites where trip_id=new.trip_id
      on conflict(trip_id,user_id) do update set digest=excluded.digest;
  end if;
  if new.active and not old.active then
    if old.removed_at is not null and not fresh_invite then perform public.ew_require_admin(new.trip_id);end if;
    new.removed_at:=null;new.role:='user';
    delete from elsewhere_private.removed_trip_invites where trip_id=new.trip_id and user_id=new.user_id;
  end if;
  if old.active and old.role='admin' and (not new.active or new.role<>'admin') and not exists(
    select 1 from public.participants where trip_id=new.trip_id and active and role='admin' and user_id<>old.user_id
  ) then raise exception 'The last admin must make another participant an admin before leaving or changing their role.';end if;
  if row(new.active,new.role,new.removed_at) is distinct from row(old.active,old.role,old.removed_at) then new.version:=old.version+1;end if;
  return new;
end $$;

create or replace function public.ew_join_trip(p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare t uuid; r public.trips; u uuid:=auth.uid(); code_digest bytea;
begin
  if u is null then raise exception 'Sign in first' using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,17));
  delete from elsewhere_private.join_attempts where user_id=u and attempted_at<now()-interval '15 minutes';
  if (select count(*) from elsewhere_private.join_attempts where user_id=u)>=5 then return jsonb_build_object('error','Too many attempts. Try again in 15 minutes.');end if;
  insert into elsewhere_private.join_attempts(user_id) values(u);
  code_digest:=sha256(convert_to(upper(trim(p_code)),'UTF8'));
  select i.trip_id into t from elsewhere_private.invites i where i.digest=code_digest and i.enabled;
  select * into r from public.trips where id=t for update;
  if r.id is null or r.archived or r.deleted_at is not null or not exists(select 1 from elsewhere_private.invites i where i.trip_id=t and i.digest=code_digest and i.enabled) then
    return jsonb_build_object('error','This code is unavailable. Ask a trip admin for a current code.');end if;
  if public.ew_is_member(t) then return jsonb_build_object('status','joined','trip_id',t);end if;
  if exists(select 1 from public.participants p join elsewhere_private.removed_trip_invites x on x.trip_id=p.trip_id and x.user_id=p.user_id
    where p.trip_id=t and p.user_id=u and p.removed_at is not null and x.digest=code_digest) then
    return jsonb_build_object('error','This invitation predates your removal. Ask a trip admin for a newly generated code or approval.');end if;
  if (select count(*) from public.participants where trip_id=t and active)>=100 then return jsonb_build_object('error','This trip has reached its 100-participant limit.');end if;
  insert into public.participants(trip_id,user_id) values(t,u) on conflict(trip_id,user_id) do update set active=true;
  update public.join_requests set status='approved' where trip_id=t and user_id=u;
  return jsonb_build_object('status','joined','trip_id',t);
end $$;

-- Source verification is done by the authenticated gateway, not by browser
-- claims. The short-lived clearance is bound to the current trip/member/group.
create function public.ew_authorise_sharepenny_departure(p_actor uuid,p_trip uuid,p_group text,p_version integer,p_member_version integer,p_revision text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.trips where id=p_trip and expense_provider='sharepenny' and sharepenny_group_id=p_group and version=p_version and deleted_at is null for update;
  if not found or not exists(select 1 from public.participants where trip_id=p_trip and user_id=p_actor and active and version=p_member_version) then
    raise exception 'The trip or your membership changed. Check expenses and try leaving again.' using errcode='40001';end if;
  if p_revision is null or length(p_revision)>100 then raise exception 'Check current shared balances before leaving.';end if;
  delete from elsewhere_private.sharepenny_departures where expires_at<now();
  insert into elsewhere_private.sharepenny_departures values(p_trip,p_actor,p_group,p_version,p_member_version,p_revision,now()+interval '30 seconds')
    on conflict(trip_id,user_id) do update set group_id=excluded.group_id,trip_version=excluded.trip_version,member_version=excluded.member_version,source_revision=excluded.source_revision,expires_at=excluded.expires_at;
  return jsonb_build_object('ready',true,'expires_in',30);
end $$;

create or replace function public.ew_leave_trip(p_trip uuid) returns void language plpgsql security definer set search_path='' as $$
declare t public.trips; member public.participants; net numeric; clearance elsewhere_private.sharepenny_departures;
begin
  perform public.ew_require_member(p_trip);
  select * into t from public.trips where id=p_trip for update;
  select * into member from public.participants where trip_id=p_trip and user_id=auth.uid() and active for update;
  if member.role='admin' and not exists(select 1 from public.participants where trip_id=p_trip and active and role='admin' and user_id<>auth.uid()) then
    raise exception 'The last admin must make another participant an admin before leaving.';end if;
  if t.expense_provider='sharepenny' then
    select * into clearance from elsewhere_private.sharepenny_departures where trip_id=p_trip and user_id=auth.uid() for update;
    if not found or clearance.expires_at<now() or clearance.group_id<>t.sharepenny_group_id or clearance.trip_version<>t.version or clearance.member_version<>member.version then
      raise exception 'Check your SharePenny balances from Expenses before leaving this trip.';end if;
    delete from elsewhere_private.sharepenny_departures where trip_id=p_trip and user_id=auth.uid();
  else
    select coalesce(sum(value),0) into net from (
      select base_minor::numeric value from public.expenses where trip_id=p_trip and payer_id=auth.uid() and not deleted
      union all select -s.amount_minor::numeric from public.expense_splits s join public.expenses e on e.id=s.expense_id where e.trip_id=p_trip and s.user_id=auth.uid() and not e.deleted
      union all select amount_minor::numeric from public.settlements where trip_id=p_trip and from_id=auth.uid() and not deleted
      union all select -amount_minor::numeric from public.settlements where trip_id=p_trip and to_id=auth.uid() and not deleted
    ) amounts;
    if net<>0 then raise exception 'Settle your outstanding balance before leaving this trip. Other travellers can settle theirs later.';end if;
  end if;
  update public.participants set active=false where trip_id=p_trip and user_id=auth.uid();
  delete from elsewhere_private.checklist_push_trips where trip_id=p_trip and device_id in (select id from elsewhere_private.checklist_push_devices where user_id=auth.uid());
end $$;

create or replace function elsewhere_private.ew_sharepenny_immutable() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.expense_provider='sharepenny' and (new.expense_provider<>old.expense_provider or new.sharepenny_group_id is distinct from old.sharepenny_group_id or new.sharepenny_linked_by is distinct from old.sharepenny_linked_by) then
    if not (new.expense_provider='elsewhere' and new.sharepenny_group_id is null and new.sharepenny_linked_by is null and exists(
      select 1 from elsewhere_private.sharepenny_recoveries where trip_id=old.id and group_id=old.sharepenny_group_id and transaction_id=txid_current()
    )) then raise exception 'An active SharePenny group cannot be changed. Use recovery only for a verified deleted or missing group.';end if;
  end if;
  return new;
end $$;

create function public.ew_recover_sharepenny_group(p_actor uuid,p_trip uuid,p_group text,p_version integer,p_operation uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.trips; previous elsewhere_private.sharepenny_recoveries; stamp timestamptz:=clock_timestamp();
begin
  select * into t from public.trips where id=p_trip and deleted_at is null for update;
  if not found or not exists(select 1 from public.participants where trip_id=p_trip and user_id=p_actor and active and role='admin') then raise exception 'Only trip admins can recover a deleted expense group.' using errcode='42501';end if;
  if p_operation is null or p_group is null or p_reason is null or p_reason not in ('deleted','missing') then raise exception 'Verify the deleted group before recovering expenses.';end if;
  select * into previous from elsewhere_private.sharepenny_recoveries where operation_id=p_operation;
  if found then
    if previous.trip_id<>p_trip or previous.actor_id<>p_actor or previous.group_id<>p_group then raise exception 'This recovery request changed. Review it again.' using errcode='40001';end if;
    return jsonb_build_object('recovered',true,'trip_id',p_trip);
  end if;
  if t.expense_provider<>'sharepenny' or t.sharepenny_group_id is distinct from p_group or t.version is distinct from p_version then raise exception 'The expense connection changed. Refresh and review it again.' using errcode='40001';end if;
  insert into elsewhere_private.sharepenny_recoveries values(p_operation,p_trip,p_actor,p_group,p_reason,txid_current(),stamp);
  -- Retire the earlier, separate native ledger; never resurrect it on recovery.
  update public.expenses set deleted=true,reset_at=stamp,version=version+1 where trip_id=p_trip and not deleted;
  update public.settlements set deleted=true,reset_at=stamp,version=version+1 where trip_id=p_trip and not deleted;
  update public.trips set expense_provider='elsewhere',sharepenny_group_id=null,sharepenny_linked_by=null,finance_epoch=finance_epoch+1,version=version+1 where id=p_trip;
  delete from elsewhere_private.sharepenny_departures where trip_id=p_trip;
  insert into public.change_log(trip_id,actor_id,entity,entity_id,before_data,after_data) values(p_trip,p_actor,'expense_provider',p_trip,
    jsonb_build_object('provider','sharepenny','group_id',p_group),jsonb_build_object('provider','elsewhere','recovery_reason',p_reason));
  return jsonb_build_object('recovered',true,'trip_id',p_trip);
end $$;
revoke all on function public.ew_authorise_sharepenny_departure(uuid,uuid,text,integer,integer,text),public.ew_recover_sharepenny_group(uuid,uuid,text,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.ew_authorise_sharepenny_departure(uuid,uuid,text,integer,integer,text),public.ew_recover_sharepenny_group(uuid,uuid,text,integer,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
