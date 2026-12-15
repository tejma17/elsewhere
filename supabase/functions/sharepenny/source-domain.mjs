// Generated from the standalone SharePenny snapshot. Do not edit.
// Source SHA-256: 1db45ebc3c6ed3c583c8f01574030ec198d0787cfe11469d82ce57d3fede5959
// Regenerate: node scripts/package-sharepenny.mjs

// supabase/functions/_shared/sharepenny/domain.js
var CATEGORIES = ["Food & drinks", "Groceries", "Transport", "Hotel & stay", "Bills & home", "Shopping", "Health", "Entertainment", "Sports", "Work & supplies", "Education", "Gifts & donations", "Other"];
function validateSplit(expense) {
  const split = expense.split;
  if (split == null) return null;
  if (typeof split !== "object" || Array.isArray(split) || !["amounts", "percent"].includes(split.mode) || Object.keys(split).some((k) => !["mode", "values"].includes(k)) || !Array.isArray(split.values) || split.values.length !== expense.participants?.length || !split.values.length || split.values.length > 50) throw new Error("Choose a valid split for every selected person.");
  const target = split.mode === "percent" ? 1e4 : expense.amount;
  const values = split.values.map((n) => typeof n === "string" && /^(?:0|[1-9]\d{0,11})$/.test(n) ? Number(n) : n);
  if (!values.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= target) || values.reduce((sum, n) => sum + n, 0) !== target) throw new Error(split.mode === "percent" ? "Percentages must add up to exactly 100%." : "Individual amounts must add up to the expense total.");
  return { mode: split.mode, values };
}
function splitAmounts(expense) {
  const count = expense.participants?.length || 0;
  if (!count) return [];
  const split = validateSplit(expense);
  if (split?.mode === "amounts") return [...split.values];
  if (split?.mode === "percent") {
    const whole = Math.floor(expense.amount / 1e4), rest = expense.amount % 1e4;
    const amounts = split.values.map((bp) => whole * bp + Math.floor(rest * bp / 1e4));
    const order = split.values.map((bp, i) => ({ i, remainder: rest * bp % 1e4 })).sort((a, b) => b.remainder - a.remainder || a.i - b.i);
    const pennies = expense.amount - amounts.reduce((sum, n) => sum + n, 0);
    for (let i = 0; i < pennies; i++) amounts[order[i].i]++;
    return amounts;
  }
  const base = Math.floor(expense.amount / count), remainder = expense.amount % count;
  return expense.participants.map((_, i) => base + Number(i < remainder));
}
var isPaymentRecord = (expense) => !!expense?.imported && (expense.imported.recordType === "payment" || /^(?:payments?|settlements?|settle\s*up|repayment)$/i.test(String(expense.imported.category || "").trim()));
var financialKind = (expense) => expense?.moneyType || (expense?.imported?.recordType === "refund" ? "refund" : isPaymentRecord(expense) ? "payment" : "expense");
var expenseDirection = (expense) => ["refund", "deposit-return"].includes(financialKind(expense)) ? -1 : 1;
var spendingDirection = (expense) => ["deposit", "deposit-return", "payment"].includes(financialKind(expense)) ? 0 : expenseDirection(expense);
function inferredImportAllocation(expense) {
  if (!expense?.imported || expense.imported.resolved || isPaymentRecord(expense)) return null;
  const participants = expense.participants, source = expense.imported.net, direction = expenseDirection(expense);
  if (!Number.isSafeInteger(expense.amount) || expense.amount < 1 || !Array.isArray(participants) || !participants.length || participants.length > 50 || new Set(participants).size !== participants.length || !source || Object.keys(source).length !== participants.length || !participants.every((person) => Object.hasOwn(source, person))) return null;
  const net = participants.map((person) => direction * Number(source[person]));
  if (!net.every((value) => Number.isSafeInteger(value) && Math.abs(value) <= expense.amount) || net.reduce((sum, value) => sum + value, 0) !== 0) return null;
  const creditors = participants.filter((_, index) => net[index] > 0);
  if (creditors.length > 1 && net.filter((value) => value > 0).reduce((sum, value) => sum + value, 0) === expense.amount) return { payer: creditors[0], participants: [...participants], split: { mode: "amounts", values: net.map((value) => Math.max(0, -value)) }, payments: net.map((value) => Math.max(0, value)) };
  if (creditors.length !== 1) return null;
  const payer = creditors[0], values = participants.map((person, index) => (person === payer ? expense.amount : 0) - net[index]);
  if (!values.every((value) => value >= 0) || values.reduce((sum, value) => sum + value, 0) !== expense.amount) return null;
  return { payer, participants: [...participants], split: { mode: "amounts", values }, payments: null };
}
var hasExactShares = (expense) => !expense.imported || !isPaymentRecord(expense) && (expense.imported.resolved === true || !!inferredImportAllocation(expense));
function canonicalExpense(expense) {
  const allocation = inferredImportAllocation(expense);
  return allocation ? { ...expense, ...allocation, imported: { ...expense.imported, resolved: true } } : expense;
}
function costShares(expense) {
  if (!hasExactShares(expense) || isPaymentRecord(expense)) return {};
  expense = canonicalExpense(expense);
  const values = splitAmounts(expense);
  return Object.fromEntries((expense.participants || []).map((person, index) => [person, values[index]]));
}
function validatePayments(expense) {
  if (expense.payments == null) return null;
  const values = expense.payments;
  if (!Array.isArray(values) || values.length !== expense.participants?.length || !values.length || values.length > 50 || !values.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= expense.amount) || values.reduce((sum, value) => sum + value, 0) !== expense.amount) throw new Error("Payments must add up to the expense total.");
  return values;
}
function paymentsFor(expense) {
  if (!hasExactShares(expense)) return {};
  expense = canonicalExpense(expense);
  const values = validatePayments(expense);
  return values ? Object.fromEntries(expense.participants.map((person, index) => [person, values[index]])) : { [expense.payer]: expense.amount };
}
function expenseNet(expense) {
  if (expense.imported && !expense.imported.resolved || isPaymentRecord(expense)) return Object.fromEntries(Object.entries(expense.imported?.net || {}).map(([person, value]) => [person, Number(value)]));
  const paid = paymentsFor(expense), parts = costShares(expense), direction = expenseDirection(expense);
  return Object.fromEntries([.../* @__PURE__ */ new Set([...Object.keys(paid), ...Object.keys(parts)])].map((person) => [person, direction * ((paid[person] || 0) - (parts[person] || 0))]));
}
var ID = /^[A-Za-z0-9_-]{1,128}$/;
var same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
var assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
var isReturn = (entry) => ["refund", "deposit-return"].includes(entry?.moneyType);
function validateMoneyRecord(entry, previous = null) {
  const kind = entry.moneyType || "expense";
  assert(["expense", "deposit", "refund", "deposit-return"].includes(kind), "Choose an expense, deposit or linked return.");
  if (entry.moneyType) assert(!entry.imported, "Keep the original record type when editing this expense.");
  if (isReturn(entry)) assert(typeof entry.returnOf === "string" && ID.test(entry.returnOf), "Choose the original expense for this return.");
  else assert(!entry.returnOf, "Only a return can link to an earlier expense.");
  assert(entry.returnExpected === void 0 || typeof entry.returnExpected === "boolean", "Choose whether a return is expected.");
  assert(entry.returnLabel === void 0 || typeof entry.returnLabel === "string" && entry.returnLabel.length <= 80, "Keep the return label within 80 characters.");
  assert(!entry.returnDue || /^\d{4}-\d{2}-\d{2}$/.test(entry.returnDue) && !Number.isNaN(Date.parse(entry.returnDue + "T12:00:00Z")) && (/* @__PURE__ */ new Date(entry.returnDue + "T12:00:00Z")).toISOString().slice(0, 10) === entry.returnDue, "Choose a valid expected return date.");
  const returned = entry.returnedAmount || 0;
  assert(Number.isSafeInteger(returned) && returned >= 0 && returned <= entry.amount, "Returns cannot exceed the original amount.");
  if (previous) {
    assert((previous.moneyType || "expense") === kind && same(entry.returnOf, previous.returnOf), "A saved record keeps its type and original link.");
    if (isReturn(previous)) assert(["amount", "currency", "payer", "participants", "split", "payments", "returnOf"].every((key) => same(entry[key], previous[key])), "A return\u2019s allocation is fixed. Remove it and record a corrected return.");
    if (previous.returnedAmount) {
      assert(!entry.deleted, "Remove linked returns before removing the original expense.");
      assert(["amount", "currency", "payer", "participants", "split", "payments"].every((key) => same(entry[key], previous[key])), "Remove linked returns before changing the original amount or split.");
    }
  }
  return entry;
}
var CURRENCIES = ["INR", "USD", "EUR", "GBP", "CAD", "AUD", "SGD", "AED", "CHF", "NZD"];
var KINDS = ["Trip", "Couple", "Friends", "Family", "Team"];
var money = (minor, currency = "INR") => new Intl.NumberFormat(void 0, { style: "currency", currency, maximumFractionDigits: 2 }).format((minor || 0) / 100);
var validGroupDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1900-01-01" && value <= "2100-12-31" && Number.isFinite((/* @__PURE__ */ new Date(value + "T12:00:00Z")).getTime()) && (/* @__PURE__ */ new Date(value + "T12:00:00Z")).toISOString().slice(0, 10) === value;
function groupDates(value = {}, { required = false } = {}) {
  const startDate = value.startDate ?? "", endDate = value.endDate ?? "";
  if (startDate === "" && endDate === "") {
    if (required) throw new Error("Choose the trip start and end dates.");
    return { startDate: "", endDate: "" };
  }
  if (!validGroupDate(startDate) || !validGroupDate(endDate)) throw new Error("Choose valid trip start and end dates.");
  if (endDate < startDate) throw new Error("The trip end date must be on or after its start date.");
  return { startDate, endDate };
}
var groupDateFields = (group) => Object.hasOwn(group, "startDate") || Object.hasOwn(group, "endDate") ? groupDates(group) : {};
var selfFor = (state, group, uid) => group.cloudUid ? group.personUsers?.[uid] : state.currentUser;
var isAdmin = (state, group, uid) => !!group && (group.cloudUid ? group.adminIds?.includes(uid) : group.ownerId === state.currentUser);
function joinedMembers(group) {
  const linked = new Set(group.cloudUid ? Object.values(group.personUsers || {}) : [group.ownerId]);
  return group.members.filter((m) => m.active !== false && linked.has(m.id));
}
var expenseMembers = (group) => group.elsewhereTripId ? group.members.filter((m) => m.active !== false) : joinedMembers(group);
function shares(expense) {
  return costShares(expense);
}
function balances(state, group, currency = group.currency) {
  const net = Object.fromEntries(group.members.map((m) => [m.id, 0]));
  for (const x of state.expenses.filter((x2) => x2.groupId === group.id && x2.currency === currency && !x2.deleted)) {
    for (const [person, amount] of Object.entries(expenseNet(x))) net[person] = (net[person] || 0) + amount;
  }
  for (const x of state.settlements.filter((x2) => x2.groupId === group.id && x2.currency === currency && !x2.deleted)) {
    net[x.from] = (net[x.from] || 0) + x.amount;
    net[x.to] = (net[x.to] || 0) - x.amount;
  }
  return net;
}
function currenciesFor(state, group) {
  return [.../* @__PURE__ */ new Set([group.currency, ...state.expenses.filter((x) => x.groupId === group.id && !x.deleted).map((x) => x.currency), ...state.settlements.filter((x) => x.groupId === group.id && !x.deleted).map((x) => x.currency)])];
}
function directTransfers(state, group, currency = group.currency) {
  const debts = /* @__PURE__ */ new Map(), key = (from, to) => from + "\0" + to;
  const add = (from, to, amount) => {
    if (!(amount > 0) || from === to) return;
    const reverse = debts.get(key(to, from)), offset = Math.min(reverse?.amount || 0, amount);
    if (reverse) reverse.amount -= offset;
    amount -= offset;
    if (amount) {
      const k = key(from, to), row = debts.get(k) || { groupId: group.id, currency, from, to, amount: 0 };
      row.amount += amount;
      debts.set(k, row);
    }
  };
  for (const expense of state.expenses.filter((x) => x.groupId === group.id && x.currency === currency && !x.deleted)) {
    const net = expenseNet(expense), debtors = Object.entries(net).filter(([, n]) => n < 0).sort().map(([id, n]) => ({ id, amount: -n })), creditors = Object.entries(net).filter(([, n]) => n > 0).sort().map(([id, n]) => ({ id, amount: n }));
    let i = 0, j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amount = Math.min(debtors[i].amount, creditors[j].amount);
      add(debtors[i].id, creditors[j].id, amount);
      if (!(debtors[i].amount -= amount)) i++;
      if (!(creditors[j].amount -= amount)) j++;
    }
  }
  for (const payment of state.settlements.filter((x) => x.groupId === group.id && x.currency === currency && !x.deleted)) {
    add(payment.to, payment.from, payment.amount);
  }
  return [...debts.values()].filter((row) => row.amount > 0).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}
