begin;
alter table public.trips add column expense_simplify boolean not null default true;
create function public.ew_expense_preferences(p_trip uuid,p_simplify boolean,p_version integer)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_require_admin(p_trip);
  update public.trips set expense_simplify=p_simplify,version=version+1 where id=p_trip and version=p_version and deleted_at is null and expense_provider='elsewhere';
  if not found then raise exception 'The trip changed. Reopen expense settings and try again.' using errcode='40001';end if;
end $$;
revoke all on function public.ew_expense_preferences(uuid,boolean,integer) from public,anon;
grant execute on function public.ew_expense_preferences(uuid,boolean,integer) to authenticated;
create or replace function public.ew_snapshot(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; t public.trips;
begin
  result:=public.ew_snapshot_before_sharepenny(p_trip);
  select * into t from public.trips where id=p_trip;
  result:=jsonb_set(result,'{trip}',result->'trip'||jsonb_build_object('expense_provider',t.expense_provider,'sharepenny_group_id',t.sharepenny_group_id,'sharepenny_linked_by',t.sharepenny_linked_by,'expense_simplify',t.expense_simplify));
  if t.expense_provider='sharepenny' then result:=result||jsonb_build_object('expenses','[]'::jsonb,'settlements','[]'::jsonb,'history','[]'::jsonb);end if;
  return result;
end $$;
notify pgrst,'reload schema';
commit;
