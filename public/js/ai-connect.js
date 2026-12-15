import { escapeHtml as e } from "./domain.js";
import { icon } from "./icons.js";

export const aiStarters = [
  { id: "edit", title: "Edit an existing trip", description: "Change days, stays, transport, checklist tasks or expenses while keeping the same trip.", prompt: "Use elsewhere to edit an existing trip. Show my trips so I can choose, then read its latest plan and ask what I want changed. Apply my requested changes to the same trip and record IDs. Preserve other plans, people, documents, map pins and expenses. Read get_checklist before task edits; use save_checklist with current IDs/versions and reorder_checklist for order changes. Do not delete/recreate the trip or reimport existing stops. Ask only for missing details or conflicting edits, not a second chat approval for each requested change. Read get_trip_permissions before administration; users can add/edit, while admins handle removal, access and invitation changes. Use list_trip_themes/set_trip_theme for appearance changes and get_trip_capabilities for other trip actions. Respect the AI app's tool-permission controls." },
  { id: "plan", title: "Plan a new trip", description: "Work out the details with your AI, then save the plan and preparation checklist when you’re ready.", prompt: "Use elsewhere to help me plan a new trip. Ask about missing dates or trip length, travellers, travel, stays, budget, pace, food and interests in small batches. Reuse what I already tell you. Include outstanding hotel/train/cab bookings and preparation tasks in a priority-ordered checklist; skip confirmed bookings, invent no deadlines and set reminders only if I request them. Use your native interactive question/form tool when available, with appropriate fields and choices including undecided, custom answers and skipping; otherwise ask short chat questions. Wait for my answers. Research specific transport services based on the route, season, budget and comfort; never default to one brand or vehicle type. End the complete plan with a choice: Copy & paste into elsewhere (no sign-in), or Save directly (Google sign-in and connected MCP required). After I approve the plan, default to the complete paste export unless I chose direct saving. Do not require an exact phrase or a separate formatting request. For paste export, read elsewhere’s planning guide, include its available theme IDs and a selected root theme, and return the complete elsewhere-plan-v2 JSON in one code block with no extra text. If MCP is unavailable, offer paste instead; never claim an unconfirmed save." },
];
const startersPanel = () => `<section class="ai-starters" aria-labelledby="ai-starters-title"><h3 id="ai-starters-title">Try it after connecting</h3><div class="ai-starter-grid">${aiStarters.map((item) => `<article><h4>${e(item.title)}</h4><p>${e(item.description)}</p><details><summary>View prompt</summary><p>${e(item.prompt)}</p></details><button type="button" class="btn secondary sm" data-ai-starter="${item.id}">${icon("copy")} Copy prompt</button></article>`).join("")}</div><label class="ai-starter-fallback" hidden>Copy this prompt<textarea readonly rows="5" aria-label="Prompt to copy"></textarea></label><details class="ai-permission-help"><summary>Why does my AI ask for approval?</summary><p>Your AI app controls tool approvals. A clear request is enough for routine edits in <em class="app-name">elsewhere</em>; we don’t add a second approval step. If your AI app offers a remember-approval option, you can choose it there. Deletions and resets still need a review.</p></details></section>`;

// Public connection metadata only. Never include an account token, trip ID,
// auth callback or user-provided query parameter in an install link.
export function mcpEndpoint(config) {
  try {
    const explicit = config.mcpUrl?.trim();
    const url = new URL(explicit || `${config.supabaseUrl.replace(/\/$/, "")}/functions/v1/mcp`);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || /YOUR[-_]|example\.(com|org)/i.test(url.href)) return "";
    return url.href;
  } catch { return ""; }
}

export function aiConnectionProviders(endpoint) {
  const claude = new URL("https://claude.ai/customize/connectors");
  claude.search = new URLSearchParams({ modal: "add-custom-connector", connectorName: "elsewhere", connectorUrl: endpoint }).toString();
  return [
    { id: "claude", name: "Claude", mark: "C", href: claude.href, prefill: true, label: "Connect Claude", hint: "Opens the connection form with the name and URL filled in.", steps: "Review the filled-in details and connect. If sign-in clears the form, open this link again." },
    { id: "chatgpt", name: "ChatGPT", mark: "G", href: "https://chatgpt.com/plugins", label: "Connect ChatGPT", hint: "Copies the URL and opens ChatGPT’s Plugins screen.", steps: "Select + → Add custom MCP server. Name it elsewhere, paste the URL and choose OAuth. Availability depends on your ChatGPT account." },
    { id: "gemini", name: "Gemini", mark: "✧", href: "https://gemini.google.com/apps", label: "Connect Gemini", hint: "Copies the URL and opens Connected Apps. Currently limited to eligible US personal accounts.", steps: "Under Custom apps, select Add a custom app, paste the URL and select Next. Requires an eligible US personal account, age 18+, English and Keep Activity on." },
  ];
}

