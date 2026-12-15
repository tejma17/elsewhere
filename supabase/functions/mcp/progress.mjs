// Progress belongs to the current tool request, never a global session or an
// app notification. Hosts opt in with their own progressToken.
export function createToolProgress(context) {
  const request = context?.mcpReq, token = request?._meta?.progressToken;
  const enabled = (typeof token === "string" || Number.isInteger(token)) && typeof request?.notify === "function";
  let step = 0;
  return async message => {
    if (!enabled || context.mcpReq.signal?.aborted) return;
    try {
      await request.notify({ method: "notifications/progress", params: { progressToken: token, progress: ++step, message } });
    } catch {
      // Losing a progress stream must never turn a committed save into an
      // apparent failure and cause the host to repeat the mutation.
    }
  };
}

export const rpcProgress = {
  mcp_reserve: "Connector access checked.",
  mcp_receipt: "Checked the previous request to avoid duplicate changes.",
  snapshot: "Loaded the trip and its current record versions.",
  trip_totals: "Loaded trip spending totals.",
  my_trip_roles: "Checked your trip roles.",
  read_document_text: "Checked the accessible document text.",
  begin_document_read: "Prepared secure access to read this document.",
  save_trip_context: "Saved the trip style and planning context.",
  finance_history: "Loaded expense history.",
  itinerary_share: "Checked read-only itinerary sharing.",
  invitation: "Loaded the requested invitation details.",
  trip_guests: "Loaded itinerary guest requests.",
  mcp_begin_document_upload: "Prepared document upload access. The file still needs to be uploaded.",
  mcp_document_upload_status: "Checked the document upload status.",
};

export const sharePennyProgress = {
  create_group: "Created the SharePenny group. Linking still needs website review.",
  group_status: "Checked the linked SharePenny group.",
  history: "Loaded SharePenny expense history.",
  ledger: "Loaded the current SharePenny expenses and balances.",
  list_groups: "Loaded your SharePenny groups.",
  operation_status: "Checked the previous SharePenny request.",
  preview_link: "Prepared the SharePenny connection review.",
  record_settlement: "Recorded the confirmed payment in SharePenny.",
  save_expense: "Saved the expense in SharePenny.",
  sync_people: "Prepared trip participants in SharePenny.",
};
