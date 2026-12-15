-- Avoid record/table alias collisions when claiming a connection and matching people.
-- Existing accounts, credentials, trips and financial records are preserved.
begin;
create or replace function public.ew_sharepenny_service(p_action text,p_actor uuid default null,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_request elsewhere_private.sharepenny_requests; v_account elsewhere_private.sharepenny_accounts; v_trip public.trips; v_id uuid;
begin
  if p_action='start' then
    if not exists(select 1 from public.profiles where id=p_actor) then raise exception 'Sign in to elsewhere first'; end if;
    delete from elsewhere_private.sharepenny_requests where expires_at<now()-interval '1 day';
    if (select count(*) from elsewhere_private.sharepenny_requests where user_id=p_actor and created_at>now()-interval '10 minutes')>=10 then raise exception 'Please wait a few minutes before connecting again'; end if;
    if coalesce(p_data->>'challenge','') !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Reopen Connect SharePenny'; end if;
    insert into elsewhere_private.sharepenny_requests(user_id,challenge) values(p_actor,p_data->>'challenge') returning id into v_id;
    return jsonb_build_object('id',v_id);
  elsif p_action in ('approve','status','claim','request') then
    select * into v_request from elsewhere_private.sharepenny_requests where id=(p_data->>'id')::uuid for update;
    if v_request.id is null or v_request.expires_at<now() then raise exception 'This connection expired. Start again in elsewhere'; end if;
    if p_action='request' then return jsonb_build_object('user_id',v_request.user_id,'challenge',v_request.challenge,'status',v_request.status); end if;
    if p_action='approve' then
      if v_request.status<>'pending' or v_request.challenge is distinct from p_data->>'challenge' then raise exception 'Reopen Connect SharePenny'; end if;
      update elsewhere_private.sharepenny_requests set status='approved',firebase_uid=p_data->>'firebase_uid',display_name=p_data->>'display_name',email=p_data->>'email',token_cipher=p_data->>'token_cipher' where id=v_request.id;
      return '{}';
    end if;
    if v_request.user_id is distinct from p_actor then raise exception 'This connection belongs to another account' using errcode='42501'; end if;
    if p_action='status' then return jsonb_build_object('status',v_request.status); end if;
    if v_request.status<>'approved' or v_request.challenge is distinct from p_data->>'challenge' then raise exception 'Reopen Connect SharePenny'; end if;
    select * into v_account from elsewhere_private.sharepenny_accounts where user_id=p_actor for update;
    if v_account.firebase_uid is not null and v_account.firebase_uid<>v_request.firebase_uid and exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id where p.user_id=p_actor and t.expense_provider='sharepenny') then
      raise exception 'Reconnect the same SharePenny account used for your linked trips';
    end if;
    insert into elsewhere_private.sharepenny_accounts(user_id,firebase_uid,display_name,email,token_cipher)
      values(p_actor,v_request.firebase_uid,v_request.display_name,v_request.email,v_request.token_cipher)
      on conflict(user_id) do update set firebase_uid=excluded.firebase_uid,display_name=excluded.display_name,email=excluded.email,token_cipher=excluded.token_cipher,connected_at=now();
    update elsewhere_private.sharepenny_requests set status='claimed',token_cipher=null where id=v_request.id;
    return jsonb_build_object('connected',true,'display_name',v_request.display_name,'email',v_request.email);
  elsif p_action='account' then
    select * into v_account from elsewhere_private.sharepenny_accounts where user_id=p_actor;
    return case when v_account.user_id is null then '{}'::jsonb else to_jsonb(v_account) end;
  elsif p_action='disconnect' then
    update elsewhere_private.sharepenny_accounts set token_cipher=null where user_id=p_actor;
    return '{}';
  elsif p_action='rotate_token' then
    update elsewhere_private.sharepenny_accounts set token_cipher=p_data->>'token_cipher' where user_id=p_actor and token_cipher=p_data->>'previous';
    return '{}';
  elsif p_action='people' then
    return coalesce((select jsonb_object_agg(a.user_id,a.firebase_uid) from elsewhere_private.sharepenny_accounts a join public.participants p on p.user_id=a.user_id where p.trip_id=(p_data->>'trip_id')::uuid and p.active),'{}');
  elsif p_action='link' then
    select * into v_trip from public.trips where id=(p_data->>'trip_id')::uuid and deleted_at is null for update;
    if v_trip.id is null or not exists(select 1 from public.participants where trip_id=v_trip.id and user_id=p_actor and active and role='admin') then raise exception 'Only trip admins can link SharePenny' using errcode='42501'; end if;
    if v_trip.expense_provider='sharepenny' then
      if v_trip.sharepenny_group_id=p_data->>'group_id' then return jsonb_build_object('linked',true); end if;
      raise exception 'This trip is permanently linked to its SharePenny group. You cannot change groups';
    end if;
    if v_trip.version<>(p_data->>'version')::integer then raise exception 'This trip changed. Review the people and link again' using errcode='40001'; end if;
    -- Service-only finalisation after Firestore atomically reserves this trip.
    update public.trips set expense_provider='sharepenny',sharepenny_group_id=p_data->>'group_id',sharepenny_linked_by=p_actor,finance_epoch=finance_epoch+1,version=version+1 where id=v_trip.id;
    insert into public.change_log(trip_id,actor_id,entity,entity_id,after_data) values(v_trip.id,p_actor,'expense_provider',v_trip.id,jsonb_build_object('provider','sharepenny','group_id',p_data->>'group_id'));
    return jsonb_build_object('linked',true);
  end if;
  raise exception 'Unsupported connection action';
end $$;
revoke all on function public.ew_sharepenny_service(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ew_sharepenny_service(text,uuid,jsonb) to service_role;


commit;
