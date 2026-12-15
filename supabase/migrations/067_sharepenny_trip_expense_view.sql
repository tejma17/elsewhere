begin;

create table elsewhere_private.sharepenny_trip_expense_views (
  trip_id uuid primary key references public.trips on delete cascade,
  finance_epoch integer not null,
  approved_by uuid not null references public.profiles on delete cascade
);
alter table elsewhere_private.sharepenny_trip_expense_views enable row level security;
revoke all on elsewhere_private.sharepenny_trip_expense_views from public, anon, authenticated;

-- The Edge Function checks the caller's SharePenny group admin role before
-- writing. The database binds the grant to one trip membership and link epoch.
create function public.ew_sharepenny_trip_expense_view(
  p_trip uuid, p_actor uuid, p_enabled boolean default null, p_finance_epoch integer default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t public.trips;
  approver uuid;
begin
  if p_enabled is null then
    select * into t from public.trips where id = p_trip and deleted_at is null;
  else
    select * into t from public.trips where id = p_trip and deleted_at is null for update;
  end if;

  if t.id is null or not exists (
    select 1 from public.participants where trip_id = p_trip and user_id = p_actor and active
  ) then
    raise exception 'Join the trip to view its shared expenses.' using errcode = '42501';
  end if;
  if t.expense_provider <> 'sharepenny' or t.sharepenny_group_id is null or
     (p_enabled is not null and t.finance_epoch is distinct from p_finance_epoch) then
    raise exception 'The expense connection changed. Open Expenses again.' using errcode = '40001';
  end if;

  if p_enabled is true then
    insert into elsewhere_private.sharepenny_trip_expense_views (trip_id, finance_epoch, approved_by)
    values (t.id, t.finance_epoch, p_actor)
    on conflict (trip_id) do update set finance_epoch = excluded.finance_epoch, approved_by = excluded.approved_by;
  elsif p_enabled is false then
    delete from elsewhere_private.sharepenny_trip_expense_views where trip_id = t.id;
  end if;

  select v.approved_by into approver
    from elsewhere_private.sharepenny_trip_expense_views v
    join public.participants p on p.trip_id = v.trip_id and p.user_id = v.approved_by and p.active
    where v.trip_id = t.id and v.finance_epoch = t.finance_epoch;
  return jsonb_build_object('group_id', t.sharepenny_group_id, 'finance_epoch', t.finance_epoch, 'approved_by', approver);
end;
$$;

revoke all on function public.ew_sharepenny_trip_expense_view(uuid, uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.ew_sharepenny_trip_expense_view(uuid, uuid, boolean, integer) to service_role;
notify pgrst, 'reload schema';
commit;
