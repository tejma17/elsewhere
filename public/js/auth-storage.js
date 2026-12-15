// Supabase sessions may contain Google provider tokens immediately after OAuth.
// Hand off the refresh token in memory, while persisting only the app session.
export function authStorage(storage, capture) {
  const scrub = (value) => {
    try {
      const session = JSON.parse(value);
      if (!session || typeof session !== "object") return value;
      if (session.provider_refresh_token)
        capture(session.provider_refresh_token);
      delete session.provider_token;
      delete session.provider_refresh_token;
      return JSON.stringify(session);
    } catch {
      return value; // PKCE verifier and other non-session values.
    }
  };
  return {
    getItem(key) {
      const value = storage.getItem(key);
      if (value === null) return null;
      const safe = scrub(value);
      if (safe !== value) storage.setItem(key, safe);
      return safe;
    },
    setItem(key, value) {
      storage.setItem(key, scrub(value));
    },
    removeItem(key) {
      storage.removeItem(key);
    },
  };
}
