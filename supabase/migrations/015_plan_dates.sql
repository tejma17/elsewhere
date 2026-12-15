-- Calendar changes and reviewed plan records succeed or fail together.
-- Existing dated visits remain intact and are shown as Extra dates if needed.
begin;
create function public.ew_commit_plan_v3(p_trip uuid,p_rows jsonb,p_transports jsonb default '[]'::jsonb,p_dates jsonb default null)
returns void language plpgsql security definer set search_path='' as $$
declare t public.trips; first_day date; last_day date;
begin
  perform public.ew_require_member(p_trip);
  select * into t from public.trips where id=p_trip for update;
  if p_dates is not null and p_dates<>'null'::jsonb then
    if jsonb_typeof(p_dates) is distinct from 'object' or coalesce(p_dates->>'start_date','') !~ '^\d{4}-\d{2}-\d{2}$'
      or coalesce(p_dates->>'end_date','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Provide actual YYYY-MM-DD trip dates'; end if;
    if t.version is distinct from (p_dates->>'version')::integer then raise exception 'Trip settings changed. Reload and review the import dates.' using errcode='40001'; end if;
    first_day:=(p_dates->>'start_date')::date; last_day:=(p_dates->>'end_date')::date;
    if last_day<first_day or last_day-first_day>365 then raise exception 'A trip can cover up to 366 calendar days'; end if;
    update public.trips set start_date=first_day,end_date=last_day,version=version+1 where id=p_trip;
    insert into public.days(trip_id,date,timezone)
      select p_trip,d::date,t.timezone from generate_series(first_day,last_day,interval '1 day') d on conflict do nothing;
  end if;
  perform public.ew_commit_plan_v2(p_trip,p_rows,p_transports);
end $$;
revoke all on function public.ew_commit_plan_v3(uuid,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.ew_commit_plan_v3(uuid,jsonb,jsonb,jsonb) to authenticated;
commit;
