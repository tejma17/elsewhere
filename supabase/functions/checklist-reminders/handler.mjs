// Bounded cron worker. It never logs subscription credentials or task content.
export function createReminderHandler({ secret, supabaseUrl, serviceKey, send, prepare = async () => {}, fetcher = fetch }) {
  const rpc = async (name, args = {}) => {
    const response = await fetcher(`${supabaseUrl}/rest/v1/rpc/ew_${name}`, {
      method: "POST", headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(args), signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("Reminder storage is unavailable.");
    return response.status === 204 ? null : response.json();
  };
  return async request => {
    const json = (value, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
    if (request.method !== "POST") return json({ error: "Method not supported." }, 405);
    if (!secret || !serviceKey || !supabaseUrl) return json({ error: "Reminders are not configured." }, 503);
    const provided = request.headers.get("authorization") || "", expected = `Bearer ${secret}`;
    const [a,b] = await Promise.all([provided,expected].map(value => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
    if (new Uint8Array(a).some((value,index) => value !== new Uint8Array(b)[index])) return json({ error: "Not authorised." }, 401);
    try {
      // Invalid/missing owner keys must not consume a task's delivery attempts.
      await prepare();
      const jobs = await rpc("claim_checklist_reminders");
      let sent = 0, failed = 0;
      // Five concurrent requests keep a large batch within the function runtime.
      for (let i=0;i<jobs.length;i+=5) await Promise.all(jobs.slice(i,i+5).map(async job => {
        let success = false, gone = false;
        try {
          await send(job.subscription, { title: "Trip checklist reminder", body: job.title, trip_name: job.trip_name, trip_id: job.trip_id, item_id: job.item_id, revision: job.revision });
          success = true; sent++;
        } catch (error) { gone = [404,410].includes(error?.response?.status); failed++; }
        await rpc("finish_checklist_reminder", { p_id: job.id, p_success: success, p_gone: gone });
      }));
      return json({ processed: jobs.length, sent, failed });
    } catch { return json({ error: "Reminders could not be processed. The next scheduled run can retry." }, 503); }
  };
}
