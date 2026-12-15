// Owner-side packaging only. The website still has no Node app/build pipeline.
import { readFile, writeFile, mkdir, readdir, copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { planningGuide, managementGuide, mcpWorkflow } from "./planning-guide.mjs";

const base = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(base);
const config = JSON.parse(await readFile(path.join(base, "publication.json"), "utf8"));
for (const key of ["siteUrl", "mcpUrl", "issuerUrl"]) {
  const url = new URL(config[key]);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error(`Use a canonical public HTTPS ${key}.`);
}
const output = path.join(root, "dist", "plugins");
const packages = path.join(base, "packages");
const cases = JSON.parse(await readFile(path.join(base, "review/test-cases.json"), "utf8"));
const description = "Research a practical trip, review the itinerary, and save it to elsewhere. Organize days, stays, transport, priority checklists, shared expenses and document references.";
const shortDescription = "Plan your trip and save the agreed itinerary";
const write = async (folder, file, value) => { const dest = path.join(folder, file); await mkdir(path.dirname(dest), { recursive: true }); await writeFile(dest, value); };
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const license = `Copyright (c) 2026 ${config.publisher.name}. All rights reserved.\n\nPermission is granted to install and use this plugin package with supported AI hosts to access elsewhere in accordance with the website's Terms of Service (${config.siteUrl}/legal/terms). No ownership of the elsewhere service, brand, or backend source is transferred. Other redistribution or reuse requires the copyright holder's permission. Third-party services remain subject to their own terms.\n`;
const skill = (name, text, body) => `---\nname: ${name}\ndescription: ${text}\n---\n\n${body}\n`;
const planningSkill = skill("plan-trip", "Research and refine a practical travel itinerary from preferences, bookings or an existing draft, then save the agreed plan to elsewhere when requested. Use for travel planning, itinerary revision or exporting a plan to elsewhere.", planningGuide);
const manageSkill = skill("manage-trip", "Manage an elsewhere trip's stops, stays, journeys, shared expenses, balances, document references or invitations at the user's direction.", managementGuide);
const common = async (folder) => {
  await write(folder, "skills/plan-trip/SKILL.md", planningSkill);
  await write(folder, "skills/plan-trip/references/mcp-workflow.md", mcpWorkflow);
  await write(folder, "skills/manage-trip/SKILL.md", manageSkill);
  await write(folder, "LICENSE", license);
  await mkdir(path.join(folder, "assets"), { recursive: true });
  for (const asset of ["icon.png", "icon-dark.png"]) {
    const src = path.join(base, "assets", asset);
    await copyFile(src, path.join(folder, "assets", asset));
  }
};
const chatgpt = path.join(packages, "chatgpt");
const claude = path.join(packages, "claude");
const gemini = path.join(packages, "gemini");
await common(chatgpt); await common(claude);
const auth = { type: "oauth", client: { mode: "dcr" }, authorizationServerBase: config.issuerUrl, resource: config.mcpUrl, baseScopes: ["openid", "profile"] };
const manifest = {
  $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", name: config.name, version: config.version,
  description, author: config.publisher, homepage: config.siteUrl, license: "LicenseRef-Elsewhere", keywords: ["travel", "itinerary", "expenses", "trip-planning"],
  ...(config.repositoryUrl ? { repository: config.repositoryUrl } : {}),
  extensions: { "com.openai": {
    interface: { displayName: config.displayName, shortDescription, longDescription: `${description} Planning uses the AI host's available research tools. Current prices, availability and forecasts may be unavailable. Connect your Google-linked elsewhere account to save or manage trips; selected shared-document text can be read at your request; original file bytes and Drive credentials are excluded.`, developerName: config.publisher.name, category: "Travel", capabilities: ["Plan itineraries", "Save trips", "Manage shared expenses"], websiteURL: config.siteUrl, supportURL: `${config.siteUrl}/legal/privacy#contact`, privacyPolicyURL: `${config.siteUrl}/legal/privacy`, termsOfServiceURL: `${config.siteUrl}/legal/terms`, defaultPrompt: ["Help me plan a trip around my dates, budget and travel style.", "Save the itinerary we agreed on to my elsewhere trip.", "Show our trip balances and suggest simpler settlements."], brandColor: "#286960", brandColorDark: "#9fd8cc", composerIcon: "./assets/icon.png", composerIconDark: "./assets/icon-dark.png", logo: "./assets/icon.png", logoDark: "./assets/icon-dark.png" },
    review: { test_cases: cases, ...(config.demoRecordingUrl ? { demo_recording_url: config.demoRecordingUrl } : {}), commerce: false, commerce_description: "The connector records travel plans and shared expenses. It does not book travel, sell products, process payments or transfer money." },
    publication: { release_notes: "SharePenny account connections, group discovery/creation, permanent linking reviews and API-only linked expenses with source permissions and history. Trip admin/user permissions across website and MCP. Admin-only deletions, resets, settlement reversals, sharing and invitations; participant role changes and member-removal reviews. Users retain add/edit access. Private uploads and audit history remain protected." },
  } },
};
await write(chatgpt, "plugin.json", json(manifest));
await write(chatgpt, "mcp.json", json({ $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json", mcpServers: { elsewhere: { type: "streamable-http", url: config.mcpUrl, extensions: { "com.openai": { auth } } } } }));
await write(chatgpt, "README.md", `# elsewhere for ChatGPT\n\n${description}\n\nIncludes portable travel-planning and trip-management skills and a hosted OAuth MCP connection. No local server, AI API key or model API subscription is required by this connector. The host's features and account eligibility still apply. Planning uses available host research tools; the connector itself does not search live fares or book travel. File bytes are not exposed.\n\nMCP endpoint: ${config.mcpUrl}\nWebsite: ${config.siteUrl}\n\nThis package is prepared locally. Deployment, public domain verification, reviewer access, live-host testing and directory approval are separate owner tasks; see the publishing kit.\n`);
await write(claude, ".claude-plugin/plugin.json", json({ name: config.name, displayName: config.displayName, version: config.version, description, author: config.publisher, homepage: config.siteUrl, license: "LicenseRef-Elsewhere", ...(config.repositoryUrl ? { repository: config.repositoryUrl } : {}) }));
await write(claude, ".mcp.json", json({ mcpServers: { elsewhere: { type: "http", url: config.mcpUrl } } }));
await write(claude, "README.md", `# elsewhere for Claude\n\n${description}\n\nThis plugin pairs reusable travel-planning and trip-management skills with elsewhere's remote authenticated MCP connector. It supports planning in chat and saving an agreed plan without copying JSON. It also provides controlled shared-expense, balance, document-reference and invitation tools. It does not book tickets, pay money, read your full Drive or expose document file bytes.\n\nUpload this ZIP through Customize → Plugins → Add → Upload plugin for a private pilot, then connect elsewhere from its Connectors tab. Account/surface eligibility depends on Claude. Public directory publication uses the repository submission flow, not this private upload. Publish this folder in your own GitHub repository once the final endpoint and metadata are settled. No hooks, local executables or subagents are included.\n\nWebsite: ${config.siteUrl}\nPrivacy: ${config.siteUrl}/legal/privacy\nSupport: ${config.publisher.email}\n`);
await write(gemini, "README.md", `# elsewhere for Gemini\n\nGemini Apps uses a remote MCP connected app, not the ChatGPT/Claude plugin ZIP format. Connect the same HTTPS endpoint and user-delegated OAuth server. The read-only plan_trip tool turns a planning request into a short discovery conversation: dates or days, group, travel, stays, budget, comfort/pace, food and interests. It returns up to three missing questions at a time, then the shared research and saving workflow. get_planning_guide remains available for the detailed guide. This is not a hosted model or a guarantee that every host follows guidance. After an owner update, refresh the custom app’s schema or reconnect it and start a new chat. Registered apps require a new console version/tool sync before publication.\n\nlisting.json is a copy-ready console worksheet, NOT a Google import manifest. Register and test through Google Connected Console using its current fields and requirements; choose user-delegated Authorization Code with DCR where supported. Do not use machine-to-machine auth for travellers. Custom-app/developer-mode access and publication depend on account, country and rollout eligibility.\n\nPublic registration requires MCP-domain verification, OAuth/account linking, seeded reviewer access, tool sync, confirmation settings, tester selection and Google review. Use the provider guide in the publishing kit. Never claim the ZIP has been installed in Gemini.\n`);
await write(gemini, "listing.json", json({ document_type: "console-worksheet-not-import-manifest", name: "elsewhere", description: "Plan travel, save agreed itineraries, and manage shared trip expenses and document references with your elsewhere account.", website_url: config.siteUrl, privacy_policy_url: `${config.siteUrl}/legal/privacy`, terms_of_service_url: `${config.siteUrl}/legal/terms`, endpoint: config.mcpUrl, authorization_model: "User-delegated Authorization Code", issuer: config.issuerUrl, registration: "DCR when supported; otherwise register a dedicated provider client and exact console callbacks", scopes: ["openid", "profile"], capabilities: ["Personalise a plan through adaptive trip questions", "Save an agreed travel itinerary", "Organize stays and meaningful transport", "Maintain priority checklists and optional reminders", "Record shared expenses and calculate balances"], example_prompts: ["@elsewhere help me plan a trip. Ask about my dates, group and preferences first.", "@elsewhere save the itinerary we agreed on to my trip.", "Show simplified trip balances using elsewhere."], location_context_required: false, ai_workflow_tool: "plan_trip", requires_confirmation: ["update_trip", "review_join_request", "prepare_removal"], notes: "Also review all write tools' confirmation policies in the console. A suggested simplified transfer is not a paid settlement. File uploads/previews remain on the website." }));
await mkdir(path.join(gemini, "assets"), { recursive: true }); await copyFile(path.join(base, "assets/icon.png"), path.join(gemini, "assets/icon.png"));
await write(gemini, "planning-guide.md", planningGuide + "\n\n" + mcpWorkflow);
await write(path.join(root, "docs", "features"), "TRAVEL_PLANNING_PROMPT.md", `# Travel planning prompt\n\nKnown trip details (optional): destination, dates or number of days, budget, travellers and existing bookings. Unknown details may be left blank.\n\n${planningGuide}\n`);

const readiness = { package_version: config.version, generated_at: new Date().toISOString(), local_package_only: true, live_host_compatibility_verified: false, publication_complete: false, owner_actions: [
  "Reconcile the current schema history using supabase/migrations/README.md and apply only pending files. Build and deploy the affected MCP/document functions and static website. Use docs/operations/CHECKLIST_REMINDERS.md for optional scheduled-push setup.",
  "Resolve/verify the final MCP hostname; the default supabase.co function URL cannot serve the provider challenge file at the hostname root. Use the supplied gateway or another controlled origin.",
  "Set the final mcpUrl/issuerUrl in publication.json and MCP_RESOURCE_URL on the server, then rebuild before submission.",
  "Verify the publisher identity and select publication countries in each provider portal.",
  "Provide accessible seeded reviewer credentials privately; test the Google-only login with the review team.",
  "Run the positive/negative cases in each target host and mobile/desktop surfaces, and record the actual results.",
  ...(!config.demoRecordingUrl ? ["Record/upload the demonstration and set demoRecordingUrl; none is fabricated in this package."] : []),
  ...(!config.repositoryUrl ? ["Publish the Claude package folder in a public GitHub repository and set repositoryUrl before its directory submission."] : []),
  "Complete provider scans/review and explicitly publish only after approval."
] };
await mkdir(output, { recursive: true });
await write(output, "READINESS.json", json(readiness));
const zipScript = `import pathlib,sys,zipfile\nroot=pathlib.Path(sys.argv[1])\nwith zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED) as z:\n for p in sorted(root.rglob('*')):\n  if p.is_file():\n   info=zipfile.ZipInfo(p.relative_to(root).as_posix(),(2026,11,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16;z.writestr(info,p.read_bytes())\n`;
const zip = (src, target) => { const result = spawnSync("python3", ["-c", zipScript, src, target], { encoding: "utf8" }); if (result.status !== 0) throw new Error(result.stderr || "ZIP creation failed"); };
for (const [provider, folder] of [["chatgpt", chatgpt], ["claude", claude]]) zip(folder, path.join(output, `elsewhere-${provider}-${config.version}.zip`));
const kit = path.join(output, "publishing-kit");
for (const folder of ["review", "gateway"]) {
  const copyTree = async (src, dest) => { await mkdir(dest, { recursive: true }); for (const entry of await readdir(src, { withFileTypes: true })) { if (entry.isDirectory()) await copyTree(path.join(src, entry.name), path.join(dest, entry.name)); else await copyFile(path.join(src, entry.name), path.join(dest, entry.name)); } };
  await copyTree(path.join(base, folder), path.join(kit, folder));
}
for (const [folder, file] of [["integrations", "MCP_PUBLISHING.md"], ["features", "TRAVEL_PLANNING_PROMPT.md"], ["operations", "CHECKLIST_REMINDERS.md"]]) await copyFile(path.join(root, "docs", folder, file), path.join(kit, file));
await copyFile(path.join(output, "READINESS.json"), path.join(kit, "READINESS.json"));
await copyFile(path.join(base, "publication.json"), path.join(kit, "publication.json"));
for (const file of await readdir(gemini)) { if (file.endsWith(".md") || file.endsWith(".json")) await copyFile(path.join(gemini, file), path.join(kit, `gemini-${file}`)); }
zip(kit, path.join(output, `elsewhere-publishing-kit-${config.version}.zip`));
const checksums = [];
for (const file of (await readdir(output)).filter((f) => f.endsWith(".zip")).sort()) checksums.push(`${createHash("sha256").update(await readFile(path.join(output, file))).digest("hex")}  ${file}`);
await write(output, "SHA256SUMS", checksums.join("\n") + "\n");
console.log(`Created ChatGPT/Claude plugin ZIPs and publishing kit in ${output}. See READINESS.json for uncompleted owner/publication steps.`);
