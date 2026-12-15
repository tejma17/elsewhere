import { config } from "../config.js";
import { checklistReminderAt } from "./checklist.js";

const capable = () => "Notification" in globalThis && "serviceWorker" in navigator && "PushManager" in globalThis && globalThis.isSecureContext;
const registration = async () => {
  let registered = await navigator.serviceWorker.getRegistration("/");
  if (!registered) registered = await navigator.serviceWorker.register("/sw.js");
  return Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(new Error("Reminders are still getting ready. Try again in a moment.")), 8000))]);
};
const publicKey = () => Uint8Array.from(atob(config.checklistPushPublicKey.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
export async function checklistNotificationState(store, trip) {
  if (store.local || store.guest || store.demo) return { enabled: false, message: "Sign in to enable scheduled reminders. Checklist items are still saved." };
  if (!capable()) return { enabled: false, message: "This browser doesn’t support push reminders here. On iPhone, add the site to your Home Screen and open it there." };
  if (!config.checklistPushPublicKey) return { enabled: false, message: "Scheduled notifications are waiting for the site owner’s setup. Your checklist and reminder times are saved." };
  if (Notification.permission === "denied") return { enabled: false, message: "Notifications are blocked for this site. Allow them in your browser settings to receive reminders." };
  const worker = await navigator.serviceWorker.getRegistration("/"), subscription = await worker?.pushManager.getSubscription();
  const enabled = subscription ? await store.rpc("checklist_push_status", { p_trip: trip, p_endpoint: subscription.endpoint }) : false;
  return { enabled: Boolean(enabled), message: enabled ? "Reminders are on for this trip on this device. Delivery depends on your browser, connection and notification settings." : "Enable reminders on this device. Only trips you enable here will send notifications." };
}
export async function setChecklistNotifications(store, trip, enabled) {
  if (store.local || store.guest || store.demo) throw new Error("Sign in to enable scheduled reminders for your trip.");
  if (!capable()) throw new Error("Push reminders aren’t supported in this browser. On iPhone, use the installed Home Screen app.");
  if (!config.checklistPushPublicKey) throw new Error("The site owner still needs to enable scheduled notifications. Your reminder times are saved.");
  // Called only by a person's click. AI tools never request device permissions.
  if (enabled && await Notification.requestPermission() !== "granted") throw new Error("Notifications weren’t enabled. You can keep using the checklist and allow them later.");
  const worker = await registration();
  let subscription = await worker.pushManager.getSubscription();
  if (enabled && !subscription) subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey() });
  if (subscription) await store.rpc("register_checklist_push", { p_trip: trip, p_subscription: subscription.toJSON(), p_enabled: enabled });
  return checklistNotificationState(store, trip);
}
export async function forgetChecklistDevice(store) {
  if (!capable()) return;
  const worker = await navigator.serviceWorker.getRegistration("/"), subscription = await worker?.pushManager.getSubscription();
  if (!subscription) return;
  try { await store.rpc("forget_checklist_push", { p_endpoint: subscription.endpoint }); } catch { /* Unsubscribing locally still prevents delivery to this device. */ }
  await subscription.unsubscribe();
}
const seen = new Set();
export function showDueChecklistReminders(snapshot, user, toast, now = Date.now()) {
  if (!snapshot || snapshot.trip.archived || snapshot._offline) return;
  let count = 0;
  for (const item of snapshot.checklist || []) {
    const due = checklistReminderAt(item), key = `${user}:${item.id}:${item.reminder_revision || item.version}`;
    if (due == null || due > now || due < now - 86400000 || seen.has(key)) continue;
    seen.add(key);
    if (count++ < 3) toast(`Checklist reminder: ${item.title}`);
  }
}
