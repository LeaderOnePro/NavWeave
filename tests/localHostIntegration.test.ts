// @vitest-environment node
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "vite";

import {
  LocalHostError,
  LocalHostMavctlClient,
} from "../src/bridge/LocalHostMavctlClient";
import {
  closeTestHosts,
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

describe("Local Host integration (fetch client ↔ HTTP host)", () => {
  it("round-trips health without exposing the binary path", async () => {
    const host = await startTestHost({
      mavctlBinary: "/opt/secret/mavctl",
      availabilityCheck: async () => true,
    });
    const client = new LocalHostMavctlClient({ baseUrl: host.url });

    const health = await client.health();

    expect(health).toEqual({
      mode: "local-host-dry-run",
      host: "127.0.0.1",
      dryRunOnly: true,
      mavctlAvailable: true,
      mavctlPath: null,
    });
  });

  it("round-trips status through the allow-listed argv", async () => {
    const spawn = spawnReturning({
      stdout: JSON.stringify({
        connected: true,
        armed: false,
        flight_mode: "GUIDED",
        gps: { fix_type: 6, fix_label: "rtk_fixed" },
        home_position: null,
        position: { lat_deg: -35.3632, lon_deg: 149.1652 },
        health: { estimator: { status: "observed", age_s: 0.4 } },
      }),
    });
    const host = await startTestHost({ spawnImpl: spawn });
    const client = new LocalHostMavctlClient({ baseUrl: host.url });

    const status = await client.getStatus();

    expect(status.connected).toBe(true);
    expect(status.flight_mode).toBe("GUIDED");
    expect(spawnCalls(spawn)[0]?.[1]).toEqual(["status", "--json"]);
  });

  it("round-trips telemetry through the allow-listed argv", async () => {
    const spawn = spawnReturning({
      stdout: JSON.stringify({
        position: { lat_deg: -35.3632, lon_deg: 149.1652 },
      }),
    });
    const host = await startTestHost({ spawnImpl: spawn });
    const client = new LocalHostMavctlClient({ baseUrl: host.url });

    const telemetry = await client.getTelemetry();

    expect(telemetry.position).toEqual({
      lat_deg: -35.3632,
      lon_deg: 149.1652,
    });
    expect(spawnCalls(spawn)[0]?.[1]).toEqual(["telemetry", "--json"]);
  });

  it("round-trips a passing dry-run with the exact argv", async () => {
    const spawn = spawnReturning({ stdout: JSON.stringify({ ok: true }) });
    const host = await startTestHost({ spawnImpl: spawn });
    const client = new LocalHostMavctlClient({ baseUrl: host.url });

    const result = await client.validateMissionDryRun(validMission());

    expect(result.ok).toBe(true);
    expect(result.exit_code).toBe(0);
    expect(result.reason).toBeNull();
    expect(spawnCalls(spawn)[0]?.[1]).toEqual([
      "mission",
      "upload",
      expect.stringMatching(/navweave-dryrun-.*\/mission\.json$/),
      "--confirm",
      "--dry-run",
      "--json",
    ]);
  });

  it("preserves guard rejections as a dry-run result", async () => {
    const spawn = spawnReturning({
      exitCode: 5,
      stderr: JSON.stringify({
        error: {
          code: 5,
          message: "refusing to mission_upload: the vehicle is armed",
          detail: {
            reason: "mission_requires_disarmed",
            hint: "disarm the vehicle first",
            checks: [{ name: "armed", passed: false, detail: "armed=true" }],
          },
        },
      }),
    });
    const host = await startTestHost({ spawnImpl: spawn });
    const client = new LocalHostMavctlClient({ baseUrl: host.url });

    const result = await client.validateMissionDryRun(validMission());

    expect(result.ok).toBe(false);
    expect(result.exit_code).toBe(5);
    expect(result.reason).toBe("mission_requires_disarmed");
    expect(result.hint).toBe("disarm the vehicle first");
    expect(result.checks).toHaveLength(1);
  });

  it("rejects an invalid mission without spawning mavctl", async () => {
    const spawn = spawnReturning();
    const host = await startTestHost({ spawnImpl: spawn });
    const client = new LocalHostMavctlClient({ baseUrl: host.url });

    const result = await client.validateMissionDryRun({
      version: 1,
      items: [],
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("invalid_mission");
    expect(result.message).toContain("validation issue");
    expect(result.hint).toContain("upload missions must not be empty");
    expect(spawnCalls(spawn)).toHaveLength(0);
  });

  it("maps a missing mavctl binary to mavctl_unavailable", async () => {
    const spawn = spawnReturning({ spawnError: enoent() });
    const host = await startTestHost({ spawnImpl: spawn });
    const client = new LocalHostMavctlClient({ baseUrl: host.url });

    const result = await client.validateMissionDryRun(validMission());

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("mavctl_unavailable");
    expect(result.hint).toBe("install mavctl or switch to Mock Mode");
  });

  it("reports reason=local_host_unavailable when the host is down", async () => {
    const host = await startTestHost({ spawnImpl: spawnReturning() });
    const baseUrl = host.url;
    await host.close();
    const client = new LocalHostMavctlClient({
      baseUrl,
      timeoutMs: 2_000,
    });

    const result = await client.validateMissionDryRun(validMission());

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("local_host_unavailable");
    expect(result.hint).toContain("pnpm host");

    const statusError = await client
      .getStatus()
      .catch((error: unknown) => error);
    expect(statusError).toBeInstanceOf(LocalHostError);
    expect((statusError as LocalHostError).reason).toBe(
      "local_host_unavailable",
    );

    const healthError = await client
      .health()
      .catch((error: unknown) => error);
    expect(healthError).toBeInstanceOf(LocalHostError);
    expect((healthError as LocalHostError).reason).toBe(
      "local_host_unavailable",
    );
  });
});

describe("browser bundle safety", () => {
  it("keeps the Local Host client free of Node built-in imports", async () => {
    const source = await readFile(
      new URL("../src/bridge/LocalHostMavctlClient.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/from\s+"node:/);
  });

  it(
    "keeps the production bundle free of Node built-ins",
    async () => {
      const outDir = await mkdtemp(path.join(tmpdir(), "navweave-bundle-"));
      try {
        await build({
          configFile: path.join(
            fileURLToPath(new URL("..", import.meta.url)),
            "vite.config.ts",
          ),
          logLevel: "silent",
          build: { outDir, emptyOutDir: true },
        });
        const assetsDir = path.join(outDir, "assets");
        const files = (await readdir(assetsDir)).filter((file) =>
          file.endsWith(".js"),
        );
        expect(files.length).toBeGreaterThan(0);
        const bundle = (
          await Promise.all(
            files.map((file) => readFile(path.join(assetsDir, file), "utf8")),
          )
        ).join("\n");

        expect(bundle).not.toContain("node:child_process");
        expect(bundle).not.toContain("node:fs");
        expect(bundle).not.toContain("node:os");
        expect(bundle).not.toMatch(/["']node:[a-z/]+["']/);
      } finally {
        await rm(outDir, { recursive: true, force: true });
      }
    },
    30_000,
  );
});
