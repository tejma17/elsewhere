import {
  escapeHtml as e,
  datesBetween,
  dateLabel,
  validDate,
  sumMinor,
  tripMoney,
  tripAmount,
  tripCurrency,
  money,
  tripClock,
} from "./domain.js";
import { icon } from "./icons.js";

export const EXPENSE_CATEGORIES = [
  ["food", "Food & drink", "#ffad72"],
  ["groceries", "Groceries", "#81c59e"],
  ["stays", "Stays", "#95b8ff"],
  ["transport", "Transport", "#72ddcf"],
  ["activities", "Experiences", "#bc9dff"],
  ["shopping", "Shopping", "#f09bd0"],
  ["essentials", "Travel essentials", "#f0cf71"],
  ["other", "Other", "#99b98c"],
  ["uncategorised", "Uncategorised", "#a3afc5"],
];
export const expenseCategory = (id) =>
  EXPENSE_CATEGORIES.find(([key]) => key === id) || EXPENSE_CATEGORIES.at(-1);
export const expenseCategoryIcon = (id) =>
  ({
    food: "coffee",
    groceries: "basket",
    stays: "bed",
    transport: "train",
    activities: "landmark",
    shopping: "bag",
    essentials: "file",
    other: "sparkle",
    uncategorised: "receipt",
  })[expenseCategory(id)[0]];
export function hasTripComparisons(history, snapshot) {
  return (
    history?.status === "ready" &&
    !snapshot.trip.archived &&
    new Set(
      [...(history.rows || []), snapshot.trip]
        .filter((trip) => !trip.archived)
        .map((trip) => trip.id),
    ).size >= 2
  );
}
const add = (a, b) => sumMinor([a, b]);
const average = (amount, count) =>
  Number((BigInt(amount) + BigInt(Math.floor(count / 2))) / BigInt(count || 1));
const percent = (amount, total) => (total ? (amount / total) * 100 : 0);
const shortDate = (date) => dateLabel(date, { month: "short", day: "numeric" });

// Every amount remains in the trip's immutable ledger units until presentation.
// Personal spending comes from the stored splits, regardless of who paid.
export function spendingSummary(snapshot, userId, scope = "trip") {
  const rows = snapshot.expenses
    .filter((row) => !row.deleted)
    .map((row) => ({
      ...row,
      amount:
        scope === "mine"
          ? sumMinor(
              (row.splits || [])
                .filter((split) => split.user_id === userId)
                .map((split) => split.amount_minor),
            )
          : sumMinor([row.base_minor]),
    }))
    .filter((row) => row.amount > 0);
  const categories = EXPENSE_CATEGORIES.map(([id, label, color]) => ({
    id,
    label,
    color,
    amount: 0,
    count: 0,
  }));
  const scheduled = datesBetween(
    snapshot.trip.start_date,
    snapshot.trip.end_date,
  );
  const days = new Map(
    scheduled.map((date) => [
      date,
      { date, amount: 0, count: 0, outside: false },
    ]),
  );
  for (const row of rows) {
    const group = categories.find(
      (item) => item.id === expenseCategory(row.category)[0],
    );
    group.amount = add(group.amount, row.amount);
    group.count++;
    if (!days.has(row.date))
      days.set(row.date, {
        date: row.date,
        amount: 0,
        count: 0,
        outside: true,
      });
    const day = days.get(row.date);
    day.amount = add(day.amount, row.amount);
    day.count++;
  }
  const total = sumMinor(rows.map((row) => row.amount));
  let running = 0;
  const daily = [...days.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((day) => ({
      ...day,
      cumulative: (running = add(running, day.amount)),
    }));
  return {
    total,
    count: rows.length,
    dayCount: scheduled.length,
    average: average(total, scheduled.length),
    categories: categories
      .filter((item) => item.count)
      .sort((a, b) => b.amount - a.amount),
    daily,
    peak: daily
      .filter((day) => day.amount > 0)
      .sort((a, b) => b.amount - a.amount)[0],
    largest: rows
      .sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id))
      .slice(0, 3),
  };
}

