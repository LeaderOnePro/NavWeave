/**
 * Standalone entry point for the NavWeave Local Host (dry-run only).
 *
 *   pnpm host
 *
 * Binds 127.0.0.1:43173 by default. The bind address is validated against
 * the loopback-only policy; setting NAVWEAVE_LOCAL_HOST to anything else
 * makes startup fail rather than exposing the host on a public interface.
 */
import {
  DEFAULT_LOCAL_HOST,
  DEFAULT_LOCAL_HOST_PORT,
  resolveMavctlBinary,
} from "./config";
import { startLocalHost } from "./server";

function envPort(): number {
  const raw = process.env.NAVWEAVE_LOCAL_PORT;
  if (raw === undefined || raw === "") {
    return DEFAULT_LOCAL_HOST_PORT;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`invalid NAVWEAVE_LOCAL_PORT: ${raw}`);
  }
  return parsed;
}

async function main(): Promise<void> {
  const running = await startLocalHost({
    host: process.env.NAVWEAVE_LOCAL_HOST ?? DEFAULT_LOCAL_HOST,
    port: envPort(),
    mavctlBinary: resolveMavctlBinary(process.env.NAVWEAVE_MAVCTL_BIN),
  });

  console.warn(
    `[navweave-host] Local Host (dry-run only) listening on ${running.url}`,
  );
  console.warn(
    "[navweave-host] only GET /api/health, GET /api/mavctl/status, GET /api/mavctl/telemetry and POST /api/mavctl/mission/dry-run are served",
  );

  const shutdown = (): void => {
    void running
      .close()
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        console.error("[navweave-host] shutdown failed", error);
        process.exit(1);
      });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void main().catch((error: unknown) => {
  console.error("[navweave-host] failed to start", error);
  process.exitCode = 1;
});
