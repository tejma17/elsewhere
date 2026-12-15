-- Profile pictures are shared only with signed-in participants, never public
-- itinerary visitors. Only the current uploaded photo can be read by a peer.
begin;

create function public.ew_can_read_profile_photo(p_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles profile
    join public.participants person on person.user_id=profile.id and person.active
    join public.participants viewer on viewer.trip_id=person.trip_id and viewer.user_id=auth.uid() and viewer.active
    join public.trips trip on trip.id=person.trip_id and trip.deleted_at is null
    where profile.avatar_path=p_path and p_path<>''
  );
$$;
revoke all on function public.ew_can_read_profile_photo(text) from public,anon;
grant execute on function public.ew_can_read_profile_photo(text) to authenticated;

drop policy ew_profile_photo_read on storage.objects;
create policy ew_profile_photo_read on storage.objects for select to authenticated
  using(bucket_id='profile-photos' and (
    split_part(name,'/',1)=auth.uid()::text or public.ew_can_read_profile_photo(name)
  ));

alter function public.ew_snapshot(uuid) rename to ew_snapshot_before_participant_photos;
revoke all on function public.ew_snapshot_before_participant_photos(uuid) from public,anon,authenticated;
create function public.ew_snapshot(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  result:=public.ew_snapshot_before_participant_photos(p_trip);
  return jsonb_set(result,'{participants}',coalesce((
    select jsonb_agg(person || jsonb_build_object(
      'avatar_path',case when (person->>'active')::boolean then profile.avatar_path else '' end,
      'avatar_url',case when (person->>'active')::boolean and photo.url ~ '^https://([A-Za-z0-9-]+\.)*googleusercontent\.com/[^[:space:]]*$' then photo.url else '' end
    ) order by ordinal)
    from jsonb_array_elements(result->'participants') with ordinality as people(person,ordinal)
    join public.profiles profile on profile.id=(person->>'user_id')::uuid
    join auth.users account on account.id=profile.id
    cross join lateral (select coalesce(nullif(account.raw_user_meta_data->>'avatar_url',''),account.raw_user_meta_data->>'picture','') as url) photo
  ),'[]'::jsonb));
end;
$$;
revoke all on function public.ew_snapshot(uuid) from public,anon;
grant execute on function public.ew_snapshot(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
