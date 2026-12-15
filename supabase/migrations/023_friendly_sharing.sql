begin;
-- A readable destination prefix and 96 random bits. Codes and public-view
-- identifiers are deliberately separate capabilities with separate join rules.
create function elsewhere_private.ew_share_slug(p_trip uuid) returns text language plpgsql volatile security definer set search_path='' as $$
declare label text; stem text;
begin
  select coalesce(nullif(trim(split_part(destinations,',',1)),''),name) into label from public.trips where id=p_trip;
  stem:=trim(both '-' from left(regexp_replace(lower(coalesce(label,'trip')),'[^a-z0-9]+','-','g'),18));
  return coalesce(nullif(stem,''),'trip')||'-'||substring(translate(encode(sha256(uuid_send(gen_random_uuid())),'base64'),'+/','-_'),1,16);
end $$;
revoke all on function elsewhere_private.ew_share_slug(uuid) from public,anon,authenticated;
alter table elsewhere_private.itinerary_shares add column slug text;
update elsewhere_private.itinerary_shares set slug=elsewhere_private.ew_share_slug(trip_id);
alter table elsewhere_private.itinerary_shares alter column slug set not null,
  add constraint ew_itinerary_share_slug_unique unique(slug),
  add constraint ew_itinerary_share_slug_format check(slug ~ '^[a-z0-9][a-z0-9-]{0,17}-[A-Za-z0-9_-]{16}$');
create function elsewhere_private.ew_share_slug_created() returns trigger language plpgsql security definer set search_path='' as $$
begin new.slug:=coalesce(new.slug,elsewhere_private.ew_share_slug(new.trip_id));return new;end $$;
revoke all on function elsewhere_private.ew_share_slug_created() from public,anon,authenticated;
create trigger ew_share_slug_created before insert on elsewhere_private.itinerary_shares for each row execute function elsewhere_private.ew_share_slug_created();

-- Keep the allowlist and mandatory approval implementation in one place.
alter function public.ew_itinerary_share(uuid,boolean,boolean) set schema elsewhere_private;
alter function public.ew_shared_itinerary(text,text) set schema elsewhere_private;
alter function public.ew_request_shared_join(text,text,text) set schema elsewhere_private;
revoke all on function elsewhere_private.ew_itinerary_share(uuid,boolean,boolean),elsewhere_private.ew_shared_itinerary(text,text),elsewhere_private.ew_request_shared_join(text,text,text) from public,anon,authenticated;
create function elsewhere_private.ew_share_token(p_identifier text) returns text language plpgsql stable set search_path='' as $$
declare token text;
begin
  if p_identifier ~ '^[a-f0-9]{64}$' then return p_identifier; end if;
  if p_identifier ~ '^[a-z0-9][a-z0-9-]{0,17}-[A-Za-z0-9_-]{16}$' then select s.token into token from elsewhere_private.itinerary_shares s where s.slug=p_identifier;end if;
  if token is null then raise exception 'This itinerary link is unavailable. Ask for a new link.';end if;
  return token;
end $$;
revoke all on function elsewhere_private.ew_share_token(text) from public,anon,authenticated;
create function public.ew_itinerary_share(p_trip uuid,p_enabled boolean default null,p_rotate boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; friendly text;
begin
  result:=elsewhere_private.ew_itinerary_share(p_trip,p_enabled,p_rotate);
  if p_rotate then update elsewhere_private.itinerary_shares set slug=elsewhere_private.ew_share_slug(p_trip) where trip_id=p_trip;end if;
  select slug into friendly from elsewhere_private.itinerary_shares where trip_id=p_trip;
  return result||jsonb_build_object('slug',friendly);
end $$;
create function public.ew_shared_itinerary(p_token text,p_guest_token text default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare resolved_token text:=elsewhere_private.ew_share_token(p_token); result jsonb; friendly text;
begin
  result:=elsewhere_private.ew_shared_itinerary(resolved_token,p_guest_token);
  select slug into friendly from elsewhere_private.itinerary_shares s where s.token=resolved_token;
  return result||jsonb_build_object('share_slug',friendly);
end $$;
create function public.ew_request_shared_join(p_token text,p_guest_token text default null,p_name text default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin return elsewhere_private.ew_request_shared_join(elsewhere_private.ew_share_token(p_token),p_guest_token,p_name);end $$;
revoke all on function public.ew_itinerary_share(uuid,boolean,boolean),public.ew_shared_itinerary(text,text),public.ew_request_shared_join(text,text,text) from public,anon,authenticated;
grant execute on function public.ew_itinerary_share(uuid,boolean,boolean) to authenticated;
grant execute on function public.ew_shared_itinerary(text,text),public.ew_request_shared_join(text,text,text) to anon,authenticated;

-- Knowing a contributor code explicitly grants instant joining. Viewing a
-- public itinerary never reveals the code and always requires join approval.
create or replace function public.ew_join_trip(p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare t uuid; r public.trips; u uuid:=auth.uid();
begin
  if u is null then raise exception 'Sign in first' using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,17));
  delete from elsewhere_private.join_attempts where user_id=u and attempted_at<now()-interval '15 minutes';
  if (select count(*) from elsewhere_private.join_attempts where user_id=u)>=5 then return jsonb_build_object('error','Too many attempts. Try again in 15 minutes.');end if;
  insert into elsewhere_private.join_attempts(user_id) values(u);
  select trip_id into t from elsewhere_private.invites where digest=sha256(convert_to(upper(trim(p_code)),'UTF8')) and enabled;
  select * into r from public.trips where id=t for update;
  if r.id is null or r.archived or not exists(select 1 from elsewhere_private.invites where trip_id=t and digest=sha256(convert_to(upper(trim(p_code)),'UTF8')) and enabled) then return jsonb_build_object('error','This code is unavailable. Ask a participant for a current code.');end if;
  if public.ew_is_member(t) then return jsonb_build_object('status','joined','trip_id',t);end if;
  if (select count(*) from public.participants where trip_id=t and active)>=100 then return jsonb_build_object('error','This trip has reached its 100-participant limit.');end if;
  insert into public.participants(trip_id,user_id) values(t,u) on conflict(trip_id,user_id) do update set active=true;
  update public.join_requests set status='approved' where trip_id=t and user_id=u;
  return jsonb_build_object('status','joined','trip_id',t);
end $$;
notify pgrst,'reload schema';
commit;
