// Each tool invocation owns its stream, counter and lifetime. Messages contain
// stages/counts only: never expense text, people, credentials or database paths.
export function createToolUpdates(context) {
  const request = context?.mcpReq, token = request?._meta?.progressToken;
  const hasProgress = (typeof token === 'string' || Number.isInteger(token)) && typeof request?.notify === 'function';
  const hasLogging = typeof request?.log === 'function';
  let step = 0, last = -Infinity, sent = 0, closed = false;
  const update = async (message, { force = false, level = 'info' } = {}) => {
    if (closed || request?.signal?.aborted || !hasProgress && !hasLogging) return;
    if (!force && (sent >= 100 || Date.now() - last < 150)) return;
    last = Date.now(); sent++;
    try {
      if (hasProgress) await request.notify({ method: 'notifications/progress', params: { progressToken: token, progress: ++step, message } });
      else await request.log(level, message, 'SharePenny');
    } catch {
      // A lost status stream must never fail or repeat the financial action.
      closed = true;
    }
  };
  update.enabled = hasProgress || hasLogging;
  update.finish = async (message, level = 'info') => {
    try { await update(message, { force: true, level }); } finally { closed = true; }
  };
  return update;
}

const starts = {
  capabilities: 'Checking supported SharePenny features.',
  get_profile: 'Loading your account settings.',
  list_groups: 'Loading your groups.',
  get_group: 'Loading group details and permissions.',
  list_expenses: 'Loading the requested expense page.',
  get_expense: 'Loading expense details and individual shares.',
  add_expense: 'Checking the expense before adding it.',
  edit_expense: 'Checking the expense before updating it.',
  append_expense_notes: 'Checking the current expense notes.',
  delete_expense: 'Checking permission to remove this expense.',
  get_history: 'Loading change history.',
  get_balances: 'Loading expenses and recorded payments to calculate balances.',
  get_insights: 'Loading expenses for spending insights.',
  list_settlements: 'Loading recorded payments.',
  record_settlement: 'Checking the confirmed payment and participants.',
  reverse_settlement: 'Checking admin access and the latest payment record.',
  delete_settlement: 'Checking admin access and the latest payment record.',
  preview_import_csv: 'Reading the CSV and checking its people and records.',
  import_csv: 'Checking the CSV mapping and previously saved records.',
  export_csv: 'Loading expenses for the requested export.',
  get_operation_status: 'Checking whether the previous request was saved.',
};
export const toolStart = name => starts[name] || `Starting ${name.replaceAll('_', ' ')}.`;
export function toolFinished(name, result) {
  if (result?.saved === false) return result.state === 'rejected' ? 'This change was declined. Nothing was saved.' : result.state === 'expired' ? 'This proposal expired. Nothing was saved.' : 'Waiting for your review in SharePenny. Nothing has been saved yet.';
  if (result?.replayed) return 'Found the saved result. No duplicate change was made.';
  if (name === 'import_csv') return `Imported ${result.imported} records. Skipped ${result.duplicates} existing records.`;
  if (name === 'get_operation_status') return result.committed ? 'The previous request is confirmed saved.' : 'Request status checked. No committed change was found.';
  const labels = { add_expense: 'Expense saved with its history.', edit_expense: 'Expense updated with its history.', append_expense_notes: 'Notes saved with their history.', delete_expense: 'Expense removed; its history is kept.', record_settlement: 'Payment recorded. No money was transferred.', reverse_settlement: 'Settlement reversed. Balances updated; its history is kept.', delete_settlement: 'Settlement reversed. Balances updated; its history is kept.', export_csv: 'Expense export is ready.' };
  return labels[name] || `Finished ${name.replaceAll('_', ' ')}.`;
}

// Track actual database pages, rather than simulated percentages. The existing
// scan uses this.query, so its pagination/limits and authorization stay intact.
export function withReadProgress(db, progress) {
  if (!progress?.enabled) return db;
  const reading = new Map(), view = { ...db };
  view.query = async (...args) => {
    const rows = await db.query(...args), count = reading.get(args[0]);
    if (count !== undefined) {
      const total = count + rows.length; reading.set(args[0], total);
      const label = args[0].endsWith('/settlements') ? 'recorded payments' : args[0].endsWith('/expenses') ? 'expenses' : 'records';
      await progress(`Loaded ${total} ${label}.`);
    }
    return rows;
  };
  view.scan = async (...args) => {
    reading.set(args[0], 0);
    try { return await db.scan.apply(view, args); } finally { reading.delete(args[0]); }
  };
  view.page = async (...args) => {
    const rows = await db.page(...args);
    await progress(`Loaded ${rows.length} expenses in this page.`);
    return rows;
  };
  return view;
}