// Normalise historical ledgers through their saved INR quotes, never today's FX.
export function comparisonAmount(amount, source, target) {
  const currency = tripCurrency(target);
  if (source.currency === currency) return sumMinor([amount]);
  const inr = tripAmount(amount, source, "INR");
  return tripAmount(inr, {
    currency: "INR",
    display_currency: currency,
    display_inr_rate:
      currency === target.currency ? target.inr_rate : target.display_inr_rate,
  });
}
export function tripComparisons(
  history,
  snapshot,
  userId,
  scope,
  metric = "total",
) {
  const summary = spendingSummary(snapshot, userId, scope);
  const current = {
    ...snapshot.trip,
    total_minor: summary.total,
    my_share: summary.total,
    expense_count: summary.count,
    current: true,
  };
  const excluded = [],
    candidates = (history || []).filter(
      (trip) =>
        trip.id !== current.id &&
        !trip.archived &&
        validDate(trip.end_date) &&
        trip.end_date < tripClock(trip).date,
    );
  const rows = [...candidates, ...(current.archived ? [] : [current])]
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .flatMap((trip) => {
      try {
        const raw = trip.current
          ? summary.total
          : scope === "mine"
            ? trip.my_share
            : trip.total_minor;
        const total = trip.current
          ? tripAmount(raw, snapshot.trip)
          : comparisonAmount(raw, trip, snapshot.trip);
        const dayCount = datesBetween(trip.start_date, trip.end_date).length;
        return [
          {
            ...trip,
            total,
            amount: metric === "daily" ? average(total, dayCount) : total,
            dayCount,
          },
        ];
      } catch {
        excluded.push(trip.name);
        return [];
      }
    });
  return { rows, excluded, pastCount: candidates.length };
}

// The production RPC returns aggregates only and uses the caller's RLS policies.
export async function loadSpendingHistory(store) {
  if (!store.demo)
    return (await store.rpc("spending_history", {})).filter(
      (trip) => !trip.archived,
    );
  const trips = (await store.listTrips()).filter((trip) => !trip.archived);
  return Promise.all(
    trips.map(async (trip) => {
      const s = await store.snapshot(trip.id);
      return {
        ...trip,
        total_minor: sumMinor(
          s.expenses.filter((x) => !x.deleted).map((x) => x.base_minor),
        ),
        my_share: sumMinor(
          s.expenses
            .filter((x) => !x.deleted)
            .flatMap((x) =>
              x.splits
                .filter((split) => split.user_id === store.user.id)
                .map((split) => split.amount_minor),
            ),
        ),
        expense_count: s.expenses.filter((x) => !x.deleted).length,
      };
    }),
  );
}

const toggle = (label, name, choices, selected) =>
  `<div class="story-toggle" role="group" aria-label="${label}">${choices.map(([id, text]) => `<button type="button" data-action="story-option" data-option="${name}" data-value="${id}" aria-pressed="${id === selected}">${text}</button>`).join("")}</div>`;
const stat = (label, value, detail, accent = "") =>
  `<article class="story-stat ${accent}"><span>${label}</span><strong>${value}</strong><small>${detail}</small></article>`;
const table = (label, rows) =>
  `<details class="story-data"><summary>View ${label} data</summary><table><caption class="sr-only">${label}</caption><thead><tr><th scope="col">${label === "category" ? "Category" : "Date"}</th><th scope="col">Spending</th></tr></thead><tbody>${rows.map(([label, amount]) => `<tr><th scope="row">${e(label)}</th><td>${amount}</td></tr>`).join("")}</tbody></table></details>`;

