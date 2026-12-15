-- Delete a trip for every participant without deleting anyone's Drive uploads.
-- Retain the journal and immutable financial history as inaccessible records;
-- deleted trips cannot be restored or joined through the application.
begin;
alter table public.trips add column if not exists deleted_at timestamptz;

create or replace function public.ew_is_member(t uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.participants p join public.trips trip on trip.id=p.trip_id
    where p.trip_id=t and p.user_id=auth.uid() and p.active and trip.deleted_at is null
  );
$$;
revoke all on function public.ew_is_member(uuid) from public,anon;
grant execute on function public.ew_is_member(uuid) to authenticated;

create or replace function public.ew_delete_trip(p_trip uuid,p_version integer,p_content_version bigint)
returns void language plpgsql security definer set search_path='' as $$
declare trip public.trips;
begin
  perform public.ew_require_member(p_trip);
  select * into trip from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if trip.version is distinct from p_version or trip.content_version is distinct from p_content_version then
    raise exception 'This trip changed. Refresh it and review the deletion again.' using errcode='40001';
  end if;
  -- Uploaders retain file metadata, downloads and deletion through My uploads.
  delete from public.document_links where trip_id=p_trip;
  update public.documents set removed_from_trip=true,place_id=null where trip_id=p_trip;
  update elsewhere_private.invites set enabled=false,version=version+1 where trip_id=p_trip;
  update public.join_requests set status='rejected' where trip_id=p_trip and status='pending';
  update public.trips set deleted_at=clock_timestamp(),archived=true,version=version+1 where id=p_trip;
  update public.participants set active=false where trip_id=p_trip and active;
end;
$$;
revoke all on function public.ew_delete_trip(uuid,integer,bigint) from public,anon;
grant execute on function public.ew_delete_trip(uuid,integer,bigint) to authenticated;
NOTIFY pgrst, 'reload schema';
commit;
