begin;
alter table sharepenny_notifications_private.events
  add column source text not null default 'manual' check(source in ('manual','mcp','siri','elsewhere')),
  add column context jsonb not null default '{}'::jsonb;
-- Do not deliver older queued manual self-alerts after the new policy starts.
update sharepenny_notifications_private.deliveries d set status='skipped',lease_until=null
  from sharepenny_notifications_private.events e where d.event_id=e.id and d.uid=e.uid and d.status='pending' and e.source='manual';

-- Keep the delivery/retry implementation intact while recording a trusted
-- origin on each immutable intent. Browser requests cannot choose that origin.
alter function public.sp_notification_store(text,text,jsonb) rename to sp_notification_store_v1;
create function public.sp_notification_store(p_action text,p_uid text default '',p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare e sharepenny_notifications_private.events; input jsonb:=p_data;
begin
  if p_action='prepare' then
    if coalesce(p_data->>'source','manual') not in ('manual','mcp','siri','elsewhere') then raise exception 'Use a supported notification source.';end if;
    if octet_length(coalesce(p_data->'context','{}')::text)>12000 then raise exception 'Notification context is too large.';end if;
    if not exists(select 1 from sharepenny_notifications_private.events where uid=p_uid and group_id=p_data->>'groupId' and operation_id=p_data->>'operationId') and
      (select count(*) from sharepenny_notifications_private.events where uid=p_uid and created_at>now()-interval '1 minute')>=100 then raise exception 'Too many requests. Retry shortly.';end if;
    insert into sharepenny_notifications_private.events(uid,group_id,operation_id,source,context)
      values(p_uid,p_data->>'groupId',p_data->>'operationId',coalesce(p_data->>'source','manual'),coalesce(p_data->'context','{}'))
      on conflict(uid,group_id,operation_id) do update set next_at=case when sharepenny_notifications_private.events.status='pending' then now() else sharepenny_notifications_private.events.next_at end
      returning * into e;
    return jsonb_build_object('id',e.id);
  elsif p_action='complete_event' then
    select * into e from sharepenny_notifications_private.events where id=(p_data->>'id')::uuid;
    -- A manual change never creates an inbox entry or push for its author.
    if e.source not in ('mcp','siri') then
      input:=jsonb_set(p_data,'{notices}',coalesce((select jsonb_agg(value) from jsonb_array_elements(p_data->'notices') where value->>'uid'<>e.uid),'[]'::jsonb));
    end if;
  end if;
  return public.sp_notification_store_v1(p_action,p_uid,input);
end $$;
revoke all on function public.sp_notification_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_notification_store(text,text,jsonb) to service_role;
revoke all on function public.sp_notification_store_v1(text,text,jsonb) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
