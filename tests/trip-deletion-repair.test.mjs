import {supabasePlatformSql,applyTestMigration} from './fixtures/supabase-platform.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";

test("repair a missing document migration, then delete safely without losing uploads", async () => {
  if (!process.env.PGLITE_MODULE) throw new Error("Set PGLITE_MODULE to the installed PGlite module.");
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE));
  const db = new PGlite();
  const owner = "11111111-1111-4111-8111-111111111111";
  const outsider = "22222222-2222-4222-8222-222222222222";
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  const repairName = "024_document_version_repair.sql";
  const as = async id => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role authenticated");
  };
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz);
create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),created_at timestamptz default now(),updated_at timestamptz default now(),user_agent text,ip inet);
      create table auth.oauth_clients(id uuid primary key,client_name text,deleted_at timestamptz);
      create table auth.oauth_consents(user_id uuid references auth.users(id),client_id uuid references auth.oauth_clients(id),granted_at timestamptz default now(),revoked_at timestamptz,primary key(user_id,client_id));
      create table auth.oauth_authorizations(authorization_id text primary key,user_id uuid,client_id uuid,status text);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
      grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;
      create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
      alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;`);
    // The current migration set schedules workers; PGlite has no pg_cron worker.
    await db.exec(supabasePlatformSql);
    const migrationNames = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
    // Reproduce the original broken schema before the repair. Later activity
    // triggers also require document versions, so install them after repairing.
    for (const name of migrationNames.filter(name => Number(name.slice(0, 3)) < 24)) {
      if (name !== "013_document_details.sql")
        await applyTestMigration(db,new URL(name, migrations));
    }
    await db.query("insert into auth.users(id) values($1),($2)", [owner, outsider]);
    await as(owner);
    const trip = (await db.query("select public.ew_create_trip($1) as id", [{ name: "Deletion regression", destinations: "Kyoto", start_date: "2031-01-01", end_date: "2031-01-03", currency: "INR", timezone: "Asia/Tokyo" }])).rows[0].id;
    const doc = (await db.query("select public.ew_register_document($1,$2) as doc", [trip, { filename: "Ticket.pdf", mime: "application/pdf", byte_size: 100, kind: "tickets", private: true }])).rows[0].doc;
    await db.exec("reset role");
    await db.query("update public.documents set status='ready' where id=$1", [doc.id]);
    const revision = async () => (await db.query("select version,content_version from public.trips where id=$1", [trip])).rows[0];
    let before = await revision();
    const remove = () => db.query("select public.ew_delete_trip($1,$2,$3)", [trip, before.version, before.content_version]);
    await as(owner);
    await assert.rejects(remove, error => error.code === "42703");
    assert.equal((await db.query("select deleted_at from public.trips where id=$1", [trip])).rows[0].deleted_at, null);
    await db.exec("reset role");
    const repair = await readFile(new URL(repairName, migrations), "utf8");
    await db.exec(repair);
    await db.exec(repair); // Repeatable on both repaired and complete installations.
    assert.equal((await db.query("select version from public.documents where id=$1", [doc.id])).rows[0].version, 1);
    assert.equal((await revision()).content_version, before.content_version);
    for (const name of migrationNames.filter(name => Number(name.slice(0, 3)) > 24))
      await applyTestMigration(db,new URL(name, migrations));
    before = await revision();
    await as(outsider);
    await assert.rejects(remove, error => error.code === "42501");
    assert.equal((await db.query("select * from public.documents where id=$1", [doc.id])).rows.length, 0);
    await as(owner);
    await assert.rejects(() => db.query("select public.ew_delete_trip($1,$2,$3)", [trip, before.version + 1, before.content_version]), error => error.code === "PT409");
    await remove();
    assert.equal((await db.query("select * from public.trips where id=$1", [trip])).rows.length, 0);
    const kept = (await db.query("select * from public.documents where id=$1", [doc.id])).rows[0];
    assert.equal(kept.removed_from_trip, true);
    assert.equal(kept.version, 2);
    assert.equal(kept.path, doc.path);
    assert.equal(kept.uploader_id, owner);
    assert.equal(kept.private, true);
    // The uploader can still edit retained metadata through My uploads.
    const values = { filename: "Retained ticket.pdf", kind: "tickets", date: null, place_id: null, private: true };
    const edited = (await db.query("select public.ew_update_document($1,$2,$3) as doc", [doc.id, kept.version, values])).rows[0].doc;
    assert.equal(edited.version, 3);
    await assert.rejects(() => db.query("select public.ew_update_document($1,$2,$3)", [doc.id, kept.version, values]), error => error.code === "PT409");
    await as(outsider);
    await assert.rejects(() => db.query("select public.ew_update_document($1,$2,$3)", [doc.id, edited.version, values]), error => error.code === "42501");
    await db.exec("reset role");
    assert((await db.query("select deleted_at is not null as deleted from public.trips where id=$1", [trip])).rows[0].deleted);
    assert.equal((await db.query("select count(*)::int as n from public.participants where trip_id=$1 and active", [trip])).rows[0].n, 0);
    assert.equal((await db.query("select enabled from elsewhere_private.invites where trip_id=$1", [trip])).rows[0].enabled, false);
  } finally { await db.close(); }
});
