-- Categories are explicit; existing records remain visibly uncategorised.
-- Existing audit, version checks, RLS and idempotent offline sync are preserved.
begin;
alter table public.expenses add column category text not null default 'uncategorised'
  check(category in ('food','stays','transport','activities','shopping','essentials','other','uncategorised'));

create or replace function public.ew_save_expense(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid:=coalesce(p_id,nullif(p_data->>'client_id','')::uuid,gen_random_uuid()); base text; total bigint; orig bigint; v_rate numeric;
  inputs jsonb:=p_data->'split_input'; v_method text:=p_data->>'method'; cnt integer; sum_weight numeric; v_category text:=coalesce(nullif(p_data->>'category',''),'uncategorised');
begin
  perform public.ew_require_member(p_trip);
  select currency into base from public.trips where id=p_trip for share;
  if p_data->>'base_currency' is distinct from base then raise exception 'The trip currency changed. Reload the trip before saving.' using errcode='40001'; end if;
  if v_category not in ('food','stays','transport','activities','shopping','essentials','other','uncategorised') then raise exception 'Choose a valid expense category'; end if;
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
    insert into public.expenses(id,trip_id,title,date,payer_id,currency,original_minor,rate,base_minor,method,split_input,notes,category)
      values(i,p_trip,trim(p_data->>'title'),(p_data->>'date')::date,(p_data->>'payer_id')::uuid,p_data->>'currency',orig,v_rate,total,v_method,inputs,coalesce(p_data->>'notes',''),v_category);
  else
    update public.expenses set title=trim(p_data->>'title'),date=(p_data->>'date')::date,payer_id=(p_data->>'payer_id')::uuid,currency=p_data->>'currency',
      original_minor=orig,rate=v_rate,base_minor=total,method=v_method,split_input=inputs,notes=coalesce(p_data->>'notes',''),category=case when p_data ? 'category' then v_category else category end,version=version+1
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

-- Aggregates only. SECURITY INVOKER retains all normal membership/RLS checks.
-- Pending join requests and departed members cannot read trip finances.
create function public.ew_spending_history() returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(row) order by row.start_date desc),'[]'::jsonb)
  from (
    select t.id,t.name,t.start_date,t.end_date,t.timezone,t.currency,t.display_currency,
      t.inr_rate,t.display_inr_rate,t.archived,
      (select coalesce(sum(e.base_minor),0)::text from public.expenses e where e.trip_id=t.id and not e.deleted) as total_minor,
      (select coalesce(sum(s.amount_minor),0)::text from public.expense_splits s
        join public.expenses e on e.id=s.expense_id and e.trip_id=s.trip_id
        where e.trip_id=t.id and not e.deleted and s.user_id=auth.uid()) as my_share,
      (select count(*) from public.expenses e where e.trip_id=t.id and not e.deleted) as expense_count
    from public.trips t
  ) row;
$$;
revoke all on function public.ew_spending_history() from public,anon;
grant execute on function public.ew_spending_history() to authenticated;
commit;
