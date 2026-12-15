-- Explicit trip-admin unlink. The source ledger, people and balances remain in SharePenny.
begin;
create table if not exists elsewhere_private.sharepenny_recoveries (
  operation_id uuid primary key, trip_id uuid not null references public.trips on delete cascade,
  actor_id uuid not null references public.profiles, group_id text not null,
  reason text not null constraint sharepenny_recoveries_reason_check check(reason in ('deleted','missing','manual')),
  transaction_id bigint not null, created_at timestamptz not null default now()
);
revoke all on elsewhere_private.sharepenny_recoveries from public,anon,authenticated;
create or replace function elsewhere_private.ew_sharepenny_immutable() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.expense_provider='sharepenny' and (new.expense_provider<>old.expense_provider or new.sharepenny_group_id is distinct from old.sharepenny_group_id or new.sharepenny_linked_by is distinct from old.sharepenny_linked_by) then
    if not (new.expense_provider='elsewhere' and new.sharepenny_group_id is null and new.sharepenny_linked_by is null and exists(
      select 1 from elsewhere_private.sharepenny_recoveries where trip_id=old.id and group_id=old.sharepenny_group_id and transaction_id=txid_current()
    )) then raise exception 'Use Expense settings to review and confirm unlinking this SharePenny group.';end if;
  end if;
  return new;
end $$;
revoke all on function elsewhere_private.ew_sharepenny_immutable() from public,anon,authenticated;
alter table elsewhere_private.sharepenny_recoveries drop constraint sharepenny_recoveries_reason_check;
alter table elsewhere_private.sharepenny_recoveries add constraint sharepenny_recoveries_reason_check check(reason in ('deleted','missing','manual'));
create function public.ew_unlink_sharepenny_group(p_actor uuid,p_trip uuid,p_group text,p_version integer,p_operation uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.trips; prior elsewhere_private.sharepenny_recoveries; stamp timestamptz:=clock_timestamp();
begin
  select * into t from public.trips where id=p_trip and deleted_at is null for update;
  if not found or not exists(select 1 from public.participants where trip_id=p_trip and user_id=p_actor and active and role='admin') then raise exception 'Only trip admins can unlink the expense group.' using errcode='42501';end if;
  if p_operation is null or p_group is null then raise exception 'Review the current expense group before unlinking.';end if;
  select * into prior from elsewhere_private.sharepenny_recoveries where operation_id=p_operation;
  if found then
    if prior.trip_id<>p_trip or prior.actor_id<>p_actor or prior.group_id<>p_group or prior.reason<>'manual' then raise exception 'This unlink request changed. Review it again.' using errcode='40001';end if;
    return jsonb_build_object('unlinked',true);
  end if;
  if t.expense_provider<>'sharepenny' or t.sharepenny_group_id is distinct from p_group or t.version is distinct from p_version then raise exception 'The expense connection changed. Refresh and review it again.' using errcode='40001';end if;
  insert into elsewhere_private.sharepenny_recoveries values(p_operation,p_trip,p_actor,p_group,'manual',txid_current(),stamp);
  update public.expenses set deleted=true,reset_at=stamp,version=version+1 where trip_id=p_trip and not deleted;
  update public.settlements set deleted=true,reset_at=stamp,version=version+1 where trip_id=p_trip and not deleted;
  update public.trips set expense_provider='elsewhere',sharepenny_group_id=null,sharepenny_linked_by=null,finance_epoch=finance_epoch+1,version=version+1 where id=p_trip;
  if to_regclass('elsewhere_private.sharepenny_departures') is not null then execute 'delete from elsewhere_private.sharepenny_departures where trip_id=$1' using p_trip;end if;
  insert into public.change_log(trip_id,actor_id,entity,entity_id,before_data,after_data) values(p_trip,p_actor,'expense_provider',p_trip,jsonb_build_object('provider','sharepenny','group_id',p_group),jsonb_build_object('provider','elsewhere','reason','unlinked'));
  return jsonb_build_object('unlinked',true);
end $$;
revoke all on function public.ew_unlink_sharepenny_group(uuid,uuid,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.ew_unlink_sharepenny_group(uuid,uuid,text,integer,uuid) to service_role;
notify pgrst,'reload schema';
commit;
