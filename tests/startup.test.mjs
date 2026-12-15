import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
const source = (name) =>
  readFile(new URL(`../public/js/${name}.js`, import.meta.url), "utf8");
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const lazy = await import(
  `data:text/javascript;base64,${Buffer.from(await source("lazy-dialogs")).toString("base64")}`
);

test("home starts its photo early; direct trip loads skip it and fonts are nonblocking", async () => {
  const theme = await source("theme");
  for (const [path, preference] of [
    ["/", "dark"],
    ["/trips/123", "light"],
  ]) {
    const links = [],
      document = {
        documentElement: { dataset: {}, style: {} },
        querySelector: () => ({ setAttribute() {} }),
        createElement: () => ({
          addEventListener(event, fn) {
            this[event] = fn;
          },
        }),
        head: {
          append(link) {
            links.push(link);
          },
        },
      };
    vm.runInNewContext(theme, {
      document,
      location: { pathname: path },
      localStorage: { getItem: () => preference, setItem() {} },
      window: {},
      matchMedia: () => ({matches:true}),
    });
    assert.equal(document.documentElement.dataset.theme, "light");
    assert.equal(
      links.some((link) => link.as === "image"),
      path === "/",
    );
    const fonts = links.find((link) => link.rel === "stylesheet");
    assert.equal(fonts.media, "print");
    fonts.load();
    assert.equal(fonts.media, "all");
  }
});

test("dialogs are deferred, share one module load, and pass action arguments intact", async () => {
  let loads = 0,
    instances = 0;
  const calls = [],
    errors = [],
    gate = deferred();
  globalThis.document = {
    createElement: () => ({ setAttribute() {}, remove() {} }),
    getElementById: () => ({ prepend() {} }),
  };
  const dialogs = lazy.createLazyDialogs(
    { toast: (...args) => errors.push(args) },
    () => {
      loads++;
      return gate.promise;
    },
  );
  assert.equal(loads, 0);
  const first = dialogs.trip({ id: "trip" }),
    second = dialogs.expense({ id: "expense" });
  assert.equal(loads, 1);
  gate.resolve({
    createDialogs: () => {
      instances++;
      return {
        trip: (value) => calls.push(value.id),
        expense: (value) => calls.push(value.id),
      };
    },
  });
  await Promise.all([first, second]);
  await dialogs.preload();
  assert.equal(instances, 1);
  assert.equal(loads, 1);
  assert.deepEqual(calls, ["trip", "expense"]);
  assert.deepEqual(errors, []);
});

test("a failed dialog download can retry instead of keeping a rejected promise", async () => {
  const errors = [];
  let loads = 0,
    opens = 0;
  const dialogs = lazy.createLazyDialogs(
    { toast: (message) => errors.push(message) },
    async () => {
      if (++loads === 1) throw new Error("Offline");
      return { createDialogs: () => ({ join: () => opens++ }) };
    },
  );
  await dialogs.join();
  await dialogs.join();
  assert.equal(loads, 2);
  assert.equal(opens, 1);
  assert.deepEqual(errors, ["Offline"]);
});

test("startup returns before optional account checks; profile/Drive and trip/totals checks run concurrently", async () => {
  const text = await source("store");
  const body = text
    .slice(
      text.indexOf("export class RemoteStore"),
      text.indexOf("export async function createStore"),
    )
    .replace("export class", "class");
  const client = {
    auth: {
      async getSession() {
        return {
          data: { session: { user: { id: "user", user_metadata: {} } } },
        };
      },
      onAuthStateChange() {},
    },
  };
  const RemoteStore = new Function(
    "loadScript",
    "config",
    "authStorage",
    "localStorage",
    "offlineOwner",
    "navigator",
    "globalThis",
    "rememberOwner",
    "normalizeError",
    `${body}; return RemoteStore;`,
  )(
    async () => {},
    {},
    () => ({}),
    {},
    () => null,
    { onLine: true },
    { supabase: { createClient: () => client } },
    () => {},
    (error) => error,
  );
  const store = new RemoteStore(),
    profile = deferred(),
    drive = deferred();
  let profileStarted = false,
    driveStarted = false,
    initialized = false;
  store.loadProfile = async () => {
    profileStarted = true;
    await profile.promise;
  };
  store.connectDriveSession = async () => {
    driveStarted = true;
    await drive.promise;
  };
  const ready = store.init().then(() => {
    initialized = true;
  });
  await new Promise(setImmediate);
  assert.equal(initialized, true);
  assert.equal(profileStarted || driveStarted, false);
  const preparation = store.prepareAccount();
  assert(profileStarted && driveStarted);
  profile.resolve();
  drive.resolve();
  await ready;
  await preparation;
  const trips = deferred(),
    totals = deferred();
  let tripsStarted = false,
    totalsStarted = false;
  store.client.from = () => ({
    select: () => ({
      order: () => {
        tripsStarted = true;
        return trips.promise;
      },
    }),
  });
  store.rpc = (name) => {
    if (name === "my_trip_roles") return Promise.resolve({ trip: "admin" });
    assert.equal(name, "trip_totals");
    totalsStarted = true;
    return totals.promise;
  };
  const listing = store.listTrips();
  assert(tripsStarted && totalsStarted);
  trips.resolve({ data: [{ id: "trip" }], error: null });
  totals.resolve({ trip: "1200" });
  assert.deepEqual(await listing, [{ id: "trip", my_role: "admin", total_minor: "1200", _totalsLoading: false }]);
});
