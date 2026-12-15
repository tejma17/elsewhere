-- Finance sync receipts make retries safe after a lost response. No tokens or files.
begin;
create table elsewhere_private.finance_operations (
  user_id uuid not null references auth.users on delete cascade,
  operation_id uuid not null, trip_id uuid not null references public.trips on delete cascade,
  result_id uuid not null, created_at timestamptz not null default now(),
  primary key(user_id,operation_id)
);
revoke all on elsewhere_private.finance_operations from public,anon,authenticated;
create or replace function public.ew_save_expense(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid:=coalesce(p_id,nullif(p_data->>'client_id','')::uuid,gen_random_uuid()); base text; total bigint; orig bigint; v_rate numeric;
  inputs jsonb:=p_data->'split_input'; v_method text:=p_data->>'method'; cnt integer; sum_weight numeric;
begin
  perform public.ew_require_member(p_trip);
  select currency into base from public.trips where id=p_trip for share;
  if p_data->>'base_currency' is distinct from base then raise exception 'The trip currency changed. Reload the trip before saving.' using errcode='40001'; end if;
  orig:=(p_data->>'original_minor')::bigint; v_rate:=(p_data->>'rate')::numeric;
  if v_rate<=0 or v_rate>1000000000 or scale(v_rate)>12 or orig<1 or orig>9000000000000 then raise exception 'Invalid amount or conversion rate'; end if;
  if p_data->>'currency'=base and v_rate<>1 then raise exception 'Use a rate of 1 for the trip currency'; end if;
  total:=round(orig::numeric * v_rate * power(10::numeric,public.ew_currency_digits(base)) / power(10::numeric,public.ew_currency_digits(p_data->>'currency')));
  if total<1 or total>9000000000000 then raise exception 'Converted amount is out of range'; end if;
  if jsonb_typeof(inputs)<>'object' or v_method not in ('equal','exact','percentage') then raise exception 'Invalid split'; end if;
  select count(*) into cnt from jsonb_object_keys(inputs);
  if cnt<1 or cnt>100 then raise exception 'Choose 1–100 participants'; end if;
  if exists(select 1 from jsonb_object_keys(inputs) k where not exists(select 1 from public.participants p where p.trip_id=p_trip and p.user_id=k::uuid)) then raise exception 'A split participant does not belong to this trip'; end if;
  if v_method<>'equal' and exists(select 1 from jsonb_each_text(inputs) where value!~'^\d+(\.\d{1,6})?$' or length(value)>30) then raise exception 'Invalid split value'; end if;
  if v_method='exact' then
    if exists(select 1 from jsonb_each_text(inputs) where (value::numeric * power(10::numeric,public.ew_currency_digits(base)))<>trunc(value::numeric * power(10::numeric,public.ew_currency_digits(base)))) then raise exception 'Exact share has too many decimals'; end if;
    if (select sum(value::numeric * power(10::numeric,public.ew_currency_digits(base))) from jsonb_each_text(inputs))<>total then raise exception 'Exact shares must match the converted total'; end if;
  elsif v_method='percentage' then
    if (select sum(value::numeric) from jsonb_each_text(inputs))<>100 then raise exception 'Percentages must add up to 100'; end if;
  end if;
  if p_id is null then
    insert into public.expenses(id,trip_id,title,date,payer_id,currency,original_minor,rate,base_minor,method,split_input,notes)
      values(i,p_trip,trim(p_data->>'title'),(p_data->>'date')::date,(p_data->>'payer_id')::uuid,p_data->>'currency',orig,v_rate,total,v_method,inputs,coalesce(p_data->>'notes',''));
  else
    update public.expenses set title=trim(p_data->>'title'),date=(p_data->>'date')::date,payer_id=(p_data->>'payer_id')::uuid,currency=p_data->>'currency',
      original_minor=orig,rate=v_rate,base_minor=total,method=v_method,split_input=inputs,notes=coalesce(p_data->>'notes',''),version=version+1
      where id=i and trip_id=p_trip and version=p_version;
    if not found then raise exception 'This expense changed. Reload and review your edit.' using errcode='40001'; end if;
  end if;
  delete from public.expense_splits where expense_id=i;
  if v_method='exact' then
    insert into public.expense_splits select i,p_trip,key::uuid,(value::numeric * power(10::numeric,public.ew_currency_digits(base)))::bigint from jsonb_each_text(inputs);
  else
    select sum(case when v_method='equal' then 1 else value::numeric end) into sum_weight from jsonb_each_text(inputs);
    with raw as (
      select key::uuid as user_id,total::numeric * (case when v_method='equal' then 1 else value::numeric end) / sum_weight as share from jsonb_each_text(inputs)
    ), portions as (
      select user_id,floor(share)::bigint as whole,row_number() over(order by share-floor(share) desc,user_id) as rank,
        total-sum(floor(share)) over() as leftover from raw
    ) insert into public.expense_splits select i,p_trip,user_id,whole+(case when rank<=leftover then 1 else 0 end) from portions;
  end if;
  return i;
end $$;

create or replace function public.ew_save_settlement(p_trip uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid:=coalesce(nullif(p_data->>'client_id','')::uuid,gen_random_uuid()); base text;
begin
  perform public.ew_require_member(p_trip);
  select currency into base from public.trips where id=p_trip for share;
  if p_data->>'base_currency' is distinct from base then raise exception 'The trip currency changed. Reload before saving.' using errcode='40001'; end if;
  insert into public.settlements(id,trip_id,from_id,to_id,amount_minor,date,notes) values(i,p_trip,(p_data->>'from_id')::uuid,(p_data->>'to_id')::uuid,(p_data->>'amount_minor')::bigint,(p_data->>'date')::date,coalesce(p_data->>'notes','')) returning id into i;
  return i;
end $$;

create or replace function public.ew_set_deleted(p_trip uuid,p_kind text,p_id uuid,p_version integer,p_deleted boolean) returns void language plpgsql security definer set search_path = '' as $$
declare changed integer;
begin
  perform public.ew_require_member(p_trip);
  if p_kind not in ('entries','places','expenses','settlements') then raise exception 'Invalid record type'; end if;
  if p_kind='settlements' and not exists(select 1 from public.settlements where id=p_id and trip_id=p_trip and auth.uid() in (from_id,to_id)) then raise exception 'Only the sender or recipient can reverse or restore this settlement' using errcode='42501'; end if;
  execute format('update public.%I set deleted=$1,version=version+1 where id=$2 and trip_id=$3 and version=$4',p_kind) using p_deleted,p_id,p_trip,p_version;
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'This record changed. Reload and review your edit.' using errcode='40001'; end if;
end $$;


create function public.ew_apply_finance_operation(p_trip uuid,p_operation uuid,p_action text,p_data jsonb,p_id uuid,p_version integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; base text;
begin
  perform public.ew_require_member(p_trip);
  select currency into base from public.trips where id=p_trip for update;
  select result_id into result from elsewhere_private.finance_operations
    where user_id=auth.uid() and operation_id=p_operation and trip_id=p_trip;
  if found then return result; end if;
  if p_data->>'queue_owner' is distinct from auth.uid()::text then raise exception 'Sign in to the account that saved this change' using errcode='42501'; end if;
  if p_id is null or p_operation is null then raise exception 'Missing operation identity'; end if;
  if p_action='save_expense' then
    if p_data->>'currency' is distinct from base or p_data->>'base_currency' is distinct from base or (p_data->>'rate')::numeric is distinct from 1::numeric then
      raise exception 'Use the currency configured for this trip. Reload and review your draft.' using errcode='40001';
    end if;
    result:=public.ew_save_expense(p_trip,p_data||jsonb_build_object('client_id',p_id),case when p_version is null then null else p_id end,p_version);
  elsif p_action='save_settlement' then
    if p_version is not null then raise exception 'Settlements are corrected by reversal'; end if;
    result:=public.ew_save_settlement(p_trip,p_data||jsonb_build_object('client_id',p_id));
  elsif p_action in ('delete_expense','delete_settlement') then
    perform public.ew_set_deleted(p_trip,case when p_action='delete_expense' then 'expenses' else 'settlements' end,p_id,p_version,(p_data->>'deleted')::boolean);
    result:=p_id;
  else raise exception 'Unknown finance operation'; end if;
  insert into elsewhere_private.finance_operations(user_id,operation_id,trip_id,result_id)
    values(auth.uid(),p_operation,p_trip,result);
  return result;
end $$;

create function public.ew_trip_totals() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(t.id,coalesce(e.total,'0')),'{}'::jsonb)
  from public.trips t
  left join (select trip_id,sum(base_minor)::text as total from public.expenses where not deleted group by trip_id) e on e.trip_id=t.id
  where public.ew_is_member(t.id);
$$;
create function public.ew_finance_history(p_trip uuid,p_entity uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.ew_require_member(p_trip);
  return coalesce((select jsonb_agg(row order by row.created_at desc,row.id desc) from
    (select * from public.change_log where trip_id=p_trip and (p_entity is null or entity_id=p_entity) order by created_at desc,id desc limit 500) row),'[]'::jsonb);
end $$;
revoke all on function public.ew_apply_finance_operation(uuid,uuid,text,jsonb,uuid,integer),public.ew_trip_totals(),public.ew_finance_history(uuid,uuid) from public,anon;
grant execute on function public.ew_apply_finance_operation(uuid,uuid,text,jsonb,uuid,integer),public.ew_trip_totals(),public.ew_finance_history(uuid,uuid) to authenticated;
commit;
