/* Development-only integration with the real vendored Supabase browser SDK.
   All provider responses are synthetic; no live Google/Supabase credentials. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const base = process.env.TEST_URL || "http://127.0.0.1:4173";
const waitUntil = async predicate => {
  const until = Date.now() + 6000;
  while (!predicate() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 20));
  assert(predicate(), "Background account preparation did not finish");
};
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  role: "authenticated",
  email: "synthetic@example.test",
  app_metadata: { provider: "google", providers: ["google"] },
  user_metadata: { full_name: "Synthetic Traveler" },
  identities: [
    { provider: "google", identity_data: { sub: "synthetic-google-user" } },
  ],
};
const encode = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const access = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, aud: "authenticated", role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic-signature`;
(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : {}),
  });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.addInitScript(() => {
      for (const owner of ["visitor", "account:11111111-1111-4111-8111-111111111111"])
        for (const scope of ["site", "trip"])
          localStorage.setItem(`elsewhere:tour:v3:${owner}:${scope}`, JSON.stringify({status:"skipped"}));
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let handoffs = 0,
      status = 0,
      authorization = null,
      profile = {
        id: user.id,
        display_name: "Traveler",
        avatar_path: "",
        version: 1,
      };
    await page.route(`${base}/config.js`, (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: 'export const config = {supabaseUrl:"https://drive-test.supabase.co",supabasePublishableKey:"synthetic-public-key",geoapifyKey:""};',
      }),
    );
    await page.route("https://drive-test.supabase.co/**", async (r) => {
      const req = r.request(),
        url = new URL(req.url());
      const headers = {
        "access-control-allow-origin": base,
        "access-control-allow-headers":
          "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
        "access-control-allow-methods": "GET,POST,OPTIONS",
      };
      const send = (body) =>
        r.fulfill({
          headers,
          contentType: "application/json",
          body: JSON.stringify(body),
        });
      if (req.method() === "OPTIONS")
        return r.fulfill({ status: 204, headers });
      if (url.pathname === "/auth/v1/token")
        return send({
          access_token: access,
          refresh_token: "synthetic-app-refresh",
          expires_in: 3600,
          token_type: "bearer",
          provider_token: "synthetic-provider-access",
          provider_refresh_token: "synthetic-provider-refresh",
          user,
        });
      if (url.pathname === "/auth/v1/user") return send(user);
      if (url.pathname === "/auth/v1/authorize") {
        authorization = url;
        return r.fulfill({
          contentType: "text/html",
          body: "<p>Synthetic OAuth redirect</p>",
        });
      }
      if (url.pathname === "/functions/v1/drive") {
        if (url.searchParams.get("action") === "connect") {
          handoffs++;
          assert.equal(
            req.postDataJSON().refreshToken,
            "synthetic-provider-refresh",
          );
        } else {
          assert.equal(url.searchParams.get("action"), "status");
          status++;
        }
        return send({ connected: true });
      }
      if (url.pathname === "/rest/v1/rpc/ew_my_profile") return send(profile);
      if (url.pathname === "/rest/v1/rpc/ew_update_profile") {
        const data = req.postDataJSON();
        assert.equal(data.p_version, profile.version);
        profile = {
          ...profile,
          display_name: data.p_name,
          version: profile.version + 1,
        };
        return send(profile);
      }
      if (url.pathname === "/rest/v1/rpc/ew_trip_totals") return send({});
      if (url.pathname.startsWith("/rest/v1/")) return send([]);
      throw new Error(`Unexpected synthetic request ${url.pathname}`);
    });
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("synthetic-pkce-started")) {
        localStorage.setItem(
          "sb-drive-test-auth-token-code-verifier",
          JSON.stringify("synthetic-verifier"),
        );
        sessionStorage.setItem("synthetic-pkce-started", "yes");
      }
    });
    await page.goto(`${base}/auth/callback?code=synthetic-code`);
    await page.locator(".profile-trigger").waitFor();
    await waitUntil(() => handoffs === 1);
    assert.equal(handoffs, 1);
    assert.equal(await page.locator(".sample-bar").count(), 0);
    const persisted = await page.evaluate(() =>
      JSON.stringify({ ...localStorage }),
    );
    assert(!persisted.includes("synthetic-provider"));
    assert(persisted.includes("synthetic-app-refresh"));
    await page.locator(".profile-trigger").click();
    await page.locator('[data-action="view-profile"]').click();
    assert.equal(
      await page.locator('dialog [name="email"]').inputValue(),
      user.email,
    );
    await page.locator('dialog [name="display_name"]').fill("Custom Traveler");
    await page.locator('dialog button[type="submit"]').click();
    await page.waitForFunction(() => !document.querySelector("dialog").open);
    await page.reload();
    await page.locator(".profile-trigger").waitFor();
    assert.equal(handoffs, 1);
    await waitUntil(() => status >= 1);
    assert(status >= 1);
    await page.waitForFunction(() => document.querySelector(".profile-menu-heading strong")?.textContent === "Custom Traveler");
    assert.equal(
      await page.locator(".profile-menu-heading strong").textContent(),
      "Custom Traveler",
    );
    await page.locator('a[href="/uploads"]').click();
    await page.locator(".document-storage-note summary").click();
    await page.locator('[data-action="reconnect-drive"]').waitFor();
    await page.locator('[data-action="reconnect-drive"]').click();
    await page.waitForURL(
      "https://drive-test.supabase.co/auth/v1/authorize?**",
    );
    assert.equal(authorization.searchParams.get("provider"), "google");
    assert.equal(authorization.searchParams.get("access_type"), "offline");
    assert.equal(authorization.searchParams.get("prompt"), "select_account consent");
    assert(
      authorization.searchParams
        .get("scopes")
        .includes("https://www.googleapis.com/auth/drive.file"),
    );
    // Every login offers account selection; only Drive reconnect forces consent.
    await page.goto(base);
    await page.evaluate(() => localStorage.clear());
    await page.locator(".profile-trigger").click();
    await page.locator('[data-action="view-profile"]').click();
    assert.equal(
      await page.locator('dialog [name="email"]').inputValue(),
      user.email,
    );
    await page.locator('dialog [name="display_name"]').fill("Custom Traveler");
    await page.locator('dialog button[type="submit"]').click();
    await page.waitForFunction(() => !document.querySelector("dialog").open);
    await page.reload();
    await page.locator('[data-action="sign-in"]').last().waitFor();
    ((authorization = null),
      (profile = {
        id: user.id,
        display_name: "Traveler",
        avatar_path: "",
        version: 1,
      }));
    await page.locator('[data-action="sign-in"]').last().click();
    await page.waitForURL(
      "https://drive-test.supabase.co/auth/v1/authorize?**",
    );
    assert.equal(authorization.searchParams.get("access_type"), "offline");
    assert.equal(authorization.searchParams.get("prompt"), "select_account");
    assert.deepEqual(errors, []);
    console.log(
      "Real Supabase SDK PKCE callback, in-memory Google token handoff, session scrubbing, reload, account selection on sign-in, and Drive reconnect consent passed (synthetic providers).",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
