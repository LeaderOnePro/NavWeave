/**
 * Local Host binding policy. The host is loopback-only and dry-run-only;
 * these constants are the single source of truth for both.
 */
export const DEFAULT_LOCAL_HOST = "127.0.0.1";
export const DEFAULT_LOCAL_HOST_PORT = 43173;
export const DEFAULT_MAVCTL_BINARY = "mavctl";
export const DEFAULT_MAVCTL_TIMEOUT_MS = 30_000;
export const MAX_REQUEST_BODY_BYTES = 1024 * 1024;

/** Empty/whitespace binary configuration falls back to the default. */
export function resolveMavctlBinary(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? "";
  return trimmed === "" ? DEFAULT_MAVCTL_BINARY : trimmed;
}

/** Bind addresses accepted by `server.listen` — literal loopback only. */
export function isLoopbackBindHost(host: string): boolean {
  return host === "127.0.0.1" || host === "::1";
}

/** Hostnames accepted in browser `Origin` headers (includes `localhost`). */
export function isLoopbackHostname(hostname: string): boolean {
  const normalized =
    hostname.startsWith("[") && hostname.endsWith("]")
      ? hostname.slice(1, -1)
      : hostname;
  return (
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "localhost"
  );
}

/** Throws for any bind address that is not a literal loopback address. */
export function assertLoopbackBindHost(host: string): void {
  if (!isLoopbackBindHost(host)) {
    throw new Error(
      `refusing to bind the NavWeave Local Host to "${host}": only 127.0.0.1 or ::1 are allowed`,
    );
  }
}
