const allowedRemoteFontHosts = new Set(["fonts.bunny.net", "rsms.me", "cdn.jsdelivr.net"]);

/**
 * @description Returns the URL unchanged when it is an HTTPS URL on a known font CDN,
 * otherwise null. Imported decks can carry arbitrary remoteUrl values; without this
 * check the app would auto-load attacker-controlled stylesheets and fonts.
 */
export function sanitizeRemoteFontUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "https:") {
      return null;
    }

    return allowedRemoteFontHosts.has(url.hostname.toLowerCase()) ? url.toString() : null;
  } catch {
    return null;
  }
}
