-- In-app history is private to the verified Firebase recipient. The browser
-- cannot call this function directly or supply a different account's identity.
begin;
alter table sharepenny_notifications_private.inbox add column read_at timestamptz;
create index spn_inbox_history on sharepenny_notifications_private.inbox(uid,created_at desc,event_id desc);

create function public.sp_notification_inbox(p_action text,p_uid text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; unread bigint;
begin
  if p_uid is null or length(p_uid) not between 1 and 128 then raise exception 'Use a verified account.';end if;
  if p_action='read' then
    if jsonb_typeof(p_data->'ids') is distinct from 'array' or jsonb_array_length(p_data->'ids')>100 then raise exception 'Use up to 100 notification IDs.';end if;
    update sharepenny_notifications_private.inbox set read_at=now()
      where uid=p_uid and read_at is null and created_at>=now()-interval '48 hours'
      and event_id in (select value::uuid from jsonb_array_elements_text(p_data->'ids'));
  elsif p_action not in ('list','count') then raise exception 'Unsupported inbox action.';
  end if;
  select count(*) into unread from sharepenny_notifications_private.inbox
    where uid=p_uid and created_at>=now()-interval '48 hours' and read_at is null;
  if p_action<>'list' then return jsonb_build_object('unreadCount',unread);end if;
  with page as (
    select event_id,notice,created_at,read_at from sharepenny_notifications_private.inbox
      where uid=p_uid and created_at>=now()-interval '48 hours'
        and (p_data->'cursor' is null or (created_at,event_id)<((p_data->'cursor'->>'createdAt')::timestamptz,(p_data->'cursor'->>'id')::uuid))
      order by created_at desc,event_id desc limit 101
  ), shown as (select * from page order by created_at desc,event_id desc limit 100)
  select jsonb_build_object(
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',event_id,'title',notice->>'title','body',notice->>'body','createdAt',created_at,'readAt',read_at) order by created_at desc,event_id desc) from shown),'[]'::jsonb),
    'cursor',case when (select count(*) from page)>100 then (select jsonb_build_object('id',event_id,'createdAt',created_at) from shown order by created_at,event_id limit 1) else null end,
    'unreadCount',unread) into result;
  return result;
end $$;
revoke all on function public.sp_notification_inbox(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_notification_inbox(text,text,jsonb) to service_role;
commit;
