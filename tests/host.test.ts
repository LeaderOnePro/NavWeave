// @vitest-environment node
import {
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SpawnFunction } from "../src/bridge/LocalMavctlClient";
import type { DryRunResult } from "../src/bridge/types";
import {
  assertLoopbackBindHost,
  DEFAULT_LOCAL_HOST,
  DEFAULT_LOCAL_HOST_PORT,
  resolveMavctlBinary,
} from "../src/host/config";
import { isMavctlAvailable } from "../src/host/mavctlRunner";
import type { HostErrorResponse } from "../src/host/protocol";
import { startLocalHost } from "../src/host/server";
import {
  closeTestHosts,
  jsonRequest,
  spawnCalls,
  spawnReturning,
  startTestHost,
  validMission,
} from "./support/host";

afterEach(async () => {
  await closeTestHosts();
});

function enoent(): NodeJS.ErrnoException {
  return Object.assign(new Error("spawn mavctl ENOENT"), { code: "ENOENT" });
}

function structuredError(
  code: number,
  reason: string,
  hint: string,
  checks: Array<{ name: string; passed: boolean; detail: string }> = [],
): string {
  return JSON.stringify({
    error: {
      code,
      message: "mavctl rejected the request",
      detail: { reason, hint, checks, extra: "kept" },
    },
  });
}

describe("Local Host binding policy", () => {
  it("defaults to 127.0.0.1:43173", () => {
    expect(DEFAULT_LOCAL_HOST).toBe("127.0.0.1");
    expect(DEFAULT_LOCAL_HOST_PORT).toBe(43173);
  });

  it("accepts only literal loopback bind addresses", async () => {
    expect(() => assertLoopbackBindHost("127.0.0.1")).not.toThrow();
    expect(() => assertLoopbackBindHost("::1")).not.toThrow();

    for (const host of ["0.0.0.0", "::", "192.168.1.20", "example.com"]) {
      expect(() => assertLoopbackBindHost(host)).toThrow(
        /only 127\.0\.0\.1 or ::1/,
      );
      await expect(startLocalHost({ host, port: 0 })).rejects.toThrow(
        /only 127\.0\.0\.1 or ::1/,
      );
    }
  });
});

describe("Local Host availability probe", () => {
  it("checks executability without spawning mavctl", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "navweave-availability-"));
    try {
      const binary = path.join(dir, "mavctl");
      await writeFile(binary, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      await expect(isMavctlAvailable(binary)).resolves.toBe(true);
      await expect(
        isMavctlAvailable(path.join(dir, "missing")),
      ).resolves.toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("mavctl binary configuration", () => {
  it("falls back to mavctl for empty or whitespace values", () => {
    expect(resolveMavctlBinary(undefined)).toBe("mavctl");
    expect(resolveMavctlBinary("")).toBe("mavctl");
    expect(resolveMavctlBinary("   \t ")).toBe("mavctl");
    expect(resolveMavctlBinary(" /opt/mavctl ")).toBe("/opt/mavctl");
  });

  it("passes the resolved default binary to the availability check", async () => {
    let seen = "";
    const host = await startTestHost({
      mavctlBinary: "   ",
      availabilityCheck: async (binary) => {
        seen = binary;
        return true;
      },
    });

    await jsonRequest(host.url, "/api/health");

    expect(seen).toBe("mavctl");
  });
});

describe("error message hygiene", () => {
  it("does not echo the configured binary path in status errors", async () => {
    const secret = "/secret/location/mavctl";
    const spawn = spawnReturning({
      spawnError: Object.assign(new Error(`spawn ${secret} ENOENT`), {
        code: "ENOENT",
      }),
    });
    const host = await startTestHost({
      mavctlBinary: secret,
      spawnImpl: spawn,
    });

    const response = await jsonRequest(host.url, "/api/mavctl/status");

    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain(secret);
    expect(response.body).toMatchObject({
      ok: false,
      error: { reason: "mavctl_unavailable" },
    });
  });

  it("does not echo the configured binary path in dry-run errors", async () => {
    const secret = "/secret/location/mavctl";
    const spawn = spawnReturning({
      spawnError: Object.assign(new Error(`spawn ${secret} ENOENT`), {
        code: "ENOENT",
      }),
    });
    const host = await startTestHost({
      mavctlBinary: secret,
      spawnImpl: spawn,
    });

    const response = await jsonRequest(
      host.url,
      "/api/mavctl/mission/dry-run",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mission: validMission() }),
      },
    );

    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain(secret);
    expect(response.body).toMatchObject({
      ok: false,
      error: { reason: "mavctl_unavailable" },
    });
  });
});