// Also used inside Plan with AI so connecting goes straight to the provider,
// without opening a separate instructions or connections page first.
export function aiConnectionSetup(config) {
  const endpoint = mcpEndpoint(config);
  if (!endpoint) return '<p>AI connections are unavailable in this preview.</p>';
  return `<p>Choose your AI to open its connection screen.</p><div class="row wrap">${aiConnectionProviders(endpoint).map(provider => `<a class="btn secondary sm" href="${e(provider.href)}" target="_blank" rel="noopener noreferrer" data-connect-provider="${provider.id}">${e(provider.label)} ${icon("arrow")}</a>`).join("")}</div><label class="field"><span>MCP server URL</span><input id="ai-server-url" type="url" readonly value="${e(endpoint)}" spellcheck="false"></label><p class="field-hint">Claude fills this in. For ChatGPT or Gemini, the URL is copied for you to paste.</p><p class="ai-connect-status field-hint" role="status" aria-live="polite"></p>`;
}

export function aiConnectPanel(config) {
  const endpoint = mcpEndpoint(config);
  return `<section class="ai-connect" aria-labelledby="ai-connect-title"><h2 id="ai-connect-title">Connect your AI</h2><p>Plan a new trip or update an existing one from your AI. Keep your itinerary, people, documents and expenses together in <em class="app-name">elsewhere</em>.</p><div class="ai-provider-grid">${aiConnectionProviders(endpoint).map((provider) => `<article class="ai-provider-card" data-provider="${provider.id}"><span class="ai-provider-mark" aria-hidden="true">${provider.mark}</span><h3>${provider.name}</h3><p>${provider.hint}</p>${endpoint ? `<a class="btn secondary sm" href="${e(provider.href)}" target="_blank" rel="noopener noreferrer" data-connect-provider="${provider.id}">${e(provider.label)} ${icon("arrow")}</a>` : '<button type="button" class="btn secondary sm" disabled>Unavailable in preview</button>'}<details><summary>Connection steps</summary><p>${provider.steps}</p></details></article>`).join("")}</div>${endpoint ? `<div class="ai-server-url"><label for="ai-server-url">MCP server URL</label><div><input id="ai-server-url" type="url" readonly value="${e(endpoint)}" spellcheck="false"><button type="button" class="btn secondary sm" data-copy-mcp>${icon("copy")} Copy URL</button></div><p class="field-hint">If setup doesn’t open automatically, paste this URL into your AI’s custom connector form.</p></div>` : '<p class="field-hint">Connection shortcuts become available on the configured website.</p>'}${startersPanel()}<p class="ai-connect-status" role="status" aria-live="polite"></p><p class="field-hint">You review and approve access on <em class="app-name">elsewhere</em>. Connected apps can read and edit trips you participate in. Disconnect them below at any time.</p></section>`;
}

export function bindAiConnect(root, config) {
  const endpoint = mcpEndpoint(config);
  const status = root.querySelector(".ai-connect-status");
  const input = root.querySelector("#ai-server-url");
  const copy = async () => {
    try { await navigator.clipboard.writeText(endpoint); return true; }
    catch {
      input?.focus(); input?.select();
      return false;
    }
  };
  root.querySelector("[data-copy-mcp]")?.addEventListener("click", async () => {
    status.textContent = await copy() ? "Server URL copied." : "Copy the selected server URL, then paste it into your AI.";
  });
  for (const link of root.querySelectorAll("[data-connect-provider]")) {
    link.addEventListener("click", () => {
      const provider = aiConnectionProviders(endpoint).find((item) => item.id === link.dataset.connectProvider);
      if (provider.prefill) { status.textContent = "Claude opens with the connection details filled in. Review them to continue."; return; }
      // Leave the real anchor's navigation synchronous so popup blockers cannot
      // block it while the asynchronous clipboard permission resolves.
      status.textContent = "Opening setup…";
      copy().then((copied) => { status.textContent = copied ? `Server URL copied. ${provider.steps}` : `${provider.name} opened. Copy the selected server URL. ${provider.steps}`; });
    });
  }
  for (const button of root.querySelectorAll("[data-ai-starter]")) {
    button.addEventListener("click", async () => {
      const starter = aiStarters.find((item) => item.id === button.dataset.aiStarter);
      if (!starter) return;
      try {
        await navigator.clipboard.writeText(starter.prompt);
        const fallback = root.querySelector(".ai-starter-fallback");
        if (fallback) fallback.hidden = true;
        status.textContent = `${starter.title}: prompt copied. Paste it into your connected AI.`;
      } catch {
        const fallback = root.querySelector(".ai-starter-fallback");
        const field = fallback?.querySelector("textarea");
        if (field) { fallback.hidden = false; field.value = starter.prompt; field.focus(); field.select(); }
        status.textContent = "Copy the selected prompt, then paste it into your connected AI.";
      }
    });
  }
}
