import test from "node:test";
import assert from "node:assert/strict";
import { searchBanners } from "../public/js/banners.js";
import { coverPlaceName, pickTripCover, searchTripCovers } from "../mcp/trip-covers.mjs";
import { createTripService } from "../supabase/functions/mcp/service.mjs";

const photo = { kind: "commons", url: "https://upload.wikimedia.org/test/temple.jpg", source: "https://commons.wikimedia.org/wiki/File:Temple.jpg", title: "Temple.jpg", artist: "Example photographer", license: "CC BY-SA 4.0", license_url: "https://creativecommons.org/licenses/by-sa/4.0/" };
test("cover search works without a DOM and retains verified source/credit metadata", async () => {
  let requested;
  const info = { url: photo.url, descriptionurl: photo.source, mime: "image/jpeg", width: 1600, height: 900, extmetadata: { Artist: { value: '<a href="https://example.org">Artist &amp; Co &#169;</a>' }, LicenseShortName: { value: photo.license }, LicenseUrl: { value: photo.license_url } } };
  const results = await searchBanners("Sample destination for cover test", undefined, { fetcher: async (url, options) => {
    requested = { url: new URL(url), options };
    return Response.json({ query: { pages: { 1: { title: "File:Temple.jpg", index: 1, imageinfo: [info] }, 2: { title: "File:Portrait.jpg", imageinfo: [{ ...info, height: 2000 }] }, 3: { title: "File:Unsafe.jpg", imageinfo: [{ ...info, url: "https://untrusted.test/photo.jpg" }] } } } });
  } });
  assert.equal(results.length, 1);
  assert.equal(results[0].artist, "Artist & Co ©");
  assert.equal(results[0].license_url, photo.license_url);
  assert.equal(requested.url.hostname, "commons.wikimedia.org");
  assert.equal(requested.options.credentials, "omit");
  assert(!requested.options.headers?.Authorization);
});

test("automatic covers prefer a free destination photo, with recoverable empty and failed searches", async () => {
  const selected = await pickTripCover("  Hampi ", async (query) => {
    assert.equal(query, "Hampi");
    return [{ ...photo, title: "Hampi map.png" }, { ...photo, license: "All rights reserved" }, photo];
  });
  assert.equal(selected.status, "selected");
  assert.deepEqual(selected.photo, photo);
  assert.equal((await pickTripCover("Hampi", async () => [])).status, "unavailable");
  const failed = await pickTripCover("Hampi", async () => { throw new Error("provider error https://internal.test"); });
  assert.equal(failed.status, "unavailable");
  assert(!JSON.stringify(failed).includes("internal.test"));
});

test("cover queries use one main place and preserve multiword or compound place names", async () => {
  assert.equal(coverPlaceName("Dalhousie, Khajjiar, Himachal Pradesh"), "Dalhousie");
  assert.equal(coverPlaceName("Delhi → Manali → Kasol", "Manali mountain escape"), "Manali");
  assert.equal(coverPlaceName("New York and Boston"), "New York");
  assert.equal(coverPlaceName("Leh - Nubra - Pangong"), "Leh");
  assert.equal(coverPlaceName("Andaman and Nicobar Islands, India"), "Andaman and Nicobar Islands");
  assert.equal(coverPlaceName("Trinidad & Tobago"), "Trinidad & Tobago");
  for (const value of ["Dalhousie，Khajjiar", "Dalhousie، Khajjiar", "Dalhousie、Khajjiar", "Dalhousie&#44;Khajjiar", "Dalhousie%2CKhajjiar", "Dalhousie&Khajjiar", "Dalhousie+Khajjiar", "• Dalhousie\n• Khajjiar"]) {
    assert.equal(coverPlaceName(value), "Dalhousie");
  }
  let calls = 0;
  const result = await pickTripCover("Dalhousie & Khajjiar, Himachal Pradesh", async query => {
    calls++;
    assert.equal(query, "Dalhousie");
    return [photo];
  });
  assert.equal(calls, 1);
  assert.equal(result.keyword, "Dalhousie");
});

test("the actual photo-provider request contains one place even without the picker", async () => {
  const queries = [];
  await searchTripCovers("Manali, Kasol, Himachal Pradesh", { fetcher: async url => {
    queries.push(new URL(url).searchParams.get("gsrsearch"));
    return Response.json({ query: { pages: {} } });
  } });
  assert.deepEqual(queries, ["Manali filetype:bitmap"]);
});

test("trip creation survives photo failures; illustration mode performs no photo lookup", async () => {
  const writes = [];
  let searches = 0;
  const queries = [];
  const supabase = { async rpc(name, args) {
    if (name === "ew_mcp_write") { writes.push(args); return { data: { id: "created", status: "saved" } }; }
    return { data: {} };
  } };
  const service = createTripService({ supabase, user: { id: "user" }, siteUrl: "https://planner.example", findCovers: async query => { searches++; queries.push(query); throw new Error("Rate limited"); } });
  const args = { operation_id: "create-one", name: "Hampi", destinations: "Goa, Hampi, Karnataka", start_date: "2030-01-01", end_date: "2030-01-03", timezone: "Asia/Kolkata" };
  const result = await service.call("create_trip", args);
  assert(!result.isError);
  assert.equal(result.structuredContent.cover.status, "unavailable");
  assert.deepEqual(writes[0].p_data.banner, {});
  const plain = await service.call("create_trip", { ...args, operation_id: "create-two", cover_mode: "illustration" });
  assert.equal(plain.structuredContent.cover.status, "illustration");
  assert.equal(searches, 1);
  assert.deepEqual(queries, ["Hampi"]);
});

test("unrelated edits and failed replacements preserve the existing cover; nonmembers cannot trigger lookup", async () => {
  const writes = [];
  let searches = 0, denied = false;
  const queries = [];
  const trip = { id: "trip", name: "Hampi", destinations: "Hampi", start_date: "2030-01-01", end_date: "2030-01-03", timezone: "Asia/Kolkata", currency: "INR", version: 1, banner: photo };
  const supabase = { async rpc(name, args) {
    if (name === "ew_snapshot") return denied ? { error: { code: "42501", message: "Trip unavailable" } } : { data: { trip } };
    if (name === "ew_mcp_write") { writes.push(args.p_data); return { data: { id: trip.id, status: "saved" } }; }
    return { data: {} };
  } };
  const service = createTripService({ supabase, user: { id: "user" }, siteUrl: "https://planner.example", findCovers: async query => { searches++; queries.push(query); return []; } });
  const args = { operation_id: "edit-one", trip_id: trip.id, expected_version: 1, name: "Hampi with friends" };
  assert(!(await service.call("update_trip", args)).isError);
  assert.equal(searches, 0);
  assert.deepEqual(writes[0].banner, photo);
  assert(!(await service.call("update_trip", { ...args, operation_id: "edit-two", cover_keyword: "Goa, Hampi, Karnataka" })).isError);
  assert.equal(searches, 1);
  assert.deepEqual(queries, ["Hampi"]);
  assert.deepEqual(writes[1].banner, photo);
  denied = true;
  assert((await service.call("update_trip", { ...args, operation_id: "edit-three", cover_mode: "photo" })).isError);
  assert.equal(searches, 1);
});
