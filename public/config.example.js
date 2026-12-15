export const config = Object.freeze({
  supabaseUrl: "",
  supabasePublishableKey: "",
  geoapifyKey: "",
  // Optional public VAPID key only. See docs/operations/CHECKLIST_REMINDERS.md.
  checklistPushPublicKey: "",
  // Optional: public canonical MCP endpoint if it uses a custom gateway/domain.
  // Otherwise derived from supabaseUrl + /functions/v1/mcp. Never put tokens here.
  mcpUrl: "",
});
