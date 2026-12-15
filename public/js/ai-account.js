import { config } from "/config.js";
import { escapeHtml as e } from "./domain.js";
import { friendlyMessage } from "./errors.js";
import { authStorage } from "./auth-storage.js";
import { loadScript } from "./runtime.js";
import { aiConnectPanel, bindAiConnect } from "./ai-connect.js";
import { aiProviderForGrant, aiPlanningPrompt, aiLaunchLink, bindAiLaunch } from "./ai-launch.js";
import { createSharePennyClient } from "./sharepenny-client.js";
import {prepareTripDeparture} from './trip-departure.js';
import {connectionDetailsMarkup,recordConnectionDevice} from './connection-details.js';

const root = document.getElementById("ai-page");
const params = new URLSearchParams(location.search);
const view = root.dataset.view;
let client, user;
const sharepenny = createSharePennyClient(() => client);
const panel = (title, body) => { root.innerHTML = `<section class="panel"><h1>${e(title)}</h1>${body}<p id="ai-error" class="ai-error" role="alert" hidden></p></section>`; };
const showError = (error) => {
  const node = document.getElementById("ai-error");
  if (node) { node.hidden = false; node.textContent = friendlyMessage(error); }
};
const unwrap = ({ data, error }) => { if (error) throw error; return data; };
const identity = () => `<p class="ai-account-id">Signed in as ${e(user.email || "your Google account")}</p>`;
const busy = async (button, run) => {
  const label = button.textContent; button.disabled = true; button.textContent = "Please wait…";
  try { await run(); } catch (error) { showError(error); }
  finally { if (button.isConnected) { button.disabled = false; button.textContent = label; } }
};
const redirect = (value) => {
  const url = new URL(value);
  // Auth-server supplied, registered callback only. Never use a URL from query
  // parameters, HTML or a tool's stored prose as a navigation destination.
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))) throw new Error("This connection has an unsupported return address.");
  location.assign(url.href);
};

async function consent() {
  const id = params.get("authorization_id");
  if (!id || !/^[a-zA-Z0-9_-]{1,200}$/.test(id)) throw new Error("Open the elsewhere connection from your AI app to begin.");
  if (!client.auth.oauth?.getAuthorizationDetails) throw new Error("Account linking needs a site update. Please try again later.");
  const details = unwrap(await client.auth.oauth.getAuthorizationDetails(id));
  if (!details.authorization_id && details.redirect_url) { redirect(details.redirect_url); return; }
  const scopes = (details.scope || "").split(/\s+/).filter(Boolean);
  const callback = new URL(details.redirect_uri);
  panel(`Connect ${aiProviderForGrant(details)?.name || details.client?.name || "this AI app"}?`, `${identity()}<p>You’re giving this app access to your <em>elsewhere</em> account. It can:</p><ul><li>Read and update <strong>all trips you participate in</strong>, including shared plans, notes and people.</li><li>Add or correct expenses, view balances and history, and record payments you tell it have already happened.</li><li>Find document names, link tickets/bookings and open a file upload panel. Files you choose can be saved in your own Google Drive and attached to a stay, place or journey. Private document names stay hidden by default. When you ask it to read a shared PDF, DOCX or image, extracted text can be sent to your AI. Text is prepared automatically in the background through Google Drive conversion/OCR; original file bytes and Google credentials are never returned in tool results.</li><li>Respect your role in each trip. Users can add and edit; admins can also manage access and prepare deletions, resets and reversals for confirmation here.</li></ul><p class="field-hint">This app can act with your account’s trip permissions. Connecting it grants account access, beyond the tools shown here. Only connect an app you trust.</p>${scopes.length ? `<p class="small">Requested identity scopes: ${scopes.map(e).join(", ")}</p>` : ""}<p class="small">Return to: <strong>${e(callback.hostname)}</strong>. The app name is provided by the requesting client.</p><label class="check-field"><input type="checkbox" id="ai-consent-check">I want to connect this app to my account.</label><div class="ai-actions"><button class="btn" id="ai-allow" disabled>Connect app</button><button class="btn secondary" id="ai-deny">Cancel</button></div><p class="small">You can disconnect it later in <a href="/connections">Connections</a>. <a href="/legal/privacy">Privacy</a> · <a href="/legal/terms">Terms</a></p>`);
  const allow = root.querySelector("#ai-allow");
  root.querySelector("#ai-consent-check").onchange = (event) => { allow.disabled = !event.target.checked; };
  allow.onclick = () => busy(allow, async () => { const result = unwrap(await client.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })); await recordConnectionDevice(client,{p_authorization:id}); redirect(result.redirect_url); });
  const deny = root.querySelector("#ai-deny");
  deny.onclick = () => busy(deny, async () => { const result = unwrap(await client.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })); redirect(result.redirect_url); });
}

