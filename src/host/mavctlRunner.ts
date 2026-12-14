/**
 * Host-side mavctl runner. Composes the existing `LocalMavctlClient`
 * (argv allowlist, temp-file hygiene) and maps every outcome to either a
 * value or the unified Local Host error envelope.
 *
 * Nothing here can start a daemon/SITL or open MAVLink: the only argv
 * shapes come from `src/bridge/argv.ts`.
 */
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import path from "node:path";

import { parseChecks, parseMavctlError } from "../bridge/dryRun";
import {
  LocalMavctlClient,
  LocalMavctlExecutionError,
  LocalMavctlInvalidOutputError,
  type SpawnFunction,
  type SpawnOutcome,
} from "../bridge/LocalMavctlClient";
import type { DryRunResult } from "../bridge/types";
import type { MissionV1 } from "../mission/types";
import type { Telemetry, VehicleStatus } from "../vehicle/types";
import {
  DEFAULT_MAVCTL_TIMEOUT_MS,
  resolveMavctlBinary,
} from "./config";
import { hostError } from "./errors";
import type { HostErrorDetail } from "./protocol";

export type RunnerResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: HostErrorDetail };

export interface MavctlRunner {
  readonly binary: string;
  /** True when the binary is present/executable; never exposes its path. */
  isAvailable(): Promise<boolean>;
  getStatus(): Promise<RunnerResult<VehicleStatus>>;
  getTelemetry(): Promise<RunnerResult<Telemetry>>;
  validateMissionDryRun(mission: MissionV1): Promise<RunnerResult<DryRunResult>>;
}

export interface MavctlRunnerOptions {
  /** mavctl binary path/name. Default "mavctl" from PATH. */
  readonly mavctlBinary?: string;
  /** Per-invocation timeout in ms. Default 30 s. */
  readonly timeoutMs?: number;
  /** Test seam. */
  readonly spawnImpl?: SpawnFunction;
  /** Test seam for the PATH lookup performed by /api/health. */
  readonly availabilityCheck?: (binary: string) => Promise<boolean>;
}

export function createMavctlRunner(
  options: MavctlRunnerOptions = {},
): MavctlRunner {
  const binary = resolveMavctlBinary(options.mavctlBinary);
  const client = new LocalMavctlClient({
    binary,
    timeoutMs: options.timeoutMs ?? DEFAULT_MAVCTL_TIMEOUT_MS,
    spawnImpl: options.spawnImpl,
  });
  const availabilityCheck = options.availabilityCheck ?? isMavctlAvailable;

  return {
    binary,

    async isAvailable(): Promise<boolean> {
      try {
        return await availabilityCheck(binary);
      } catch {
        return false;
      }
    },

    async getStatus(): Promise<RunnerResult<VehicleStatus>> {
      try {
        const value = await client.getStatus();
        return { ok: true, value };
      } catch (error) {
        return { ok: false, error: failureFromClientError(error, "status") };
      }
    },

    async getTelemetry(): Promise<RunnerResult<Telemetry>> {
      try {
        const value = await client.getTelemetry();
        return { ok: true, value };
      } catch (error) {
        return { ok: false, error: failureFromClientError(error, "telemetry") };
      }
    },

    async validateMissionDryRun(
      mission: MissionV1,
    ): Promise<RunnerResult<DryRunResult>> {
      try {
        const result = await client.validateMissionDryRun(mission);
        if (result.reason === "mavctl_unavailable") {
          return {
            ok: false,
            error: hostError(
              "mavctl_unavailable",
              result.message,
              result.hint ?? "install mavctl or switch to Mock Mode",
            ),
          };
        }
        if (result.reason === "mavctl_spawn_failed") {
          return {
            ok: false,
            error: hostError(
              "mavctl_failed",
              result.message,
              "check that the mavctl binary is executable by the local host",
              { exit_code: result.exit_code },
            ),
          };
        }
        return { ok: true, value: result };
      } catch {
        return {
          ok: false,
          error: runnerFailure("mission upload dry-run"),
        };
      }
    },
  };
}

/**
 * Resolve whether the mavctl binary exists and is executable without
 * spawning it. Only the boolean crosses the wire — never the path.
 */
export async function isMavctlAvailable(binary: string): Promise<boolean> {
  const resolved = resolveMavctlBinary(binary);
  const candidates = resolved.includes(path.sep)
    ? [resolved]
    : (process.env.PATH ?? "")
        .split(path.delimiter)
        .filter((directory) => directory !== "")
        .map((directory) => path.join(directory, resolved));

  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return true;
    } catch {
      // Keep searching the remaining PATH entries.
    }
  }
  return false;
}

function failureFromClientError(
  error: unknown,
  context: "status" | "telemetry",
): HostErrorDetail {
  if (error instanceof LocalMavctlExecutionError) {
    const failure = failureFromOutcome(error.outcome, context);
    if (failure !== null) {
      return failure;
    }
  }
  if (error instanceof LocalMavctlInvalidOutputError) {
    return invalidOutput(context);
  }
  return runnerFailure(context);
}

/** Map a spawn outcome to an error envelope; null means exit 0 and usable. */
function failureFromOutcome(
  outcome: SpawnOutcome,
  context: string,
): HostErrorDetail | null {
  if (outcome.spawnError !== null) {
    if (outcome.spawnError.code === "ENOENT") {
      return hostError(
        "mavctl_unavailable",
        "could not run mavctl: binary not found on the host",
        "install mavctl or switch to Mock Mode",
      );
    }
    return hostError(
      "mavctl_failed",
      "could not run mavctl: failed to start the host binary",
      "check that the mavctl binary is executable by the local host",
    );
  }
  if (outcome.exitCode === 0) {
    return null;
  }

  const parsed = parseMavctlError(outcome.stderr);
  const detail = parsed?.detail;
  const exitCode = parsed?.code ?? outcome.exitCode ?? -1;
  return hostError(
    "mavctl_failed",
    parsed?.message ??
      `mavctl ${context} failed with exit code ${outcome.exitCode ?? -1}`,
    typeof detail?.hint === "string"
      ? detail.hint
      : `run "mavctl ${context} --json" to inspect the failure`,
    {
      ...(typeof detail?.reason === "string"
        ? { mavctl_reason: detail.reason }
        : {}),
      exit_code: exitCode,
      ...(detail !== undefined ? { detail } : {}),
      checks: parseChecks(detail?.checks),
    },
  );
}

function invalidOutput(context: string): HostErrorDetail {
  return hostError(
    "mavctl_failed",
    `mavctl ${context} returned invalid JSON`,
    "verify the mavctl version matches docs/MAVCTL_CONTRACT.md",
  );
}

function runnerFailure(context: string): HostErrorDetail {
  return hostError(
    "mavctl_failed",
    `local host could not run mavctl ${context}`,
    "check the local host logs and the mavctl installation",
  );
}
