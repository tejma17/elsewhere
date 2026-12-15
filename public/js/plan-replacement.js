export function hasItinerary(snapshot) {
  return snapshot.entries.some(row=>!row.deleted)||
    (snapshot.transports||[]).some(row=>!row.deleted)||
    snapshot.days.some(day=>day.notes?.trim());
}

// Guard the locally reviewed plan when there is no server content revision.
export const planRevision = s => JSON.stringify([s.trip,s.days,s.places,s.entries,s.transports||[]]);
export const replacementGuard = s => ({version:s.trip.version,content_version:s.trip.content_version||0,plan:planRevision(s)});
export const replacementRows = rows => rows.map(({entry_id,entry_version,...row})=>row);