const actions = {
  remove_member: ["Remove this participant?", "They will lose trip access. Their SharePenny membership, expense history and own Drive uploads remain. They can rejoin as a user with a code generated after removal, or with an admin’s approval."],
  delete_trip: ["Delete this trip?", "This removes access to the trip, its plans and expenses for everyone. It cannot be restored in the app. Uploaded files remain in their owners’ Drive and My uploads."],
  remove_record: ["Remove this item?", "Removing a visit keeps its saved place; connections for that visit are removed too. Removing an expense or reversing a settlement updates shared balances and keeps its history. Uploaded files remain."],
  restore_record: ["Restore this item?", "The selected item becomes active again. Restoring an expense or settlement recalculates balances. Restoring a visit does not restore its retired connections."],
  reset_itinerary: ["Reset this itinerary?", "Remove all scheduled visits, Ideas, stays and journeys. Saved places, files and expenses remain. There is no bulk undo."],
  reset_places: ["Remove all saved places?", "Remove all saved places, their visits, stays and journeys. Files and expenses remain. There is no bulk undo."],
  clear_trip: ["Clear all trip content?", "Clear plans and places, detach documents and start a new expense ledger. Trip details and people remain. Earlier financial history is retained; files stay in My uploads. This does not undo real payments. There is no bulk undo."],
  leave_trip: ["Leave this trip?", "Settle your own outstanding balance first. You will lose trip access, while your SharePenny membership and expense history remain. Your own uploads stay in My uploads. The last admin must make another participant an admin before leaving."],
  rotate_invitation: ["Replace the invitation code?", "The previous invitation code and link stop working. Participants keep their access."],
  disable_invitation: ["Disable invitations?", "New people cannot join through the invitation code. Current participants keep their access."],
};
async function review() {
  const id = params.get("request");
  if (!/^[0-9a-f-]{36}$/i.test(id || "")) throw new Error("Open the review link from your AI to continue.");
  const request = unwrap(await client.rpc("ew_mcp_review", { p_request: id }));
  const [title, description] = actions[request.action] || ["Review this change", "Check this request before confirming."];
  const done = request.status !== "pending";
  const expired = new Date(request.expires_at).getTime() < Date.now();
  panel(title, `${identity()}<h2>${e(request.summary.trip_name)}</h2>${request.summary.record_name ? `<p><strong>${e(request.summary.record_name)}</strong></p>` : ""}<p>${e(description)}</p>${request.summary.counts ? `<div class="ai-counts">${Object.entries(request.summary.counts).map(([key, count]) => `<span class="pill neutral">${e(count)} ${e(key)}</span>`).join("")}</div>` : ""}${done ? `<p>This request was ${e(request.status)}.</p>` : expired ? '<p>This request expired. Ask your AI for a fresh review.</p>' : '<p>The request expires in 15 minutes. If the trip changes, you’ll need a fresh review.</p><label class="check-field"><input type="checkbox" id="ai-review-check">I have reviewed this change and want to confirm it.</label><div class="ai-actions"><button class="btn danger" id="ai-confirm" disabled>Confirm change</button><button class="btn secondary" id="ai-cancel">Cancel request</button></div>'}<div class="ai-actions"><a class="btn secondary" href="/trips/${encodeURIComponent(request.trip_id)}">Back to trip</a></div>`);
  if (done || expired) return;
  const confirm = root.querySelector("#ai-confirm");
  root.querySelector("#ai-review-check").onchange = (event) => { confirm.disabled = !event.target.checked; };
  for (const [selector, decision] of [["#ai-confirm", "confirm"], ["#ai-cancel", "cancel"]]) {
    const button = root.querySelector(selector);
    button.onclick = () => busy(button, async () => {
      if(decision==='confirm'&&request.action==='leave_trip')await prepareTripDeparture(client,request.trip_id);
      const result = unwrap(await client.rpc("ew_mcp_review", { p_request: id, p_decision: decision }));
      panel(result.status === "completed" ? "Change confirmed" : "Request cancelled", `<p>${result.status === "completed" ? "The requested change has been saved." : "Nothing was changed."}</p><div class="ai-actions"><a class="btn" href="/trips">Your trips</a></div>`);
    });
  }
}