function categoryChart(summary, trip) {
  let offset = 0;
  const circles = summary.categories
    .map((group) => {
      const size = percent(group.amount, summary.total);
      const circle = `<circle cx="80" cy="80" r="61" fill="none" stroke="${group.color}" stroke-width="19" pathLength="100" stroke-dasharray="${size} ${100 - size}" stroke-dashoffset="${-offset}" transform="rotate(-90 80 80)"><title>${e(group.label)}: ${tripMoney(group.amount, trip)} (${size.toFixed(1)}%)</title></circle>`;
      offset += size;
      return circle;
    })
    .join("");
  return `<div class="story-category-layout"><div class="story-donut"><svg viewBox="0 0 160 160" role="img" aria-label="Spending by category"><circle cx="80" cy="80" r="61" fill="none" stroke="var(--line)" stroke-width="19"/>${circles}</svg><div><strong>${summary.categories.length}</strong><span>categories</span></div></div><ul class="story-legend">${summary.categories.map((group) => `<li><span class="story-swatch" style="--story-color:${group.color}"></span><span>${e(group.label)}<small>${group.count} ${group.count === 1 ? "expense" : "expenses"}</small></span><strong>${tripMoney(group.amount, trip)}<small>${percent(group.amount, summary.total).toFixed(1)}%</small></strong></li>`).join("")}</ul></div>${table(
    "category",
    summary.categories.map((group) => [
      group.label,
      tripMoney(group.amount, trip),
    ]),
  )}${summary.categories.some((group) => group.id === "uncategorised") ? '<p class="story-footnote">Some expenses have no category yet. Edit them in Expenses to give every cost a home.</p>' : ""}`;
}

function dailyChart(summary, trip, mode) {
  const cumulative = mode === "cumulative",
    rows = summary.daily;
  const max = Math.max(
    1,
    ...rows.map((day) => (cumulative ? day.cumulative : day.amount)),
  );
  const width = Math.max(560, rows.length * 38),
    height = 218,
    left = 18,
    top = 22,
    bottom = 176;
  const step = (width - left * 2) / Math.max(1, rows.length);
  const x = (i) => left + step * (i + 0.5),
    y = (value) => bottom - (value / max) * (bottom - top);
  const title = (day) =>
    `${shortDate(day.date)}${day.outside ? " · outside trip dates" : ""}: ${tripMoney(cumulative ? day.cumulative : day.amount, trip)}${cumulative ? " running total" : ""}`;
  const ticks = rows
    .map((day, i) =>
      rows.length < 12 ||
      i % Math.ceil(rows.length / 9) === 0 ||
      i === rows.length - 1
        ? `<text x="${x(i)}" y="201" text-anchor="middle">${e(shortDate(day.date))}</text>`
        : "",
    )
    .join("");
  const points = rows.map((day, i) => `${x(i)},${y(day.cumulative)}`).join(" ");
  const marks = rows
    .map((day, i) =>
      cumulative
        ? `<circle tabindex="0" cx="${x(i)}" cy="${y(day.cumulative)}" r="5" class="story-dot" aria-label="${e(title(day))}"><title>${e(title(day))}</title></circle>`
        : `<rect tabindex="0" x="${x(i) - Math.min(step * 0.57, 27) / 2}" y="${y(day.amount)}" width="${Math.min(step * 0.57, 27)}" height="${Math.max(day.amount ? 3 : 1, bottom - y(day.amount))}" rx="4" class="${day.date === summary.peak?.date ? "story-peak" : "story-bar"}" aria-label="${e(title(day))}"><title>${e(title(day))}</title></rect>`,
    )
    .join("");
  return `<div class="story-chart-scale"><span>${tripMoney(max, trip)}</span><span>${cumulative ? "Running total" : "Daily spending"}</span></div><div class="story-chart-scroll" tabindex="0" role="region" aria-label="${cumulative ? "Cumulative" : "Daily"} spending chart; scroll for more dates"><svg class="story-daily-chart" viewBox="0 0 ${width} ${height}" style="min-width:${width}px" role="img" aria-label="${cumulative ? "Cumulative" : "Day by day"} spending"><line x1="${left}" x2="${width - left}" y1="${top}" y2="${top}" class="story-grid-line"/><line x1="${left}" x2="${width - left}" y1="99" y2="99" class="story-grid-line"/><line x1="${left}" x2="${width - left}" y1="${bottom}" y2="${bottom}" class="story-baseline"/>${cumulative ? `<polygon points="${x(0)},${bottom} ${points} ${x(rows.length - 1)},${bottom}" class="story-area"/><polyline points="${points}" class="story-line"/>` : ""}${marks}${ticks}</svg></div>${table(
    "daily",
    rows.map((day) => [
      `${shortDate(day.date)}${day.outside ? " · outside trip dates" : ""}`,
      tripMoney(cumulative ? day.cumulative : day.amount, trip),
    ]),
  )}${rows.some((day) => day.outside) ? '<p class="story-footnote">Includes expenses recorded outside the trip dates, such as advance bookings.</p>' : ""}`;
}

