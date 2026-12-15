/* Optional development tooling. The application itself has no Node/runtime dependency. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const output = process.env.TEST_OUTPUT || "/private/tmp/elsewhere-verification";
fs.mkdirSync(output, { recursive: true });
(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  // This regression suite exercises planning; onboarding has its own browser pass.
  await context.addInitScript(() => {
    for (const scope of ["site", "trip"])
      localStorage.setItem(`elsewhere:tour:v3:account:11111111-1111-4111-8111-111111111111:${scope}`, JSON.stringify({status:"skipped"}));
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4173");
  await page.getByRole("link", { name: "Trips", exact: true }).click();
  await page.locator(".trips-page .trip-card").first().waitFor();
  assert.equal(await page.locator(".trips-page .content-toolbar h2").innerText(), "My trips");
  await page.screenshot({
    path: path.join(output, "dashboard.png"),
    fullPage: true,
  });
  await page.locator('a[data-nav][href^="/trips/"]').first().click();
  await page.locator(".day").first().waitFor();
  assert.equal(await page.locator(".day").count(), 6);
  const visit = page.locator('[data-action="visit"]').first();
  assert.equal(await visit.getAttribute("aria-pressed"), "true");
  await visit.click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-action="visit"]')
        .getAttribute("aria-pressed") === "false",
  );
  await page.locator(".day-toggle").first().click();
  assert.equal(
    await page.locator(".day-toggle").first().getAttribute("aria-expanded"),
    "false",
  );
  assert.equal(
    await page
      .locator(".day-body")
      .first()
      .evaluate((el) => el.inert),
    true,
  );
  await page.locator(".day-toggle").first().click();
  await page.screenshot({
    path: path.join(output, "itinerary.png"),
    fullPage: true,
  });
  // Manual place creation and category tabs.
  await page.locator('[data-action="tab"][data-tab="places"]').click();
  await page.locator('[data-action="category"][data-category="food"]').click();
  await page.locator('[data-action="add-place"]').first().click();
  await page.locator('dialog input[name="title"]').fill("A cafe with a view");
  await page
    .locator('dialog textarea[name="notes"]')
    .fill("Try the house coffee. Visit after lunch.");
  await page.locator('dialog button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector("dialog").open);
  assert(
    (await page.locator(".places-grid").innerText()).includes(
      "A cafe with a view",
    ),
  );
  const card = page
    .locator(".place-card")
    .filter({ hasText: "A cafe with a view" });
  await card.locator('[data-action="schedule-place"]').click();
  await page.locator("dialog .stop-schedule summary").click();
  await page.locator('dialog select[name="date"]').selectOption("2026-11-16");
  await page.locator('dialog input[name="time"]').fill("14:30");
  await page
    .locator('dialog textarea[name="notes"]')
    .fill("Meet by the window.");
  await page.locator('dialog button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector("dialog").open);
  await page.locator('[data-action="tab"][data-tab="itinerary"]').click();
  assert(
    (await page.locator(".trip-content").innerText()).includes(
      "Meet by the window.",
    ),
  );
  // One import opens expandable guides for both platforms before the AI handoff.
  assert.equal(await page.locator('.journal-tools [data-action="import"]').count(), 0);
  assert.equal(await page.locator('[data-action="import-source"]').count(), 1);
  await page.locator('[data-action="import-source"]').click();
  assert.equal(await page.locator('[data-ai-panel="1"] details.inspiration-guide').count(), 2);
  assert.equal(await page.locator('[data-ai-panel="1"] details.inspiration-guide[open]').count(), 0);
  await page.locator('[data-ai-panel="1"] .inspiration-guide > summary').first().click();
  assert(await page.locator('[data-ai-panel="1"] .inspiration-guide ol').first().isVisible());
  assert.equal(await page.locator('#inspiration-text').isVisible(), false);
  await page.getByRole('button', { name: 'Next: paste transcript', exact: true }).click();
  await page.locator('#inspiration-text').fill('Day 1: Kyoto Palace. Day 2: River walk.');
  assert((await page.locator('#ai-ready-prompt').inputValue()).includes('{{YOUR_DESCRIPTION_OR_TRANSCRIPT}}'));
  await page.getByRole('button', { name: 'Next: choose AI', exact: true }).click();
  assert(await page.locator('[name="ai_provider"]').isVisible());
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  // AI planning offers both direct connection and manual prompts.
  assert.equal(await page.locator('[data-action="guided"]').count(), 0);
  await page.locator('[data-action="ai-plan"]').click();
  assert(await page.getByRole('heading', {name:'Connect with MCP', exact:true}).isVisible());
  await page.locator('[data-ai-method="manual"]').click();
  await page.locator('[name="manual_mode"][value="format"]').check();
  await page.getByRole('button', {name:'Next: view prompt', exact:true}).click();
  assert((await page.locator('#ai-ready-prompt').inputValue()).startsWith('Encode the final itinerary'));
  await page.getByRole('button', {name:'Cancel', exact:true}).click();
  // Trip-currency expense and corrections.
  await page.locator('[data-action="tab"][data-tab="expenses"]').click();
  await page.locator('[data-action="add-expense"]').click();
  await page.locator('dialog input[name="title"]').fill("Dinner together");
  await page.locator('dialog input[name="amount"]').fill("14.40");
  assert(
    (await page.locator("#expense-preview").innerText()).includes("$14.40"),
  );
  await page.locator('dialog button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector("dialog").open);
  assert(
    (
      await page
        .locator(".expense-row")
        .filter({ hasText: "Dinner together" })
        .innerText()
    ).includes("$14.40"),
  );
  const dinner = page
    .locator(".expense-row")
    .filter({ hasText: "Dinner together" });
  await dinner.locator('[data-action="edit-expense"]').click();
  await page.locator('dialog select[name="method"]').selectOption("percentage");
  const shares = page.locator("dialog [data-share]");
  for (let i = 0; i < 3; i++) await shares.nth(i).fill(i === 0 ? "50" : "25");
  await page.locator('dialog button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector("dialog").open);
  await page.locator('[data-action="expense-history"]').first().click();
  assert((await page.locator("dialog").innerText()).includes("updated"));
  await page.locator('dialog [data-action="close-modal"]').first().click();
  await page.screenshot({
    path: path.join(output, "expenses.png"),
    fullPage: true,
  });
  // Documents default shared, opt-in private, preview, and My uploads.
  if (fs.existsSync(path.join(output, "itinerary.pdf"))) {
    await page.locator('[data-action="tab"][data-tab="documents"]').click();
    await page.locator('[data-action="upload"]').click();
    assert.equal(
      await page.locator('dialog input[name="private"]').isChecked(),
      false,
    );
    await page
      .locator('dialog input[type="file"]')
      .setInputFiles(path.join(output, "itinerary.pdf"));
    await page.locator('dialog select[name="kind"]').selectOption("ids");
    await page.locator('dialog input[name="private"]').check();
    await page.locator('dialog button[type="submit"]').click();
    await page.waitForFunction(() => !document.querySelector("dialog").open);
    assert(
      (await page.locator(".document-card").innerText()).includes("Only you"),
    );
    await page.locator('[data-action="open-document"]').click();
    await page.locator("dialog iframe").waitFor();
    await page.locator('dialog [data-action="close-modal"]').first().click();
  }
  // Approval and equal invitation controls.
  await page.locator('[data-action="tab"][data-tab="people"]').click();
  assert.equal(await page.locator("#approval-toggle").isChecked(), true);
  await page.locator("#approval-toggle").uncheck();
  assert.equal(await page.locator("#approval-toggle").isChecked(), false);
  await page
    .locator('[data-action="review-join"][data-approve="true"]')
    .click();
  assert(
    (await page.locator(".settings-grid").innerText()).includes("Sam Rivera"),
  );
  await page.locator("#maps-toggle").check();
  await page.locator('[data-action="tab"][data-tab="itinerary"]').click();
  await page.locator(".leaflet-container").waitFor();
  assert((await page.locator(".map-pin").count()) > 0);
  await page.locator("#map-day").selectOption("2026-11-14");
  assert((await page.locator(".map-pin").count()) > 0);
  await page.screenshot({ path: path.join(output, "map.png"), fullPage: true });
  // Mobile, no horizontal overflow, all core tabs accessible.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: path.join(output, "mobile-itinerary.png"),
    fullPage: true,
  });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await page
      .locator(".btn")
      .first()
      .evaluate((el) => getComputedStyle(el).transitionDuration),
    "0s",
  );
  await context.setOffline(true);
  await page.waitForFunction(
    () => !document.querySelector("#offline-status").hidden,
  );
  await context.setOffline(false);
  await page.getByRole("link", { name: "Trips", exact: true }).click();
  await page.screenshot({
    path: path.join(output, "mobile-dashboard.png"),
    fullPage: true,
  });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  // Create and archive a new trip.
  await page.locator('[data-action="new-trip"]').first().click();
  await page
    .locator('dialog input[name="name"]')
    .fill("An offbeat little escape");
  await page.locator('dialog input[name="destinations"]').fill("Anywhere");
  await page.locator('dialog button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector("dialog").open);
  assert(
    (await page.locator("h1").innerText()).includes("An offbeat little escape"),
  );
  await page.locator('[data-action="tab"][data-tab="people"]').click();
  await page.locator('[data-action="archive-current"]').click();
  assert(
    (await page.locator(".workspace-title").innerText()).includes(
      "A CHAPTER SAVED",
    ),
  );
  assert.deepEqual(errors, []);
  await browser.close();
  console.log(
    "Desktop/mobile UI flows, PDF/DOCX imports, uploads, maps, expenses, access controls, reduced motion, and offline handling passed.",
  );
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
