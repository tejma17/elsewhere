// Send only record fields to the database. Search hints/provider labels stay in
// the preview. Repeated visits share a place but keep independent entry records.
export function planPayload(rows) {
  const groups = new Map();
  const result = rows.map((row, index) => {
    const client_id = row.client_id || `s${index + 1}`;
    const key =
      row.place_id ||
      JSON.stringify([
        row.title.trim().toLowerCase(),
        (row.location_hint || "").trim().toLowerCase(),
        row.lat ?? null,
        row.lng ?? null,
      ]);
    if (!groups.has(key)) groups.set(key, { ref: client_id, tags: new Map() });
    const group = groups.get(key);
    for (const tag of row.tags || []) group.tags.set(tag.toLowerCase(), tag);
    if (
      group.tags.size > 12 ||
      [...group.tags.values()].join(", ").length > 300
    )
      throw new Error(
        `Repeated visits to ${row.title} share place tags. Keep their combined tags to 12 and 300 characters.`,
      );
    return {
      client_id,
      place_ref: group.ref,
      place_id: row.place_id || null,
      ...(row.place_version ? { place_version: row.place_version } : {}),
      ...(row.entry_id
        ? { entry_id: row.entry_id, entry_version: row.entry_version }
        : {}),
      title: row.title.trim(),
      category: row.category,
      notes: row.notes || "",
      date: row.date || null,
      time: row.time || null,
      duration:
        row.duration === "" || row.duration == null
          ? null
          : Number(row.duration),
      arrival_date: row.arrival_date || null,
      arrival_time: row.arrival_time || null,
      departure_timezone: row.departure_timezone || "",
      arrival_timezone: row.arrival_timezone || "",
      lat: row.lat ?? null,
      lng: row.lng ?? null,
      tags: group.tags,
    };
  });
  return result.map((row) => ({ ...row, tags: [...row.tags.values()] }));
}
