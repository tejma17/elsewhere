import { escapeHtml as e, tripMoney, toMinor } from "./domain.js";
import { expenseCategory } from "./spending-stories.js";
const action = (h) =>
  h.after_data?.reset_at && !h.before_data?.reset_at ? "archived during a trip reset" :
  !h.before_data
    ? "added"
    : h.before_data.deleted !== h.after_data.deleted
      ? h.after_data.deleted
        ? h.entity === "settlements"
          ? "reversed"
          : "removed"
        : "restored"
      : "updated";
export function historyView(s, entity = null) {
  // No trip timezone override: each viewer sees timestamps in their device zone.
  const clock = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const localZone = clock.resolvedOptions().timeZone;
  const name = (id) =>
    s.participants.find((p) => p.user_id === id)?.display_name || "Traveller";
  const describe = (record, key) => {
    if (!record) return "—";
    if (key === "category") return expenseCategory(record[key])[1];
    if (key === "base_minor" || key === "amount_minor")
      return tripMoney(record[key], s.trip);
    if (["payer_id", "from_id", "to_id"].includes(key))
      return name(record[key]);
    if (key === "split_input")
      return Object.entries(record.split_input || {})
        .map(
          ([id, value]) =>
            `${name(id)}${record.method === "equal" ? "" : record.method === "percentage" ? `: ${value}%` : `: ${tripMoney(toMinor(value, s.trip.currency), s.trip)}`}`,
        )
        .join(", ");
    if (key === "deleted")
      return record.deleted ? "Removed / reversed" : "Active";
    return String(record[key] || "—");
  };
  const keys = {
    title: "Description",
    category: "Category",
    base_minor: "Amount",
    amount_minor: "Amount",
    date: "Date",
    payer_id: "Paid by",
    from_id: "Sender",
    to_id: "Recipient",
    method: "Split method",
    split_input: "Shared with",
    notes: "Notes",
    deleted: "Status",
  };
  const rows = s.history.filter((h) => !entity || h.entity_id === entity);
  return rows.length
    ? `<div class="finance-timeline">${rows
        .map((h) => {
          if (h.entity === "trip_reset") {
            const scope = { itinerary: "reset the itinerary", places: "removed all places", all: "cleared all trip content" }[h.after_data?.scope] || "reset the trip";
            return `<article class="history-event"><div class="history-event-heading"><strong>${e(name(h.actor_id))} ${scope}</strong><span class="pill neutral">Recorded</span></div><p class="history-event-title">${h.after_data?.scope === "all" ? "A new expense ledger started. Earlier records remain in this history." : "Expense balances were kept."}</p><time datetime="${e(h.created_at)}">${e(clock.format(new Date(h.created_at)))}</time></article>`;
          }
          const after = h.after_data || {},
            before = h.before_data;
          const changes = Object.entries(keys).filter(
            ([key]) =>
              key in after &&
              JSON.stringify(before?.[key]) !== JSON.stringify(after[key]),
          );
          const renderChanges = (items) =>
            `<dl>${items.map(([key, label]) => `<div><dt>${label}</dt><dd>${before ? `<span class="history-before">${e(describe(before, key))}</span><span aria-hidden="true"> → </span>` : ""}${e(describe(after, key))}</dd></div>`).join("")}</dl>`;
          const visible = changes.length > 4 ? changes.slice(0, 3) : changes;
          const remaining = changes.slice(visible.length);
          return `<article class="history-event"><div class="history-event-heading"><strong>${e(name(h.actor_id))} ${action(h)} ${h.entity === "expenses" ? "an expense" : "a settlement"}</strong><span class="pill ${h.pending ? "warm" : "neutral"}">${h.pending ? "Pending sync" : "Recorded"}</span></div><p class="history-event-title">${e(after.title || `${name(after.from_id)} → ${name(after.to_id)}`)}</p><time datetime="${e(h.created_at)}" title="Your local time · ${e(localZone)}">${e(clock.format(new Date(h.created_at)))}</time>${renderChanges(visible)}${remaining.length ? `<details><summary>${remaining.length} more ${before ? "changes" : "details"}</summary>${renderChanges(remaining)}</details>` : ""}</article>`;
        })
        .join("")}</div>`
    : '<div class="empty"><h3>No changes yet</h3><p>Add an expense to start the history.</p></div>';
}
