-- Application stale-edit conflicts must not use PostgreSQL serialization_failure.
-- PostgREST 14 retries custom 40001 errors indefinitely; PT409 returns HTTP 409.
-- https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b
-- Existing looping requests must be stopped separately by the operator after
-- matching their backend IDs. This migration never terminates database sessions.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '20s';

do $migration$
declare
  signature text;
  target oid;
  definition text;
  repaired text;
  custom_conflict constant text := $pattern$(\merrcode[[:space:]]*=[[:space:]]*)'40001'$pattern$;
begin
  -- Exact identities audited across migrations 001--054, including retained
  -- implementation functions called by the current public RPC wrappers.
  -- Missing identities are skipped; unrelated schemas, names, overloads and
  -- extension-owned functions are never rewritten.
  foreach signature in array array[
    'public.ew_apply_finance_operation(uuid,uuid,text,jsonb,uuid,integer)',
    'public.ew_apply_finance_operation_before_reset(uuid,uuid,text,jsonb,uuid,integer)',
    'public.ew_authorise_sharepenny_departure(uuid,uuid,text,integer,integer,text)',
    'public.ew_commit_ai_plan(uuid,jsonb,jsonb,jsonb,jsonb,text,integer,bigint,boolean)',
    'public.ew_commit_plan_replacement_before_roles(uuid,jsonb,jsonb,jsonb,jsonb,integer,bigint)',
    'public.ew_commit_plan_v2(uuid,jsonb,jsonb)',
    'public.ew_commit_plan_v3(uuid,jsonb,jsonb,jsonb)',
    'public.ew_commit_plan_with_theme(uuid,jsonb,jsonb,jsonb,jsonb,text,integer,bigint,boolean)',
    'public.ew_delete_trip_before_roles(uuid,integer,bigint)',
    'public.ew_drive_service_before_reset(text,uuid,uuid,jsonb)',
    'public.ew_expense_preferences(uuid,boolean,integer)',
    'public.ew_import_browser_plan_before_checklist(uuid,jsonb)',
    'public.ew_invitation_before_roles(uuid,boolean,boolean,integer)',
    'public.ew_mcp_begin_document_upload(uuid,uuid,jsonb,text,uuid)',
    'public.ew_mcp_receipt(uuid,text,jsonb)',
    'public.ew_mcp_review(uuid,text)',
    'public.ew_mcp_review_before_roles(uuid,text)',
    'public.ew_mcp_review_before_trip_tools(uuid,text)',
    'public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer)',
    'public.ew_mcp_write_before_checklist(uuid,text,uuid,jsonb,uuid,integer)',
    'public.ew_mcp_write_before_roles(uuid,text,uuid,jsonb,uuid,integer)',
    'public.ew_mcp_write_before_trip_tools(uuid,text,uuid,jsonb,uuid,integer)',
    'public.ew_move_entry(uuid,uuid,integer,jsonb,uuid[],integer[])',
    'public.ew_recover_sharepenny_group(uuid,uuid,text,integer,uuid,text)',
    'public.ew_remove_member(uuid,uuid,integer)',
    'public.ew_remove_trip_document(uuid,uuid,integer)',
    'public.ew_reorder_checklist(uuid,uuid[],integer[])',
    'public.ew_reorder_entries(uuid,uuid[],integer[])',
    'public.ew_reset_file_guard()',
    'public.ew_reset_ledger_guard()',
    'public.ew_reset_trip_before_checklist(uuid,text,text)',
    'public.ew_save_checklist(uuid,jsonb,uuid,integer)',
    'public.ew_save_day(uuid,date,integer,text,text)',
    'public.ew_save_document_links_before_roles(uuid,text,uuid,uuid[],integer)',
    'public.ew_save_entry(uuid,jsonb,uuid,integer)',
    'public.ew_save_expense(uuid,jsonb,uuid,integer)',
    'public.ew_save_expense_before_reset(uuid,jsonb,uuid,integer)',
    'public.ew_save_place(uuid,jsonb,uuid,integer)',
    'public.ew_save_settlement(uuid,jsonb)',
    'public.ew_save_settlement_before_reset(uuid,jsonb)',
    'public.ew_save_transport(uuid,jsonb,uuid,integer)',
    'public.ew_save_trip(uuid,integer,jsonb)',
    'public.ew_save_trip_context(uuid,integer,jsonb,uuid)',
    'public.ew_set_deleted(uuid,text,uuid,integer,boolean)',
    'public.ew_set_member_role(uuid,uuid,integer,text)',
    'public.ew_set_transport_deleted_before_roles(uuid,uuid,integer,boolean)',
    'public.ew_set_trip_banner(uuid,jsonb,integer)',
    'public.ew_sharepenny_service(text,uuid,jsonb)',
    'public.ew_unlink_sharepenny_group(uuid,uuid,text,integer,uuid)',
    'public.ew_update_document(uuid,integer,jsonb)',
    'public.ew_update_profile(text,integer,text)'
  ] loop
    target := to_regprocedure(signature);
    if target is null then continue;end if;
    definition := null;
    select pg_get_functiondef(p.oid) into definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      join pg_language l on l.oid=p.prolang
      where p.oid=target and n.nspname='public' and p.prokind='f'
        and l.lanname='plpgsql' and p.prosrc ~* custom_conflict
        and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e');
    if definition is null then continue;end if;
    -- Change only the literal application RAISE ERRCODE assignment. Preserve
    -- messages, concurrency checks, exception handlers and all other SQLSTATEs.
    -- Engine-generated serialization failures are unaffected.
    repaired := regexp_replace(definition,custom_conflict,$replacement$\1'PT409'$replacement$,'gi');
    execute repaired;
    -- CREATE OR REPLACE retains the function OID, owner, ACLs, trigger bindings
    -- and comments. pg_get_functiondef retains its signature/defaults, language,
    -- SECURITY DEFINER/INVOKER, volatility and SET search_path/configuration.
  end loop;
end
$migration$;

notify pgrst,'reload schema';
commit;
