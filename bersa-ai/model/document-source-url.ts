/** Validate that the resolved file URL stays within the registered HTTPS source host family. */
export function isSameTrustedHttpsHostFamily(requestedRaw: string, finalRaw: string): boolean {
  try {
    const requested = new URL(requestedRaw);
    const resolved = new URL(finalRaw);
    const validHost = (hostname: string) => {
      const host = hostname.toLowerCase().replace(/\\.$/, "");
      if (!host || host.includes(":") || /^\\d{1,3}(?:\\.\\d{1,3}){3}$/.test(host)
        || !host.includes(".") || host === "localhost"
        || /\\.(?:localhost|local|internal|test|invalid|example|onion)$/.test(host)) return false;
      return host.split(".").every((label) => label.length > 0 && label.length <= 63
        && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
    };
    const requestedHost = requested.hostname.toLowerCase();
    const resolvedHost = resolved.hostname.toLowerCase();
    const sameHostFamily = resolvedHost === requestedHost
      || resolvedHost.endsWith("." + requestedHost)
      || requestedHost.endsWith("." + resolvedHost);
    return requested.protocol === "https:" && resolved.protocol === "https:"
      && !requested.username && !requested.password && !resolved.username && !resolved.password
      && (!requested.port || requested.port === "443") && (!resolved.port || resolved.port === "443")
      && requested.toString().length <= 2048 && resolved.toString().length <= 2048
      && validHost(requestedHost) && validHost(resolvedHost) && sameHostFamily;
  } catch {
    return false;
  }
}
