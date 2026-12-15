-- Display currency and manual INR quotes never rewrite the immutable ledger.
begin;
alter table public.trips
  add column display_currency text,
  add column inr_rate text,
  add column display_inr_rate text,
  add constraint ew_display_currency check(case when display_currency is null then true else public.ew_currency_digits(display_currency) between 0 and 4 end),
  add constraint ew_ledger_inr_rate check(inr_rate is null or (length(inr_rate)<=30 and inr_rate ~ '^[0-9]+([.][0-9]{1,12})?$' and inr_rate::numeric>0 and inr_rate::numeric<=1000000000)),
  add constraint ew_display_inr_rate check(display_inr_rate is null or (length(display_inr_rate)<=30 and display_inr_rate ~ '^[0-9]+([.][0-9]{1,12})?$' and display_inr_rate::numeric>0 and display_inr_rate::numeric<=1000000000));
update public.trips set display_currency=currency,
  inr_rate=case when currency='INR' then '1' end,
  display_inr_rate=case when currency='INR' then '1' end;

create function elsewhere_private.ew_inr_rate(p_value text) returns text
language plpgsql immutable set search_path='' as $$
begin
  if p_value is null then return null; end if;
  if length(p_value)>30 or p_value !~ '^[0-9]+([.][0-9]{1,12})?$' then
    raise exception 'Enter a positive INR conversion rate with up to 12 decimal places';
  end if;
  if p_value::numeric<=0 or p_value::numeric>1000000000 then
    raise exception 'INR conversion rate must be greater than zero and no more than 1000000000';
  end if;
  return p_value;
end $$;
revoke all on function elsewhere_private.ew_inr_rate(text) from public,anon,authenticated;

-- Older clients may still change the base currency on a trip without expenses.
-- Clear its old quotes rather than silently applying them to the new currency.
create function elsewhere_private.ew_reset_currency_display() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.currency is distinct from old.currency then
    new.display_currency:=new.currency;
    new.inr_rate:=case when new.currency='INR' then '1' end;
    new.display_inr_rate:=new.inr_rate;
  end if;
  return new;
end $$;
revoke all on function elsewhere_private.ew_reset_currency_display() from public,anon,authenticated;
create trigger ew_reset_currency_display before update of currency on public.trips
for each row execute function elsewhere_private.ew_reset_currency_display();

create or replace function public.ew_save_trip_design(p_data jsonb,p_trip uuid default null,p_version integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare i uuid; current_trip public.trips;
  selected text; base_rate text; display_rate text;
begin
  if p_trip is null then
    i:=public.ew_create_trip(p_data||jsonb_build_object('currency',coalesce(nullif(p_data->>'currency',''),'INR')));
  else
    i:=p_trip;
    perform public.ew_save_trip(i,p_version,p_data);
  end if;
  select * into current_trip from public.trips where id=i;
  selected:=coalesce(nullif(p_data->>'display_currency',''),current_trip.display_currency,current_trip.currency);
  perform public.ew_currency_digits(selected);
  base_rate:=case
    when current_trip.currency='INR' then '1'
    when p_data ? 'inr_rate' then elsewhere_private.ew_inr_rate(p_data->>'inr_rate')
    else current_trip.inr_rate end;
  display_rate:=case
    when selected='INR' then '1'
    when selected=current_trip.currency then base_rate
    when p_data ? 'display_inr_rate' then elsewhere_private.ew_inr_rate(p_data->>'display_inr_rate')
    when selected=current_trip.display_currency then current_trip.display_inr_rate
    else null end;
  if selected<>current_trip.currency and (base_rate is null or display_rate is null) then
    raise exception 'Enter INR conversion rates for both the recorded and selected currencies';
  end if;
  update public.trips set display_currency=selected,inr_rate=base_rate,display_inr_rate=display_rate,
    banner=case when p_data ? 'banner' then elsewhere_private.ew_banner(i,p_data->'banner') else banner end
    where id=i;
  return i;
end $$;
revoke all on function public.ew_save_trip_design(jsonb,uuid,integer) from public,anon;
grant execute on function public.ew_save_trip_design(jsonb,uuid,integer) to authenticated;
commit;