async function connections() {
  void (async()=>{try{if(navigator.globalPrivacyControl===true||navigator.doNotTrack==='1')await client.rpc('ew_usage_preferences',{p_enabled:false});else await client.rpc('ew_usage_record',{p_events:[{id:crypto.randomUUID(),feature:'ai_setup_view',at:new Date().toISOString()}],p_form:/Android|iPhone|Mobile/.test(navigator.userAgent)?'mobile':'desktop'});}catch{}})();
  panel("Your connections", `${identity()}<section class="sp-connection" id="sharepenny-connection"><h2>SharePenny</h2><p role="status">Checking your account connection…</p></section>${aiConnectPanel(config)}<section class="ai-connected" aria-labelledby="ai-connected-title"><h2 id="ai-connected-title">Connected AI apps</h2><div id="ai-grants"><p>Loading connected apps…</p></div><p class="field-hint">Dates and times use your device’s timezone. The device shown is where you authorised the connection; older connections may not have it recorded. Disconnecting revokes the AI app’s account grant and refresh sessions. Already-issued access tokens may work until they expire. Google Drive authorisation is managed separately in your profile.</p></section><div class="ai-actions"><a class="btn secondary" href="/trips">Your trips</a></div>`);
  const deviceDetails=loadConnectionDetails();
  void loadSharePennyConnection(deviceDetails);
  bindAiConnect(root, config);
  const grantRoot = root.querySelector("#ai-grants");
  let grants;
  try {
    if (!client.auth.oauth?.listGrants) throw new Error("Connected apps couldn’t load. Please try again later.");
    const [grantResult,devices]=await Promise.all([client.auth.oauth.listGrants(),deviceDetails]);
    grants = unwrap(grantResult);
    grantRoot.innerHTML = grants.length ? grants.map((grant, index) => `<article class="ai-grant"><div><strong>${e(aiProviderForGrant(grant)?.name || grant.client.name || "Connected app")}</strong>${connectionDetailsMarkup(grant.granted_at,devices.find(item=>item.kind==='ai'&&item.client_id===grant.client.id)?.device)}</div><div class="row wrap">${aiProviderForGrant(grant) ? aiLaunchLink(aiProviderForGrant(grant), aiPlanningPrompt()) : ""}<button type="button" class="btn secondary sm" data-revoke="${index}">Disconnect</button></div></article>`).join("") : '<p>No AI apps are connected to this account yet.</p>';
    bindAiLaunch(grantRoot, { prompt: aiPlanningPrompt(), status: root.querySelector(".ai-connect-status") });
  } catch (error) {
    grantRoot.innerHTML = '<p>Connected apps couldn’t load.</p><button type="button" class="btn secondary sm" id="ai-grants-retry">Try again</button>';
    root.querySelector("#ai-grants-retry").onclick = () => connections();
    showError(error);
    return;
  }
  for (const button of root.querySelectorAll("[data-revoke]")) button.onclick = () => {
    if (!window.confirm("Disconnect this AI app from elsewhere?")) return;
    return busy(button, async () => { unwrap(await client.auth.oauth.revokeGrant({ clientId: grants[Number(button.dataset.revoke)].client.id })); await connections(); });
  };
}

async function loadConnectionDetails() {
  try { const result=unwrap(await client.rpc('ew_connection_details'));return Array.isArray(result)?result:[]; } catch { return []; }
}