var peerSettlementPlan = (state, groups) => settlePlan(state, groups);
function settlePlan(state, groups) {
  const rows = [];
  for (const group of groups) for (const currency of currenciesFor(state, group)) {
    if (group.simplifyDebts === false) {
      rows.push(...directTransfers(state, group, currency));
      continue;
    }
    const net = balances(state, group, currency);
    const debtors = Object.entries(net).filter(([, n]) => n < 0).map(([person, n]) => ({ person, amount: -n })).sort((a, b) => b.amount - a.amount);
    const creditors = Object.entries(net).filter(([, n]) => n > 0).map(([person, n]) => ({ person, amount: n })).sort((a, b) => b.amount - a.amount);
    let i = 0, j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amount = Math.min(debtors[i].amount, creditors[j].amount);
      rows.push({ groupId: group.id, currency, from: debtors[i].person, to: creditors[j].person, amount });
      if (!(debtors[i].amount -= amount)) i++;
      if (!(creditors[j].amount -= amount)) j++;
    }
  }
  return rows;
}
function validateExpense(expense, group, previous = null) {
  validateMoneyRecord(expense, previous);
  if (!expense.description?.trim() || expense.description.length > 100 || !Number.isSafeInteger(expense.amount) || expense.amount < 1 || expense.amount > 999999999999 || !CURRENCIES.includes(expense.currency)) throw new Error("Check the title, amount, and currency.");
  if (expense.notes !== void 0 && (typeof expense.notes !== "string" || expense.notes.length > 2e3)) throw new Error("Keep notes within 2,000 characters.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expense.date) || (/* @__PURE__ */ new Date(expense.date + "T12:00:00Z")).toISOString().slice(0, 10) !== expense.date) throw new Error("Choose a valid date.");
  if (!CATEGORIES.includes(expense.category)) throw new Error("Choose an expense category.");
  validateSplit(expense);
  validatePayments(expense);
  if (expense.imported) {
    const source = expense.imported, ids = Object.keys(source.net || {});
    if (source.source !== "splitwise" || !/^[a-f0-9]{64}$/.test(source.key) || !["expense", "payment", "refund"].includes(source.recordType) || typeof source.category !== "string" || source.category.length > 100 || !Array.isArray(ids) || !ids.length || ids.length > 50 || new Set(ids).size !== ids.length || !ids.every((id) => group.members.some((m) => m.id === id)) || !hasExactShares(expense) && (!ids.includes(expense.payer) || JSON.stringify(ids.slice().sort()) !== JSON.stringify((expense.participants || []).slice().sort())) || !source.net || Object.keys(source.net).length !== ids.length || !ids.every((id) => Object.hasOwn(source.net, id) && /^-?\d{1,12}$/.test(String(source.net[id])) && Number.isSafeInteger(Number(source.net[id])) && Math.abs(Number(source.net[id])) <= (hasExactShares(expense) ? 999999999999 : expense.amount)) || Object.values(source.net).reduce((a, b) => a + Number(b), 0) !== 0 || Object.values(source.net).filter((n) => Number(n) > 0).reduce((a, b) => a + Number(b), 0) > (hasExactShares(expense) ? 49999999999950 : expense.amount)) throw new Error("Invalid imported balances. Import the original CSV again.");
    if (source.resolved && isPaymentRecord(expense) || source.resolved !== void 0 && source.resolved !== true || Object.keys(source).some((key) => !["source", "key", "net", "category", "recordType", "resolved"].includes(key))) throw new Error("Invalid expense source.");
    if (previous) {
      for (const key of ["source", "key", "net", "category", "recordType"]) if (JSON.stringify(source[key]) !== JSON.stringify(previous.imported?.[key])) throw new Error("The original expense source must be retained.");
      if (previous.imported?.resolved && !source.resolved) throw new Error("Keep the confirmed expense split.");
      if (!source.resolved && ["amount", "currency", "payer", "participants", "split", "payments"].some((key) => JSON.stringify(expense[key] ?? null) !== JSON.stringify(previous[key] ?? null))) throw new Error("Confirm who paid and each person\u2019s share before changing this expense.");
    }
    if (!hasExactShares(expense)) return expense;
  }
  const joined = (isReturn(expense) || expense.imported && !previous ? group.members : expenseMembers(group)).map((m) => m.id), participants = /* @__PURE__ */ new Set([...joined, ...previous?.participants || []]);
  if (!(joined.includes(expense.payer) || previous?.payer === expense.payer || previous?.imported && previous.participants.includes(expense.payer)) || !expense.participants?.length || new Set(expense.participants).size !== expense.participants.length || !expense.participants.every((id) => participants.has(id))) throw new Error("Choose active group members for the payer and split.");
  return expense;
}
var spendingAmount = (expense) => spendingDirection(expense) * expense.amount;
var memberBalances = (state, group, person) => peerSettlementPlan(state, [group]).filter((row) => row.from === person || row.to === person).map((row) => ({ currency: row.currency, amount: row.to === person ? row.amount : -row.amount }));
function assertMemberSettled(state, group, person) {
  const member = group.members.find((m) => m.id === person);
  if (!member) throw new Error("This person is no longer in the group.");
  const outstanding = memberBalances(state, group, person);
  if (outstanding.length) throw new Error(`${member.name} must settle first: ${outstanding.map((row) => (row.amount < 0 ? "owes " : "is owed ") + money(Math.abs(row.amount), row.currency)).join(" \xB7 ")}.`);
}
function memberDeparture(state, group, person, actor) {
  const self = selfFor(state, group, actor), linked = Object.entries(group.personUsers || {}).find(([, id]) => id === person)?.[0], owner = group.cloudUid ? linked === group.ownerUid : person === group.ownerId;
  if (owner) throw new Error("The creator must settle and delete the group instead of leaving.");
  if (person !== self && !isAdmin(state, group, actor)) throw new Error("Only group admins can remove another member.");
  if (group.deleted || group.importing) throw new Error("This group is unavailable or still importing.");
  assertMemberSettled(state, group, person);
  const next = structuredClone(group), member = next.members.find((m) => m.id === person);
  if (member.active === false) throw new Error("This person has already left the group.");
  member.active = false;
  member.inviteVersion = (member.inviteVersion || 0) + 1;
  if (linked) {
    next.memberIds = next.memberIds.filter((id) => id !== linked);
    next.adminIds = next.adminIds.filter((id) => id !== linked);
    delete next.personUsers[linked];
    if (person !== self) next.removedUsers = { ...next.removedUsers, [linked]: person };
  }
  return next;
}
function cloudPatch(group) {
  return { name: group.name, kind: group.kind, ...groupDateFields(group), avatar: group.avatar || 0, photoData: group.photoData || "", currency: group.currency, simplifyDebts: group.simplifyDebts !== false, memberIds: group.memberIds, adminIds: group.adminIds, people: Object.fromEntries(group.members.map((m) => [m.id, { name: m.name, active: m.active !== false, inviteVersion: m.inviteVersion || 0 }])), personIds: group.members.map((m) => m.id), activePersonIds: group.members.filter((m) => m.active !== false).map((m) => m.id), personUsers: group.personUsers, removedUsers: group.removedUsers || {}, joinVersion: group.joinVersion || 0 };
}
export {
  CURRENCIES,
  KINDS,
  balances,
  canonicalExpense,
  cloudPatch,
  hasExactShares,
  memberDeparture,
  settlePlan,
  shares,
  spendingAmount,
  validateExpense
};
