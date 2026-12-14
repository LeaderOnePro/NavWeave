/**
 * Opt-in local mavctl bridge. The ONLY bridge allowed to spawn the mavctl
 * binary, and only for the allow-listed dry-run/status/telemetry commands.
 *
 * - argv arrays only (never a shell string) — see argv.ts;
 * - the mission is written to a restrictive temp file, deleted in `finally`;
 * - the daemon/SITL is never started by NavWeave;
 * - a missing binary surfaces reason = "mavctl_unavailable".
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { serializeMission } from "../mission/serialize";
import type { MissionV1 } from "../mission/types";
import type { Telemetry, VehicleStatus } from "../vehicle/types";
import { mapMavctlOutcome } from "./dryRun";
import {
  assertAllowedMavctlArgs,
  buildDryRunUploadArgs,
  buildStatusArgs,
  buildTelemetryArgs,
} from "./argv";
import { normalizeTelemetry, normalizeVehicleStatus } from "./normalize";
import type { DryRunResult, MavctlClient } from "./types";

export interface SpawnOutcome {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  /** ENOENT-style failure to even start the binary. */
  spawnError: NodeJS.ErrnoException | null;
}

/**
 * Injectable spawn seam: tests substitute this instead of stubbing the
 * child_process module. The default implementation wraps node's spawn.
 */
export type SpawnFunction = (
  binary: string,
  args: string[],
  timeoutMs: number,
) => Promise<SpawnOutcome>;

export function defaultSpawn(
  binary: string,
  args: string[],
  timeoutMs: number,
): Promise<SpawnOutcome> {
  return new Promise((resolve) => {
    const child = spawn(binary, args, { shell: false });
    let stdout = "";
    let stderr = "";
    let spawnError: NodeJS.ErrnoException | null = null;
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      spawnError = error;
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout, stderr, spawnError });
    });
  });
}

export interface LocalMavctlClientOptions {
  /** mavctl binary path/name. Default "mavctl" from PATH. */
  readonly binary?: string;
  /** Per-invocation timeout in ms (SIGKILL afterwards). Default 30 s. */
  readonly timeoutMs?: number;
  /** Test seam. */
  readonly spawnImpl?: SpawnFunction;
}

/** A status/telemetry invocation failed to start or exited non-zero. */
export class LocalMavctlExecutionError extends Error {
  constructor(
    readonly context: "status" | "telemetry",
    readonly outcome: SpawnOutcome,
  ) {
    super(`mavctl ${context} invocation failed`);
    this.name = "LocalMavctlExecutionError";
  }
}

/** mavctl exited 0 but its stdout was not a usable JSON object. */
export class LocalMavctlInvalidOutputError extends Error {
  constructor(readonly context: "status" | "telemetry") {
    super(`mavctl ${context} returned invalid JSON`);
    this.name = "LocalMavctlInvalidOutputError";
  }
}

export class LocalMavctlClient implements MavctlClient {
  readonly mode = "local" as const;

  private readonly binary: string;
  private readonly timeoutMs: number;
  private readonly spawnImpl: SpawnFunction;

  constructor(options: LocalMavctlClientOptions = {}) {
    this.binary = normalizeBinary(options.binary);
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.spawnImpl = options.spawnImpl ?? defaultSpawn;
  }

  async getStatus(): Promise<VehicleStatus> {
    const outcome = await this.run(buildStatusArgs());
    if (outcome.spawnError !== null || outcome.exitCode !== 0) {
      throw new LocalMavctlExecutionError("status", outcome);
    }
    const parsed = parseJsonObject(outcome.stdout);
    if (parsed === null) {
      throw new LocalMavctlInvalidOutputError("status");
    }
    return normalizeVehicleStatus(parsed);
  }

  async getTelemetry(): Promise<Telemetry> {
    const outcome = await this.run(buildTelemetryArgs());
    if (outcome.spawnError !== null || outcome.exitCode !== 0) {
      throw new LocalMavctlExecutionError("telemetry", outcome);
    }
    const parsed = parseJsonObject(outcome.stdout);
    if (parsed === null) {
      throw new LocalMavctlInvalidOutputError("telemetry");
    }
    return normalizeTelemetry(parsed);
  }

  /**
   * Dry-run validation: writes the mission to a temp file (0600), runs
   * `mavctl mission upload <file> --confirm --dry-run --json`, deletes the
   * file in `finally`, and maps the outcome. Never performs a real upload.
   */
  async validateMissionDryRun(mission: MissionV1): Promise<DryRunResult> {
    const context = "mission upload dry-run";
    let tempDir: string | null = null;
    let missionFile: string | null = null;
    try {
      tempDir = await mkdtemp(path.join(tmpdir(), "navweave-dryrun-"));
      missionFile = path.join(tempDir, "mission.json");
      await writeFile(missionFile, serializeMission(mission), { mode: 0o600 });

      const args = buildDryRunUploadArgs(missionFile);
      const outcome = await this.run(args, missionFile);
      if (outcome.spawnError !== null) {
        if (outcome.spawnError.code === "ENOENT") {
          return {
            ok: false,
            exit_code: -1,
            reason: "mavctl_unavailable",
            message: "could not run mavctl: binary not found on the host",
            hint: "install mavctl or switch to Mock Mode",
            checks: [],
          };
        }
        return {
          ok: false,
          exit_code: -1,
          reason: "mavctl_spawn_failed",
          message: "could not run mavctl: failed to start the host binary",
          hint: null,
          checks: [],
        };
      }
      return mapMavctlOutcome(
        outcome.exitCode ?? -1,
        outcome.stdout,
        outcome.stderr,
        context,
      );
    } finally {
      if (tempDir !== null) {
        await rm(tempDir, { recursive: true, force: true });
      }
    }
  }

  /**
   * Internal execution boundary. Enforces the exact allowlist immediately
   * before spawn; mission uploads must use the exact temp file created by
   * `validateMissionDryRun`.
   */
  private async run(
    args: string[],
    expectedMissionFile?: string,
  ): Promise<SpawnOutcome> {
    const options =
      expectedMissionFile === undefined ? {} : { expectedMissionFile };
    assertAllowedMavctlArgs(args, options);
    if (isMissionUploadArgs(args) && expectedMissionFile === undefined) {
      throw new Error(
        "mission upload requires the exact temporary mission file created by the bridge",
      );
    }
    return this.spawnImpl(this.binary, args, this.timeoutMs);
  }
}

function normalizeBinary(binary: string | undefined): string {
  const trimmed = binary?.trim() ?? "";
  return trimmed === "" ? "mavctl" : trimmed;
}

function isMissionUploadArgs(args: readonly string[]): boolean {
  return args[0] === "mission" && args[1] === "upload";
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
