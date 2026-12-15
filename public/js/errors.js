// Display recovery guidance, never provider details, SQL, credentials or traces.
const safeErrors = new WeakSet();
const fallback =
  "Something went wrong. Please try again. If it keeps happening, contact the site owner.";
const network =
  /failed to fetch|fetch failed|network(?:error| request| connection)?|load failed|connection (?:lost|refused|reset)|timed? ?out|timeout|offline|could(?:n.t| not) (?:connect|reach)|internet connection/i;
const internal =
  /\b(?:ew_[a-z_]+|PGRST\d+|SQLSTATE|postgres(?:ql)?|postgrest|supabase|elsewhere_private)\b|\b(?:public|storage|auth)\.[a-z_]+|schema cache|\bmigration\b|\bconstraint\b|\b(?:column|relation|function|table)\b.{0,100}\b(?:does not exist|not found|permission denied)\b|\b(?:select|insert into|delete from|alter table|create function)\b|\bupdate\s+\w+\s+set\b|\b(?:access_token|refresh_token|api[_ -]?key|apikey|client_secret|service.role|bearer|authorization:)\b|\beyJ[a-zA-Z0-9_-]{10,}\.|https?:\/\/|file:\/\/|config\.js|\.sql\b|\bat\s+\S+\([^\n]*:\d+|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|<\/?(?:html|body|script|!doctype)\b|\b(?:TypeError|ReferenceError|SyntaxError)\b|Cannot (?:read|access|set) |is not a function|Unexpected (?:token|end)/i;
const setupCodes = new Set([
  "PGRST200",
  "PGRST202",
  "PGRST203",
  "PGRST204",
  "PGRST205",
  "42883",
  "42703",
  "42P01",
]);
const textOf = (error) =>
  typeof error === "string"
    ? error
    : typeof error?.message === "string"
      ? error.message
      : "";
const clean = (text) =>
  Boolean(text && text.length <= 600 && !internal.test(text));

export function isNetworkError(error) {
  return error?.kind === "network" || network.test(textOf(error));
}

// PT409 is our application conflict code. Keep older deployments and genuine
// transaction conflicts readable while the SQL functions are being updated.
export function isConflictError(error) {
  return ["PT409", "40001", "40P01"].includes(String(error?.code || "")) ||
    Number(error?.status || error?.statusCode || 0) === 409;
}

function describe(error, { action = "" } = {}) {
  const message = textOf(error).trim();
  const code = String(error?.code || "");
  const status = Number(error?.status || error?.statusCode || 0);
  if (
    setupCodes.has(code) ||
    /schema cache|could not find the function|\b(?:column|relation|function)\b.{0,100}does not exist/i.test(
      message,
    )
  ) {
    if (action === "move_entry")
      return [
        "setup",
        "Moving stops needs a site update. Your itinerary has not changed. Please try again later.",
      ];
    if (action.startsWith("commit_plan"))
      return [
        "setup",
        "Importing plans needs a site update. Your draft is still here. Please try again later.",
      ];
    if (action === "save_expense" || action === "apply_finance_operation")
      return [
        "setup",
        "Saving expenses needs a site update. Keep your draft and try again later.",
      ];
    return [
      "setup",
      "This feature needs a site update. Please try again later.",
    ];
  }
  if (code === "PGRST002" || code.startsWith("08") || status >= 500)
    return [
      "service",
      "The service is temporarily unavailable. Please try again in a little while.",
    ];
  if (isNetworkError(error))
    return [
      "network",
      "We couldn’t connect. Check your internet connection and try again.",
    ];
  if (isConflictError(error))
    return [
      "conflict",
      clean(message)
        ? message
        : "Someone updated this trip. Refresh it and review your change before trying again.",
    ];
  if (
    status === 401 ||
    /^(?:PGRST30\d|session_not_found|refresh_token_not_found|refresh_token_already_used|bad_jwt|invalid_credentials)$/.test(
      code,
    ) ||
    /JWT|invalid refresh token|token (?:expired|is expired)/i.test(message)
  )
    return [
      "auth",
      "Your sign-in has expired. Sign in with Google again, then retry.",
    ];
  if (
    status === 413 ||
    /payload too large|request body too large/i.test(message)
  )
    return [
      "validation",
      "This file is too large. Choose a file of 10 MB or less.",
    ];
  if (code === "DRIVE_QUOTA")
    return [
      "limit",
      "Your Google Drive storage or upload allowance is full. Free up some space or try again later.",
    ];
  if (
    status === 429 ||
    ["402", "507"].includes(String(status)) ||
    /quota|rate.?limit|too many requests|storage.{0,30}(?:full|limit)|(?:usage|search|request) (?:allowance|limit).{0,30}(?:reached|exceeded)/i.test(
      message,
    )
  )
    return [
      "limit",
      "The service has reached its temporary usage limit. Please try again later.",
    ];
  if (
    code === "42501" ||
    status === 403 ||
    /permission denied|row.level security|insufficient privilege/i.test(message)
  ) {
    const permission =
      /^(?:Only the (?:sender|uploader)|Only trip admins|Only participants|Trip access required|File unavailable)/i.test(
        message,
      );
    return [
      "permission",
      permission && clean(message)
        ? message
        : "You don’t have permission to do that. Reopen the trip or ask a participant for access.",
    ];
  }
  if (code === "23505")
    return [
      "conflict",
      "This item is already saved. Refresh to see the latest version.",
    ];
  if (code === "23503")
    return [
      "conflict",
      "A related item changed or was removed. Refresh the trip and try again.",
    ];
  if (["23502", "23514", "22P02", "22007", "22008", "22003"].includes(code))
    return [
      "validation",
      "Some details aren’t valid. Check the form and try again.",
    ];
  if (status === 404 || code === "PGRST116")
    return [
      "missing",
      "This item is no longer available, or you no longer have access. Refresh and try again.",
    ];
  if (error?.name === "AbortError")
    return [
      "cancelled",
      "The request was cancelled. Please try again when you’re ready.",
    ];
  // P0001 belongs to our validation functions; other unknown database errors
  // must not pass through, even when they look like plain English.
  if (code && /^(?:[0-9A-Z]{5}$|PGRST)/i.test(code) && code !== "P0001")
    return ["unknown", fallback];
  if (
    /database|internal server|server error|backend|\bSQL\b|violates|stack trace/i.test(
      message,
    )
  )
    return ["unknown", fallback];
  if (
    error?.name &&
    /^(?:TypeError|ReferenceError|SyntaxError|InvalidPDFException|UnknownErrorException|NotReadableError)$/.test(
      error.name,
    )
  )
    return ["unknown", fallback];
  return ["validation", clean(message) ? message : fallback];
}

export function friendlyMessage(error, options) {
  if (error && typeof error === "object" && safeErrors.has(error))
    return error.message;
  return describe(error, options)[1];
}

export function appError(error, options) {
  if (error && typeof error === "object" && safeErrors.has(error)) return error;
  const [kind, message] = describe(error, options);
  const safe = new Error(message);
  safe.name = "AppError";
  safe.kind = kind;
  // Keep classification for offline/conflict recovery, without raw diagnostics.
  if (error?.code) safe.code = String(error.code);
  if (error?.status) safe.status = Number(error.status);
  safeErrors.add(safe);
  return safe;
}
