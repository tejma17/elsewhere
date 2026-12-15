// One bounded presentation/research contract shared by the browser and MCP.
// AI-provided text is data. Themes never contain CSS, markup or remote assets.
export const TRIP_THEMES = Object.freeze({
  classic: "Mixed / travel notebook", tropical: "Coast & islands", alpine: "Mountains",
  urban: "City", woodland: "Forests", desert: "Desert", countryside: "Countryside",
  heritage: "Heritage", winter: "Snow & winter",
});
export const ENVIRONMENTS = Object.freeze(["beach", "island", "mountain", "city", "forest", "desert", "countryside", "heritage", "snow", "lake"]);

// Appearance is an explicit shared trip setting. Unstyled trips use the neutral notebook.
export function suggestedTripTheme() { return "classic"; }
export function tripTheme(trip) {
  const theme = trip?.destination_profile?.theme;
  return Object.hasOwn(TRIP_THEMES, theme) ? theme : "classic";
}
const object = (value) => value && typeof value === "object" && !Array.isArray(value);
const fail = () => { throw new Error("Review the trip style and research details before saving."); };
const keys = (value, allowed) => { if (!object(value) || Object.keys(value).some((key) => !allowed.includes(key))) fail(); };
const str = (value, max, required = false) => { if (typeof value !== "string" || value.length > max || required && !value.trim()) fail(); return value.trim(); };
const list = (value, max) => { if (!Array.isArray(value) || value.length > max) fail(); return value; };
export function publicSourceUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || value.length > 2048 || !url.hostname.includes(".")) return null;
    return url.href;
  } catch { return null; }
}
export function validateTripContext(data) {
  keys(data, ["destination_profile", "planning_brief"]);
  if (!Object.keys(data).length) fail();
  const result = {};
  if (Object.hasOwn(data, "destination_profile")) {
    const p = data.destination_profile;
    keys(p, ["theme", "environments", "label"]);
    if (!Object.hasOwn(TRIP_THEMES, p.theme)) fail();
    const environments = list(p.environments || [], 4).map((v) => { if (!ENVIRONMENTS.includes(v)) fail(); return v; });
    result.destination_profile = { theme: p.theme, environments: [...new Set(environments)], label: str(p.label || "", 100) };
  }
  if (Object.hasOwn(data, "planning_brief")) {
    const b = data.planning_brief;
    keys(b, ["summary", "assumptions", "decisions", "sources"]);
    const sources = list(b.sources || [], 30).map((source) => {
      keys(source, ["id", "title", "url", "checked_on"]);
      const id = str(source.id, 40, true), url = publicSourceUrl(source.url);
      if (!/^[a-zA-Z0-9_-]+$/.test(id) || !url) fail();
      if (source.checked_on && (!/^\d{4}-\d{2}-\d{2}$/.test(source.checked_on) || new Date(`${source.checked_on}T00:00:00Z`).toISOString().slice(0,10) !== source.checked_on)) fail();
      return { id, title: str(source.title, 200, true), url, ...(source.checked_on ? { checked_on: source.checked_on } : {}) };
    });
    const ids = new Set(sources.map((s) => s.id));
    if (ids.size !== sources.length) fail();
    const decisions = list(b.decisions || [], 20).map((decision) => {
      keys(decision, ["label", "detail", "status", "source_ids"]);
      if (!["booked", "researched", "estimate", "decision_needed"].includes(decision.status)) fail();
      const source_ids = list(decision.source_ids || [], 6).map((id) => { if (!ids.has(id)) fail(); return id; });
      return { label: str(decision.label, 120, true), detail: str(decision.detail, 1200, true), status: decision.status, source_ids: [...new Set(source_ids)] };
    });
    result.planning_brief = { summary: str(b.summary || "", 4000), assumptions: list(b.assumptions || [], 12).map((v) => str(v, 300, true)), decisions, sources };
  }
  return result;
}
