-- Destination appearance and a bounded, user-approved planning brief.
-- Shared trip data only: never credentials, identity documents or chat history.
begin;
alter table public.trips add column destination_profile jsonb not null default '{}',
  add column planning_brief jsonb not null default '{}';

create function elsewhere_private.ew_validate_trip_context(p_data jsonb) returns void
language plpgsql set search_path='' as $$
declare p jsonb; b jsonb; r jsonb; v jsonb; ids text[]:='{}';
begin
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>65000
    or not (p_data ? 'destination_profile' or p_data ? 'planning_brief')
    or exists(select 1 from jsonb_object_keys(p_data) k where k not in ('destination_profile','planning_brief')) then
    raise exception 'Review the trip style and research details before saving.';
  end if;
  if p_data ? 'destination_profile' then
    p:=p_data->'destination_profile';
    if jsonb_typeof(p) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p) k where k not in ('theme','environments','label'))
      or jsonb_typeof(p->'theme') is distinct from 'string' or p->>'theme' not in ('classic','tropical','alpine','urban','woodland','desert','countryside','heritage','winter')
      or jsonb_typeof(p->'environments') is distinct from 'array' or jsonb_array_length(p->'environments')>4
      or jsonb_typeof(p->'label') is distinct from 'string' or length(p->>'label')>100 then
      raise exception 'Choose a supported trip style.';
    end if;
    for v in select value from jsonb_array_elements(p->'environments') loop
      if jsonb_typeof(v)<>'string' or v#>>'{}' not in ('beach','island','mountain','city','forest','desert','countryside','heritage','snow','lake') then raise exception 'Choose supported destination features.'; end if;
    end loop;
  end if;
  if p_data ? 'planning_brief' then
    b:=p_data->'planning_brief';
    if jsonb_typeof(b) is distinct from 'object' or exists(select 1 from jsonb_object_keys(b) k where k not in ('summary','assumptions','decisions','sources'))
      or jsonb_typeof(b->'summary') is distinct from 'string' or length(b->>'summary')>4000
      or jsonb_typeof(b->'assumptions') is distinct from 'array' or jsonb_array_length(b->'assumptions')>12
      or jsonb_typeof(b->'decisions') is distinct from 'array' or jsonb_array_length(b->'decisions')>20
      or jsonb_typeof(b->'sources') is distinct from 'array' or jsonb_array_length(b->'sources')>30 then raise exception 'Keep the research brief within the supported size.'; end if;
    for v in select value from jsonb_array_elements(b->'assumptions') loop
      if jsonb_typeof(v)<>'string' or length(trim(v#>>'{}')) not between 1 and 300 then raise exception 'Review the planning assumptions.'; end if;
    end loop;
    for r in select value from jsonb_array_elements(b->'sources') loop
      if jsonb_typeof(r) is distinct from 'object' or exists(select 1 from jsonb_object_keys(r) k where k not in ('id','title','url','checked_on'))
        or jsonb_typeof(r->'id') is distinct from 'string' or length(r->>'id') not between 1 and 40 or r->>'id' !~ '^[a-zA-Z0-9_-]+$'
        or (r->>'id')=any(ids) or jsonb_typeof(r->'title') is distinct from 'string' or length(trim(r->>'title')) not between 1 and 200
        or jsonb_typeof(r->'url') is distinct from 'string' or length(r->>'url')>2048
        or r->>'url' !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*[.][A-Za-z0-9-]+(:[0-9]{1,5})?([/?#]|$)'
        then raise exception 'Use unique source references and public HTTPS links.'; end if;
      if r ? 'checked_on' then
        if jsonb_typeof(r->'checked_on') is distinct from 'string' or r->>'checked_on' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Use a real source-check date or omit it.'; end if;
        perform (r->>'checked_on')::date;
      end if;
      ids:=array_append(ids,r->>'id');
    end loop;
    for r in select value from jsonb_array_elements(b->'decisions') loop
      if jsonb_typeof(r) is distinct from 'object' or exists(select 1 from jsonb_object_keys(r) k where k not in ('label','detail','status','source_ids'))
        or jsonb_typeof(r->'label') is distinct from 'string' or length(trim(r->>'label')) not between 1 and 120
        or jsonb_typeof(r->'detail') is distinct from 'string' or length(trim(r->>'detail')) not between 1 and 1200
        or jsonb_typeof(r->'status') is distinct from 'string' or r->>'status' not in ('booked','researched','estimate','decision_needed')
        or jsonb_typeof(r->'source_ids') is distinct from 'array' or jsonb_array_length(r->'source_ids')>6 then raise exception 'Review the research choices and their status.'; end if;
      for v in select value from jsonb_array_elements(r->'source_ids') loop
        if jsonb_typeof(v)<>'string' or not ((v#>>'{}')=any(ids)) then raise exception 'Link each choice to a source included in this brief.'; end if;
      end loop;
    end loop;
  end if;
end $$;
revoke all on function elsewhere_private.ew_validate_trip_context(jsonb) from public,anon,authenticated;

create function public.ew_save_trip_context(p_trip uuid,p_version integer,p_data jsonb,p_operation uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare clean jsonb:=p_data-'_mcp_tool'-'_mcp_arguments'; fingerprint bytea; receipt elsewhere_private.mcp_receipts; t public.trips; result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to save trip details.' using errcode='42501'; end if;
  if p_operation is not null then
    fingerprint:=sha256(convert_to(case when p_data ? '_mcp_tool' then jsonb_build_array(p_data->'_mcp_tool',p_data->'_mcp_arguments') else jsonb_build_array('save_trip_context',p_trip,p_version,clean) end::text,'UTF8'));
    perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_operation::text,0));
    select * into receipt from elsewhere_private.mcp_receipts where user_id=auth.uid() and operation_id=p_operation;
    if found then
      if receipt.fingerprint<>fingerprint then raise exception 'This request ID was already used for different details. Review before sending a new request.' using errcode='40001'; end if;
      return receipt.result;
    end if;
  end if;
  perform public.ew_require_member(p_trip);
  select * into t from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if t.version is distinct from p_version then raise exception 'This trip changed. Reload and review the trip style and research.' using errcode='40001'; end if;
  perform elsewhere_private.ew_validate_trip_context(clean);
  update public.trips set
    destination_profile=case when clean ? 'destination_profile' then clean->'destination_profile' else destination_profile end,
    planning_brief=case when clean ? 'planning_brief' then clean->'planning_brief' else planning_brief end,
    version=version+1 where id=p_trip returning * into t;
  result:=jsonb_build_object('id',p_trip,'version',t.version,'destination_profile',t.destination_profile,'planning_brief',t.planning_brief);
  if p_operation is not null then insert into elsewhere_private.mcp_receipts(user_id,operation_id,fingerprint,result) values(auth.uid(),p_operation,fingerprint,result); end if;
  return result;
end $$;
revoke all on function public.ew_save_trip_context(uuid,integer,jsonb,uuid) from public,anon;
grant execute on function public.ew_save_trip_context(uuid,integer,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