function comparisonChart(snapshot, userId, options) {
  const history = options.history;
  if (!history || history.status === "loading")
    return '<div class="story-placeholder" role="status">Gathering your other journeys…</div>';
  if (history.status === "offline")
    return '<div class="story-placeholder">Connect to compare with past trips. This trip’s saved expenses are available above.</div>';
  if (history.status === "error")
    return '<div class="story-placeholder"><p>Past trips couldn’t load. Your current trip’s charts are still available.</p><button type="button" class="btn secondary sm" data-action="story-retry">Try again</button></div>';
  const { rows, excluded, pastCount } = tripComparisons(
    history.rows,
    snapshot,
    userId,
    options.scope,
    options.comparison,
  );
  if (!pastCount)
    return '<div class="story-placeholder"><span aria-hidden="true">↗</span><h4>Your next trip adds another chapter.</h4><p>Comparisons appear once another unarchived trip is complete.</p></div>';
  const max = Math.max(1, ...rows.map((trip) => trip.amount));
  const past = rows.filter((trip) => !trip.current && trip.expense_count > 0),
    current = rows.find((trip) => trip.current);
  const mean = past.length
    ? average(sumMinor(past.map((trip) => trip.amount)), past.length)
    : 0;
  const change =
    mean && current?.expense_count
      ? ((current.amount - mean) / mean) * 100
      : null;
  return `<div class="story-comparison-list">${rows.map((trip) => `<div class="story-comparison-row ${trip.current ? "story-current" : ""}"><div><span>${e(trip.name)}${trip.current ? "<small>This trip</small>" : ""}</span><strong>${money(trip.amount, tripCurrency(snapshot.trip))}${options.comparison === "daily" ? "<small>/ day</small>" : ""}</strong></div><div class="story-comparison-track" aria-hidden="true"><span style="width:${percent(trip.amount, max)}%"></span></div><p>${dateLabel(trip.start_date, { month: "short", year: "numeric" })} · ${trip.dayCount} days${trip.expense_count ? "" : " · no expenses yet"}</p></div>`).join("")}</div>${change !== null ? `<p class="story-comparison-insight">${Math.abs(change) < 0.05 ? "About the same as" : `<strong>${Math.abs(change).toFixed(0)}% ${change > 0 ? "more" : "less"}</strong> than`} your past-trip average${options.comparison === "daily" ? " per day" : ""}, based on ${past.length} ${past.length === 1 ? "trip" : "trips"} with expenses.</p>` : ""}<p class="story-footnote">${options.scope === "mine" ? "Your recorded share" : "Whole-trip spending"} · ${tripCurrency(snapshot.trip)} · Uses each trip’s saved INR conversion rate. Trip lengths and group sizes can differ; ongoing trips are incomplete.</p>${excluded.length ? `<p class="story-footnote">Missing conversion rates: ${excluded.map(e).join(", ")}. Set these in each trip’s settings to include them.</p>` : ""}`;
}

