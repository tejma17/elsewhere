-- Recent trips means recently edited, including edits to related trip content.
begin;
alter table public.trips add column if not exists updated_at timestamptz;

-- Recover available historical activity without marking every old trip as new.
update public.trips t set updated_at=greatest(
  t.created_at,
  (select max(h.created_at) from public.change_log h where h.trip_id=t.id),
  (select max(p.created_at) from public.places p where p.trip_id=t.id),
  (select max(j.created_at) from public.transports j where j.trip_id=t.id),
  (select max(d.created_at) from public.documents d where d.trip_id=t.id)
) where t.updated_at is null;

alter table public.trips alter column updated_at set default clock_timestamp();
alter table public.trips alter column updated_at set not null;

-- Content edits already update trips.content_version through ew_content_changed.
-- One parent trigger therefore covers website, MCP and synced expense writes.
create or replace function public.ew_stamp_trip_edit() returns trigger
language plpgsql set search_path='' as $$
begin
  new.updated_at:=clock_timestamp();
  return new;
end;
$$;
drop trigger if exists ew_stamp_trip_edit on public.trips;
create trigger ew_stamp_trip_edit before update on public.trips
  for each row execute function public.ew_stamp_trip_edit();
revoke all on function public.ew_stamp_trip_edit() from public,anon,authenticated;

create index if not exists ew_trips_updated_at on public.trips(updated_at desc,id);
notify pgrst,'reload schema';
commit;
