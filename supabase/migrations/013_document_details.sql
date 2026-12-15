-- Edit display metadata without changing the underlying stored file.
begin;
alter table public.documents add column version integer not null default 1 check(version > 0);

-- Linking/unlinking through other functions must invalidate an open editor too.
create function public.ew_document_details_version() returns trigger
language plpgsql set search_path='' as $$
begin
  if row(new.filename,new.kind,new.date,new.place_id,new.private)
    is distinct from row(old.filename,old.kind,old.date,old.place_id,old.private) then
    new.version:=old.version+1;
  else new.version:=old.version; end if;
  return new;
end $$;
create trigger ew_document_details_version before update on public.documents
  for each row execute function public.ew_document_details_version();
revoke all on function public.ew_document_details_version() from public,anon,authenticated;

create function public.ew_update_document(p_id uuid,p_version integer,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d public.documents; selected_place uuid; selected_date date; file_name text; keep_private boolean;
begin
  select * into d from public.documents where id=p_id for update;
  if not found or auth.uid() is null or d.uploader_id<>auth.uid() then
    raise exception 'Only the uploader can edit this document.' using errcode='42501';
  end if;
  if d.version is distinct from p_version then
    raise exception 'This document changed. Close this editor, refresh the page and review its latest details.' using errcode='40001';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or not (p_data ?& array['filename','kind','date','place_id','private']) then
    raise exception 'Provide the document name, category, date, place and sharing choice.';
  end if;
  file_name:=trim(p_data->>'filename');
  if file_name is null or length(file_name) not between 1 and 240 then raise exception 'Enter a document name of up to 240 characters.'; end if;
  if coalesce(p_data->>'kind','') not in ('tickets','bookings','ids','other') then raise exception 'Choose a document category.'; end if;
  if jsonb_typeof(p_data->'private') is distinct from 'boolean' then raise exception 'Choose whether to keep this document private.'; end if;
  keep_private:=(p_data->>'private')::boolean;
  if nullif(p_data->>'date','') is not null and (p_data->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Choose a valid document date.'; end if;
  selected_date:=nullif(p_data->>'date','')::date;
  selected_place:=nullif(p_data->>'place_id','')::uuid;
  -- Owners retain metadata access after leaving. Attaching a different place
  -- requires current membership; retaining/removing an existing link does not.
  if selected_place is not null and selected_place is distinct from d.place_id then
    perform public.ew_require_member(d.trip_id);
    if not exists(select 1 from public.places where id=selected_place and trip_id=d.trip_id and not deleted and category<>'transport') then
      raise exception 'Choose an available place from this document’s trip.';
    end if;
  end if;
  update public.documents set filename=file_name,kind=p_data->>'kind',date=selected_date,
    place_id=selected_place,private=keep_private where id=d.id returning * into d;
  -- An uploaded trip cover must remain shared. Making it private also removes
  -- the cover reference; the file itself stays available to its uploader.
  if keep_private then
    update public.trips set banner='{}',version=version+1
      where id=d.trip_id and banner->>'kind'='upload' and banner->>'document_id'=d.id::text;
  end if;
  return to_jsonb(d);
end $$;
revoke all on function public.ew_update_document(uuid,integer,jsonb) from public,anon;
grant execute on function public.ew_update_document(uuid,integer,jsonb) to authenticated;
commit;