describe("GET /api/health", () => {
  it("returns the exact health shape without leaking the binary path", async () => {
    const host = await startTestHost({
      mavctlBinary: "/secret/location/mavctl",
      availabilityCheck: async () => true,
    });
    const response = await jsonRequest(host.url, "/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      mode: "local-host-dry-run",
      host: "127.0.0.1",
      dryRunOnly: true,
      mavctlAvailable: true,
      mavctlPath: null,
    });
    expect(JSON.stringify(response.body)).not.toContain(
      "/secret/location/mavctl",
    );
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("reports mavctlAvailable=false when the binary is missing", async () => {
    const host = await startTestHost({
      availabilityCheck: async () => false,
    });
    const response = await jsonRequest(host.url, "/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ mavctlAvailable: false });
  });
});

describe("Local Host routing and browser-origin policy", () => {
  it("returns 404 for unknown routes", async () => {
    const host = await startTestHost();
    const response = await jsonRequest(host.url, "/api/mavctl/arm");

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      ok: false,
      error: { reason: "not_found" },
    });
  });

  it("returns 405 and an Allow header for wrong methods", async () => {
    const host = await startTestHost();

    const get = await jsonRequest(host.url, "/api/mavctl/mission/dry-run");
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");

    const post = await jsonRequest(host.url, "/api/health", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET");
  });

  it("rejects non-loopback browser origins", async () => {
    const host = await startTestHost();
    const response = await jsonRequest(host.url, "/api/health", {
      headers: { origin: "https://evil.example" },
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({
      ok: false,
      error: { reason: "forbidden_origin" },
    });
  });

  it("allows loopback dev-server origins", async () => {
    const host = await startTestHost();

    for (const origin of [
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://[::1]:5173",
    ]) {
      const response = await jsonRequest(host.url, "/api/health", {
        headers: { origin },
      });
      expect(response.status).toBe(200);
    }
  });
});

describe("GET /api/mavctl/status", () => {
  it("runs only mavctl status --json", async () => {
    const spawn = spawnReturning({
      stdout: JSON.stringify({
        connected: true,
        armed: false,
        flight_mode: "GUIDED",
        gps: { fix_type: 6, fix_label: "rtk_fixed" },
        home_position: { lat_deg: -35.3632, lon_deg: 149.1652 },
        position: null,
        health: { estimator: { status: "observed", age_s: 0.4 } },
      }),
    });
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(host.url, "/api/mavctl/status");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      ok: true,
      status: {
        connected: true,
        armed: false,
        flight_mode: "GUIDED",
        gps: { fix_type: 6, fix_label: "rtk_fixed" },
      },
    });
    expect(spawnCalls(spawn)).toHaveLength(1);
    expect(spawnCalls(spawn)[0]?.[1]).toEqual(["status", "--json"]);
  });

  it("maps a missing binary to 503 mavctl_unavailable", async () => {
    const spawn = spawnReturning({ spawnError: enoent() });
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(host.url, "/api/mavctl/status");

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      ok: false,
      error: {
        reason: "mavctl_unavailable",
        hint: "install mavctl or switch to Mock Mode",
      },
    });
  });

  it("preserves mavctl's structured stderr fields", async () => {
    const spawn = spawnReturning({
      exitCode: 3,
      stderr: structuredError(3, "daemon_unavailable", "start the mavctl daemon", [
        { name: "daemon", passed: false, detail: "socket missing" },
      ]),
    });
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(host.url, "/api/mavctl/status");
    const body = response.body as HostErrorResponse;

    expect(response.status).toBe(502);
    expect(body.error).toMatchObject({
      reason: "mavctl_failed",
      mavctl_reason: "daemon_unavailable",
      hint: "start the mavctl daemon",
      exit_code: 3,
    });
    expect(body.error.detail).toMatchObject({ extra: "kept" });
    expect(body.error.checks?.[0]).toMatchObject({
      name: "daemon",
      passed: false,
    });
  });

  it("rejects invalid JSON from mavctl", async () => {
    const spawn = spawnReturning({ stdout: "not-json" });
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(host.url, "/api/mavctl/status");
    const body = response.body as HostErrorResponse;

    expect(response.status).toBe(502);
    expect(body.error.reason).toBe("mavctl_failed");
    expect(body.error.message).toContain("invalid JSON");
  });
});

describe("GET /api/mavctl/telemetry", () => {
  it("runs only mavctl telemetry --json", async () => {
    const spawn = spawnReturning({
      stdout: JSON.stringify({
        position: { lat_deg: -35.3632, lon_deg: 149.1652 },
      }),
    });
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(host.url, "/api/mavctl/telemetry");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ok: true,
      telemetry: {
        position: { lat_deg: -35.3632, lon_deg: 149.1652 },
      },
    });
    expect(spawnCalls(spawn)[0]?.[1]).toEqual(["telemetry", "--json"]);
  });
});

