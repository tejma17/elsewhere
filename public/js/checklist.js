import { validDate, localDateTime } from "./domain.js";

export const CHECKLIST_PRIORITIES = [["high", "High"], ["normal", "Normal"], ["low", "Low"]];
export function normalizeChecklistItem(value, timezone = "UTC") {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Check the checklist item and try again.");
  const text = (key, limit) => {
    if (value[key] != null && typeof value[key] !== "string") throw new Error(`Checklist ${key} must be text.`);
    const result = (value[key] || "").trim();
    if (result.length > limit) throw new Error(`Keep the checklist ${key} under ${limit} characters.`);
    return result;
  };
  const title = text("title", 200), notes = text("notes", 2000);
  if (!title) throw new Error("Give this checklist item a name.");
  const priority = value.priority ?? "normal";
  if (!CHECKLIST_PRIORITIES.some(([id]) => id === priority)) throw new Error("Choose High, Normal or Low priority.");
  if (value.due_time && (typeof value.due_time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(value.due_time))) throw new Error("Choose a valid checklist time.");
  const due_date = value.due_date || null, due_time = value.due_time?.slice(0, 5) || null;
  if (due_date && (typeof due_date !== "string" || !validDate(due_date))) throw new Error("Choose a valid checklist date.");
  if (due_time && (!due_date || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(due_time))) throw new Error("Choose a date and a valid time for this item.");
  const zone = value.timezone || timezone;
  try { if (typeof zone !== "string") throw new Error(); new Intl.DateTimeFormat("en", { timeZone: zone }).format(); } catch { throw new Error("Choose a valid timezone for this reminder."); }
  if (due_date && due_time) localDateTime(due_date, due_time, zone);
  const minutes = value.remind_before_minutes ?? null;
  if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 525600 || !due_date || !due_time))
    throw new Error("A reminder needs a date and time. Choose on time, one day before or up to 8,760 hours before.");
  if (value.completed != null && typeof value.completed !== "boolean") throw new Error("Checklist completion must be true or false.");
  if (value.private != null && typeof value.private !== "boolean") throw new Error("Choose who can see this checklist item.");
  return { title, notes, priority, due_date, due_time, timezone: zone, remind_before_minutes: minutes, completed: value.completed ?? false, private: value.private ?? false };
}
export function parseChecklist(value = [], timezone = "UTC") {
  if (!Array.isArray(value) || value.length > 200) throw new Error("Include up to 200 checklist items in a plan.");
  const fields = new Set(["title", "notes", "priority", "due_date", "due_time", "timezone", "remind_before_minutes", "completed", "private"]);
  return value.map((item, index) => {
    if (!item || Object.keys(item).some(key => !fields.has(key))) throw new Error(`Checklist item ${index + 1} has unsupported fields. Put extra detail in notes.`);
    return normalizeChecklistItem(item, timezone);
  });
}
export const canSeeChecklistItem = (item, userId) => !item.private || item.created_by === userId;
export const ownsPrivateChecklistItem = (snapshot, user, id) => Boolean(snapshot?.checklist?.some(item => item.id === id && item.private && item.created_by === user?.id));
export const orderedChecklist = (rows = []) => rows.filter(row => !row.deleted)
  .slice().sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
export function checklistMove(rows, id, beforeId = null) {
  const ordered = orderedChecklist(rows), item = ordered.find(row => row.id === id);
  if (!item || (beforeId && !ordered.some(row => row.id === beforeId))) throw new Error("This checklist changed. Refresh it before reordering.");
  if (beforeId === id) return ordered;
  const next = ordered.filter(row => row.id !== id);
  next.splice(beforeId ? next.findIndex(row => row.id === beforeId) : next.length, 0, item);
  return next;
}
export function checklistReminderAt(item) {
  if (item.deleted || item.completed || item.remind_before_minutes == null || !item.due_date || !item.due_time) return null;
  return item.remind_at ? Date.parse(item.remind_at)
    : localDateTime(item.due_date, item.due_time, item.timezone) - item.remind_before_minutes * 60000;
}
export const reminderLabel = minutes => minutes == null ? "No reminder" : minutes === 0 ? "On time" : minutes === 1440 ? "1 day before" : `${minutes / 60} ${minutes === 60 ? "hour" : "hours"} before`;
