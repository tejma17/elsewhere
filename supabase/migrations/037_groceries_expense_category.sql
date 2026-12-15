-- Add one reporting category without touching financial data or access rules.
begin;
alter table public.expenses drop constraint expenses_category_check;
alter table public.expenses add constraint expenses_category_check
  check(category in ('food','groceries','stays','transport','activities','shopping','essentials','other','uncategorised'));

-- The reset/version guard wraps this original validator. Retain the whole
-- function and its ACL, changing only its explicit category allowlist.
do $$
declare definition text; previous text := 'v_category not in (''food'',''stays'',''transport'',''activities'',''shopping'',''essentials'',''other'',''uncategorised'')';
begin
  select pg_get_functiondef('public.ew_save_expense_before_reset(uuid,jsonb,uuid,integer)'::regprocedure) into definition;
  if position(previous in definition)=0 then
    raise exception 'Expense category validator changed; review the groceries migration before applying.';
  end if;
  execute replace(definition, previous, 'v_category not in (''food'',''groceries'',''stays'',''transport'',''activities'',''shopping'',''essentials'',''other'',''uncategorised'')');
end $$;
commit;