describe("POST /api/mavctl/mission/dry-run", () => {
  it("writes a 0600 temp mission, runs the exact argv, and deletes it", async () => {
    let capturedPath = "";
    let capturedMode = 0;
    let capturedContent = "";
    const spawn: SpawnFunction = vi.fn(async (_binary, args) => {
      capturedPath = args[2] ?? "";
      capturedMode = (await stat(capturedPath)).mode & 0o777;
      capturedContent = await readFile(capturedPath, "utf8");
      return {
        exitCode: 0,
        stdout: JSON.stringify({ ok: true }),
        stderr: "",
        spawnError: null,
      };
    });
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(
      host.url,
      "/api/mavctl/mission/dry-run",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mission: validMission() }),
      },
    );

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      ok: true,
      result: { ok: true, exit_code: 0, reason: null },
    });
    expect(capturedPath).toMatch(
      /navweave-dryrun-.*\/mission\.json$/,
    );
    expect(capturedMode).toBe(0o600);
    const document = JSON.parse(capturedContent) as {
      version: number;
      items: unknown[];
    };
    expect(document.version).toBe(1);
    expect(Array.isArray(document.items)).toBe(true);
    expect(spawnCalls(spawn)[0]?.[1]).toEqual([
      "mission",
      "upload",
      capturedPath,
      "--confirm",
      "--dry-run",
      "--json",
    ]);
    await expect(stat(capturedPath)).rejects.toThrow();
  });

  it("returns mavctl guard rejections as a dry-run result and cleans up", async () => {
    let capturedPath = "";
    const spawn: SpawnFunction = vi.fn(async (_binary, args) => {
      capturedPath = args[2] ?? "";
      return {
        exitCode: 5,
        stdout: "",
        stderr: structuredError(
          5,
          "mission_requires_disarmed",
          "disarm first",
          [{ name: "armed", passed: false, detail: "armed=true" }],
        ),
        spawnError: null,
      };
    });
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(
      host.url,
      "/api/mavctl/mission/dry-run",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mission: validMission() }),
      },
    );
    const body = response.body as { ok: true; result: DryRunResult };

    expect(response.status).toBe(200);
    expect(body.result).toMatchObject({
      ok: false,
      exit_code: 5,
      reason: "mission_requires_disarmed",
      hint: "disarm first",
    });
    expect(body.result.checks).toHaveLength(1);
    await expect(stat(capturedPath)).rejects.toThrow();
  });

  it("rejects an invalid mission before spawning mavctl", async () => {
    const spawn = spawnReturning();
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(
      host.url,
      "/api/mavctl/mission/dry-run",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mission: {
            version: 1,
            items: [
              {
                type: "waypoint",
                lat_deg: 1,
                lon_deg: 2,
                altitude_m: 5,
              },
            ],
          },
        }),
      },
    );
    const body = response.body as HostErrorResponse;

    expect(response.status).toBe(400);
    expect(body.error.reason).toBe("invalid_mission");
    expect(body.error.issues?.[0]?.message).toContain("takeoff");
    expect(spawnCalls(spawn)).toHaveLength(0);
  });

  it("requires exactly { mission } as the request body", async () => {
    const spawn = spawnReturning();
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(
      host.url,
      "/api/mavctl/mission/dry-run",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: 1, items: validMission().items }),
      },
    );
    const body = response.body as HostErrorResponse;

    expect(response.status).toBe(400);
    expect(body.error.reason).toBe("invalid_mission");
    expect(body.error.message).toContain("exactly one key");
    expect(spawnCalls(spawn)).toHaveLength(0);
  });

  it("requires application/json", async () => {
    const spawn = spawnReturning();
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(
      host.url,
      "/api/mavctl/mission/dry-run",
      {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify({ mission: validMission() }),
      },
    );

    expect(response.status).toBe(415);
    expect(response.body).toMatchObject({
      ok: false,
      error: { reason: "invalid_mission" },
    });
    expect(spawnCalls(spawn)).toHaveLength(0);
  });

  it("maps a missing mavctl binary to 503 mavctl_unavailable", async () => {
    const spawn = spawnReturning({ spawnError: enoent() });
    const host = await startTestHost({ spawnImpl: spawn });

    const response = await jsonRequest(
      host.url,
      "/api/mavctl/mission/dry-run",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mission: validMission() }),
      },
    );

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      ok: false,
      error: {
        reason: "mavctl_unavailable",
        hint: "install mavctl or switch to Mock Mode",
      },
    });
  });
});