async function loadSharePennyConnection(deviceDetails=loadConnectionDetails()) {
  const section=root.querySelector('#sharepenny-connection');
  if(!section)return;
  try{
    const [status,devices]=await Promise.all([sharepenny.call('connection'),deviceDetails]);
    if(!section.isConnected)return;
    section.innerHTML=`<h2>SharePenny</h2><p>${status.connected?`Connected as <strong>${e(status.display_name)}</strong> · ${e(status.email)}`:'Connect your SharePenny account to use its groups, expenses and settlements in your trips.'}</p>${status.connected?connectionDetailsMarkup(status.connected_at,devices.find(item=>item.kind==='sharepenny')?.device):''}<p class="field-hint">Choose or create a group in your trip’s Expenses tab.</p><div class="ai-actions"><button type="button" class="btn secondary sm" id="sp-account-connect">${status.connected?'Reconnect account':'Connect SharePenny'}</button>${status.connected?'<button type="button" class="btn ghost sm" id="sp-account-disconnect">Disconnect</button>':''}</div>`;
    section.querySelector('#sp-account-connect').onclick=event=>busy(event.target,async()=>{await sharepenny.connect();await loadSharePennyConnection();});
    section.querySelector('#sp-account-disconnect')?.addEventListener('click',event=>{
      if(!confirm('Disconnect SharePenny from Elsewhere? Your SharePenny groups and expenses stay intact. Linked trips keep their group and will need you to reconnect to access expenses.'))return;
      void busy(event.target,async()=>{await sharepenny.call('disconnect_connection');await loadSharePennyConnection();});
    });
  }catch(error){section.innerHTML='<h2>SharePenny</h2><p>Could not check the connection. Please try again.</p><button type="button" class="btn secondary sm" id="sp-account-retry">Try again</button>';section.querySelector('button').onclick=()=>loadSharePennyConnection();}
}

async function start() {
  if (!navigator.onLine) throw new Error("Connect to the internet to manage your connections or review a change.");
  if (!config.supabaseUrl || !config.supabasePublishableKey) {
    if (view !== "connections") throw new Error("Connections are unavailable in the sample preview.");
    panel("Your connections", `<p class="field-hint">Sample preview · no account is connected.</p>${aiConnectPanel(config)}<a class="btn secondary" href="/trips">Your trips</a>`);
    bindAiConnect(root, config);
    return;
  }
  await loadScript("/vendor/supabase-js/supabase.js");
  client = globalThis.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, { auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true, storage: authStorage(localStorage, () => {}) } });
  const sessionUser = await client.auth.getUser();
  if (sessionUser.error && sessionUser.error.name !== "AuthSessionMissingError") throw sessionUser.error;
  user = sessionUser.data?.user;
  if (!user) {
    panel("Sign in with Google", `<p>Use the same account you use for your trips to manage your connections or review an app request.</p><div class="ai-actions"><button class="btn" id="ai-sign-in">Continue with Google</button><a class="btn secondary" href="/">Back to elsewhere</a></div>${view === "connections" ? aiConnectPanel(config) : ""}`);
    if (view === "connections") bindAiConnect(root, config);
    const button = root.querySelector("#ai-sign-in");
    button.onclick = () => busy(button, async () => {
      const target = new URL(location.href); target.searchParams.delete("code");
      unwrap(await client.auth.signInWithOAuth({ provider: "google", options: { redirectTo: target.href, queryParams: { prompt: "select_account" } } }));
    });
    return;
  }
  if (!user.identities?.some((identity) => identity.provider === "google")) throw new Error("Use your Google-linked elsewhere account to continue.");
  const [{ DemoStore }, { createGuestPlans, createPlanningSession }] = await Promise.all([import("./store.js"),import("./guest-plans.js")]);
  const browserPlans = createGuestPlans(DemoStore);
  const planning = createPlanningSession({ user, async rpc(name,args) { return unwrap(await client.rpc(`ew_${name}`,args)); } },browserPlans);
  await planning.syncLocalPlans();

  await ({ consent, review, connections }[view] || connections)();
  if (planning.localSyncError) root.querySelector(".panel")?.insertAdjacentHTML("beforeend",'<p role="status">Your browser plans are still on this device. <a href="/trips?local=1">Open them and retry saving</a>.</p>');
}
start().catch((error) => { panel("This page needs attention", '<p>Reopen the connection or review from your AI, or return to your trips.</p><div class="ai-actions"><button class="btn secondary" id="ai-retry">Try again</button><a class="btn secondary" href="/trips">Your trips</a></div>'); showError(error); root.querySelector("#ai-retry").onclick = () => location.reload(); });
