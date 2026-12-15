// Pins share the website's lat/lng fields. No addresses or map URLs are stored.
export function placeCoordinates(value, label = "This place") {
  if (value.lat === undefined && value.lng === undefined) return {};
  if (value.lat === null && value.lng === null) return { lat: null, lng: null };
  if (!Number.isFinite(value.lat) || !Number.isFinite(value.lng) ||
      Math.abs(value.lat) > 90 || Math.abs(value.lng) > 180) {
    throw new Error(`${label}: provide both latitude (-90 to 90) and longitude (-180 to 180) as numbers, or leave both blank.`);
  }
  return { lat: value.lat, lng: value.lng };
}

export const mapCompletionGuide = `MAP COMPLETION: Before calling a saved itinerary complete, call check_trip_map. When maps are enabled, resolve every unlocated place (including stays and Ideas) with the host's map/search tools, checking the exact venue and locality. Update the returned existing place_id with update_place_location, its fresh expected_version and both verified numeric lat/lng; never reimport or recreate stops. Recheck after corrections. Report pinned/total places and name any unresolved places with the actual reason (ambiguous venue, no verified coordinates or search unavailable). A successful save alone does not mean map work is finished. Never invent coordinates, use a town centre for a venue or repeat the same failed lookup indefinitely. Keep unresolved places name-only. Respect an explicit map-off setting and say the map is disabled. This checks pin coverage, not venue accuracy or road routes.`;

const hasPin = place => Number.isFinite(place.lat) && Number.isFinite(place.lng)
  && Math.abs(place.lat) <= 90 && Math.abs(place.lng) <= 180;

// Count unique active places, not repeated visits. The caller must supply a
// fresh, membership-checked snapshot; this helper grants no additional access.
export function tripMapStatus(snapshot) {
  const places = (snapshot.places || []).filter(place => !place.deleted);
  const entries = (snapshot.entries || []).filter(entry => !entry.deleted);
  const enabled = snapshot.trip.maps_enabled === true;
  const missing = places.filter(place => !hasPin(place));
  const status = !enabled ? "map_disabled" : !places.length ? "no_places" : missing.length ? "needs_coordinates" : "complete";
  return {
    status, enabled, total_places: places.length, located_places: places.length - missing.length,
    coordinates_complete: places.length > 0 && !missing.length,
    follow_up_required: enabled && missing.length > 0,
    check_tool: "check_trip_map", check_arguments: { trip_id: snapshot.trip.id },
    unlocated_places: missing.map(place => ({
      place_id: place.id, expected_version: place.version, title: place.title, category: place.category,
      dates: [...new Set(entries.filter(entry => entry.place_id === place.id && entry.date).map(entry => entry.date))].sort(),
      destination_context: snapshot.trip.destinations || "",
    })),
    next_action: status === "map_disabled" ? "Maps are disabled for this trip. Respect that setting; do not claim its map is complete or enable it without a request."
      : status === "no_places" ? "No saved places to pin yet. Save the agreed stops before the final map check."
      : missing.length ? `${missing.length} of ${places.length} places still need coordinates. Verify each exact place and locality with host map/search, then use update_place_location with its returned ID/version and both coordinates. Call check_trip_map again. If search is unavailable or ambiguous, report these places as unresolved; never invent a pin or claim every place is mapped.`
      : `All ${places.length} saved places have pin coordinates. Report ${places.length}/${places.length} pinned. Coverage does not verify venue identity or calculate road routes.`,
  };
}
