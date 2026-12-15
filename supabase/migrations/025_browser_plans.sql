-- Save a browser-only plan atomically after Google sign-in. No files or ledger
-- records are accepted. A private per-user receipt makes timeout retries safe.
begin;
create table if not exists elsewhere_private.browser_plan_imports (
  user_id uuid not null references public.profiles,
  operation_id uuid not null,
  fingerprint bytea not null,
  trip_id uuid not null references public.trips,
  primary key(user_id,operation_id)
);
revoke all on elsewhere_private.browser_plan_imports from public,anon,authenticated;

create or replace function public.ew_import_browser_plan(p_operation uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare t uuid; fingerprint bytea; receipt elsewhere_private.browser_plan_imports;
  item jsonb; places jsonb:='{}'; entries jsonb:='{}'; id uuid; mapped uuid; current_version integer;
begin
  if auth.uid() is null then raise exception 'Sign in to save this browser plan.' using errcode='42501'; end if;
  if p_operation is null or jsonb_typeof(p_data) is distinct from 'object'
    or jsonb_typeof(p_data->'trip') is distinct from 'object'
    or jsonb_typeof(p_data->'places') is distinct from 'array'
    or jsonb_typeof(p_data->'entries') is distinct from 'array'
    or jsonb_typeof(p_data->'transports') is distinct from 'array'
    or jsonb_typeof(p_data->'days') is distinct from 'array'
    or p_data ?| array['documents','expenses','settlements']
    or octet_length(p_data::text)>4000000 then
    raise exception 'Review this browser plan before saving it to your account.';
  end if;
  if jsonb_array_length(p_data->'places')>500 or jsonb_array_length(p_data->'entries')>1000
    or jsonb_array_length(p_data->'transports')>500 or jsonb_array_length(p_data->'days')>1000 then
    raise exception 'This browser plan is too large. Export it and split it into smaller trips.';
  end if;
  fingerprint:=sha256(convert_to(p_data::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_operation::text,0));
  select * into receipt from elsewhere_private.browser_plan_imports where user_id=auth.uid() and operation_id=p_operation;
  if found then
    if receipt.fingerprint<>fingerprint then raise exception 'This save request changed. Refresh and review your browser plan.' using errcode='40001'; end if;
    return receipt.trip_id;
  end if;
  -- Preserve any previously resolved pins even when the saved map is off.
  -- Existing place validation only accepts pins while a map is enabled.
  t:=public.ew_save_trip_design((p_data->'trip')||jsonb_build_object('archived',false,'maps_enabled',true));
  for item in select value from jsonb_array_elements(p_data->'days') loop
    perform public.ew_check_timezone(item->>'timezone');
    insert into public.days(trip_id,date,timezone,notes)
      values(t,(item->>'date')::date,item->>'timezone',coalesce(item->>'notes',''))
      on conflict(trip_id,date) do update set timezone=excluded.timezone,notes=excluded.notes;
  end loop;
  for item in select value from jsonb_array_elements(p_data->'places') loop
    if nullif(item->>'id','') is null or places ? (item->>'id') then raise exception 'Review duplicate or missing places in this browser plan.'; end if;
    id:=public.ew_save_place(t,item);
    places:=places||jsonb_build_object(item->>'id',id);
  end loop;
  for item in select value from jsonb_array_elements(p_data->'entries') loop
    mapped:=(places->>(item->>'place_id'))::uuid;
    if mapped is null or nullif(item->>'id','') is null or entries ? (item->>'id') then raise exception 'Review the visits in this browser plan.'; end if;
    if coalesce(item->>'departure_timezone','')<>'' then perform public.ew_check_timezone(item->>'departure_timezone'); end if;
    if coalesce(item->>'arrival_timezone','')<>'' then perform public.ew_check_timezone(item->>'arrival_timezone'); end if;
    -- Dates outside an edited trip calendar are intentionally retained, just
    -- as they are when a signed-in participant changes the trip's dates.
    insert into public.entries(trip_id,place_id,date,time,duration,notes,arrival_date,arrival_time,departure_timezone,arrival_timezone,visited,position)
      values(t,mapped,nullif(item->>'date','')::date,nullif(item->>'time','')::time,nullif(item->>'duration','')::integer,
        coalesce(item->>'notes',''),nullif(item->>'arrival_date','')::date,nullif(item->>'arrival_time','')::time,
        coalesce(item->>'departure_timezone',''),coalesce(item->>'arrival_timezone',''),coalesce((item->>'visited')::boolean,false),coalesce((item->>'position')::integer,0)) returning public.entries.id into id;
    entries:=entries||jsonb_build_object(item->>'id',id);
  end loop;
  for item in select value from jsonb_array_elements(p_data->'transports') loop
    if not (entries ? (item->>'from_entry_id')) or not (entries ? (item->>'to_entry_id')) then raise exception 'Review the transport connections in this browser plan.'; end if;
    perform public.ew_save_transport(t,item||jsonb_build_object('from_entry_id',entries->>(item->>'from_entry_id'),'to_entry_id',entries->>(item->>'to_entry_id')));
  end loop;
  if jsonb_typeof(p_data->'trip'->'destination_profile')='object' then
    select version into current_version from public.trips where public.trips.id=t;
    perform public.ew_save_trip_context(t,current_version,jsonb_build_object('destination_profile',p_data->'trip'->'destination_profile','planning_brief',coalesce(p_data->'trip'->'planning_brief','{}')));
  end if;
  update public.trips set maps_enabled=coalesce((p_data->'trip'->>'maps_enabled')::boolean,false),
    archived=coalesce((p_data->'trip'->>'archived')::boolean,false),version=version+1 where public.trips.id=t;
  insert into elsewhere_private.browser_plan_imports values(auth.uid(),p_operation,fingerprint,t);
  return t;
end $$;
revoke all on function public.ew_import_browser_plan(uuid,jsonb) from public,anon;
grant execute on function public.ew_import_browser_plan(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
