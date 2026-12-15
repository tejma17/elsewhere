-- Public plans reveal only whether a shared attachment exists at a stop.
-- File metadata and downloads still require authenticated trip membership.
begin;
create or replace function public.ew_shared_itinerary(p_token text,p_guest_token text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare resolved_token text:=elsewhere_private.ew_share_token(p_token); result jsonb; friendly text; appearance text; t uuid; targets jsonb;
begin
  result:=elsewhere_private.ew_shared_itinerary(resolved_token,p_guest_token);
  select s.trip_id,s.slug,case when x.destination_profile->>'theme' in ('classic','tropical','alpine','urban','woodland','desert','countryside','heritage','winter') then x.destination_profile->>'theme' else 'classic' end
    into t,friendly,appearance from elsewhere_private.itinerary_shares s join public.trips x on x.id=s.trip_id where s.token=resolved_token;
  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'id',id) order by kind,id),'[]'::jsonb) into targets from (
    select 'place'::text as kind,(p->>'id')::uuid as id from jsonb_array_elements(result->'places') p
      where exists(select 1 from public.documents d where d.trip_id=t and d.status='ready' and not d.private and not d.removed_from_trip
        and (d.place_id=(p->>'id')::uuid or exists(select 1 from public.document_links l where l.trip_id=t and l.document_id=d.id and l.place_id=(p->>'id')::uuid)))
    union all
    select 'transport',(l->>'id')::uuid from jsonb_array_elements(result->'transports') l
      where exists(select 1 from public.document_links a join public.documents d on d.id=a.document_id and d.trip_id=a.trip_id
        where a.trip_id=t and a.transport_id=(l->>'id')::uuid and d.status='ready' and not d.private and not d.removed_from_trip)
  ) attached;
  return jsonb_set(result,'{trip,appearance_theme}',to_jsonb(appearance))||jsonb_build_object('share_slug',friendly,'booking_targets',targets);
end $$;

create function public.ew_shared_booking_documents(p_token text,p_kind text,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare plan jsonb; t uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to view bookings.' using errcode='42501';end if;
  plan:=public.ew_shared_itinerary(p_token);
  t:=(plan->'trip'->>'id')::uuid;
  perform public.ew_require_member(t);
  if p_kind not in ('place','transport') or not exists(select 1 from jsonb_array_elements(plan->'booking_targets') a where a->>'kind'=p_kind and a->>'id'=p_id::text) then
    raise exception 'This booking is no longer available. Refresh the itinerary and try again.';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'filename',d.filename,'mime',d.mime,'backend',d.backend,'path',d.path) order by d.created_at,d.id)
    from public.documents d where d.trip_id=t and d.status='ready' and not d.private and not d.removed_from_trip
      and ((p_kind='place' and d.place_id=p_id) or exists(select 1 from public.document_links l where l.trip_id=t and l.document_id=d.id
        and ((p_kind='place' and l.place_id=p_id) or (p_kind='transport' and l.transport_id=p_id))))),'[]'::jsonb);
end $$;
revoke all on function public.ew_shared_booking_documents(text,text,uuid) from public,anon;
grant execute on function public.ew_shared_booking_documents(text,text,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