export function spendingStoriesView(snapshot, user, state = {}) {
  const options = {
    scope: "trip",
    daily: "daily",
    comparison: "total",
    ...state,
  };
  const summary = spendingSummary(snapshot, user.id, options.scope),
    mine = options.scope === "mine";
  const peak = summary.peak,
    largest = summary.largest[0],
    top = summary.categories[0];
  return `<section class="spending-stories" aria-labelledby="spending-stories-title"><div class="story-intro"><div><span class="story-eyebrow">A JOURNEY IN NUMBERS</span><h3 id="spending-stories-title">Where the memories went.</h3><p>${mine ? "Your share of the journey, based on expense splits." : "The whole journey, one little expense at a time."}</p></div>${toggle(
    "Spending scope",
    "scope",
    [
      ["trip", "Whole trip"],
      ["mine", "Your share"],
    ],
    options.scope,
  )}</div><div class="story-stats">${stat(mine ? "Your share" : "Trip spending", tripMoney(summary.total, snapshot.trip), `${summary.count} ${summary.count === 1 ? "expense" : "expenses"} · ${tripCurrency(snapshot.trip)}`, "story-stat-total")}${stat("Average / trip day", tripMoney(summary.average, snapshot.trip), `Across ${summary.dayCount} planned days`)}${stat("Biggest spending day", peak ? shortDate(peak.date) : "—", peak ? tripMoney(peak.amount, snapshot.trip) : "No expenses yet")}${stat("Largest expense", largest ? tripMoney(largest.amount, snapshot.trip) : "—", largest ? e(largest.title) : "A clean slate")}</div>${
    summary.total
      ? `<div class="story-chart-grid"><article class="story-panel"><div class="story-panel-heading"><div><span class="story-eyebrow">THE BREAKDOWN</span><h4>What made the trip.</h4></div></div>${categoryChart(summary, snapshot.trip)}${top ? `<p class="story-highlight"><strong>${e(top.label)}</strong> takes the largest slice: ${percent(top.amount, summary.total).toFixed(0)}% of ${mine ? "your share" : "trip spending"}.</p>` : ""}</article><article class="story-panel"><div class="story-panel-heading"><div><span class="story-eyebrow">THE RHYTHM</span><h4>Day by day.</h4></div>${toggle(
          "Daily chart type",
          "daily",
          [
            ["daily", "Daily"],
            ["cumulative", "Running total"],
          ],
          options.daily,
        )}</div>${dailyChart(summary, snapshot.trip, options.daily)}<p class="story-footnote">Expense dates${mine ? " · your split amounts" : ""}. Zero-spend days are included. Average includes all expenses divided by planned trip days.</p></article></div><article class="story-panel story-biggest"><div class="story-panel-heading"><div><span class="story-eyebrow">THE BIG LITTLE THINGS</span><h4>Your biggest ${mine ? "shares" : "expenses"}.</h4></div></div><ol>${summary.largest.map((row) => `<li><span class="expense-symbol" title="${e(expenseCategory(row.category)[1])}">${icon(expenseCategoryIcon(row.category))}</span><div><strong>${e(row.title)}</strong><span>${e(expenseCategory(row.category)[1])} · ${shortDate(row.date)}</span></div><b>${tripMoney(row.amount, snapshot.trip)}</b><button type="button" class="btn ghost sm" data-action="edit-expense" data-id="${e(row.id)}">Edit</button></li>`).join("")}</ol></article>`
      : `<div class="story-panel story-placeholder"><h4>${mine ? "No expenses split with you yet." : "Your story is still unfolding."}</h4><p>${mine ? "When you’re included in an expense split, your share will appear here." : "Add your first expense to see the breakdown and daily trends."}</p></div>`
  }${
    hasTripComparisons(options.history, snapshot)
      ? `<article class="story-panel story-past"><div class="story-panel-heading"><div><span class="story-eyebrow">OTHER CHAPTERS</span><h4>Across your journeys.</h4></div>${toggle(
          "Trip comparison metric",
          "comparison",
          [
            ["total", "Total"],
            ["daily", "Per day"],
          ],
          options.comparison,
        )}</div>${comparisonChart(snapshot, user.id, options)}</article>`
      : options.history?.status === "error"
        ? '<p class="story-footnote">Trip comparisons couldn’t load. <button type="button" class="btn ghost sm" data-action="story-retry">Try again</button></p>'
        : ""
  }<p class="story-footnote story-method">${snapshot._pending?.length ? "Includes this device’s pending expense changes. " : ""}Removed expenses and settlements are excluded. Settling up moves money between people; it doesn’t add to trip spending.</p></section>`;
}
