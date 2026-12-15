begin;
-- Share only the validated appearance identifier, never the destination
-- profile, planning brief, budget, sources or other private trip settings.
create or replace function public.ew_shared_itinerary(p_token text,p_guest_token text default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare resolved_token text:=elsewhere_private.ew_share_token(p_token); result jsonb; friendly text; appearance text;
begin
  result:=elsewhere_private.ew_shared_itinerary(resolved_token,p_guest_token);
  select s.slug,case when t.destination_profile->>'theme' in ('classic','tropical','alpine','urban','woodland','desert','countryside','heritage','winter') then t.destination_profile->>'theme' else 'classic' end
    into friendly,appearance from elsewhere_private.itinerary_shares s join public.trips t on t.id=s.trip_id where s.token=resolved_token;
  return jsonb_set(result,'{trip,appearance_theme}',to_jsonb(appearance))||jsonb_build_object('share_slug',friendly);
end $$;
notify pgrst,'reload schema';
commit;
