/** Shared fixtures for the Local Host test suites. */
import { vi } from "vitest";

import type {
  SpawnFunction,
  SpawnOutcome,
} from "../../src/bridge/LocalMavctlClient";
import {
  startLocalHost,
  type LocalHostOptions,
  type RunningLocalHost,
} from "../../src/host/server";
import {
  createMissionFromPlannerState,
  initialPlannerState,
  makeWaypoint,
} from "../../src/mission/transforms";
import type { MissionV1 } from "../../src/mission/types";

const runningHosts: RunningLocalHost[] = [];

export function validMission(): MissionV1 {
  let state = initialPlannerState();
  state = {
    ...state,
    waypoints: [makeWaypoint(state, -35.3632, 149.1652)],
  };
  return createMissionFromPlannerState(state);
}

export interface SpawnReply {
  readonly exitCode?: number | null;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly spawnError?: NodeJS.ErrnoException | null;
}

/** A mocked spawn seam; it never runs a real process. */
export function spawnReturning(reply: SpawnReply = {}): SpawnFunction {
  const exitCode = reply.exitCode === undefined ? 0 : reply.exitCode;
  return vi.fn(
    async (
      _binary: string,
      _args: string[],
      _timeoutMs: number,
    ): Promise<SpawnOutcome> => ({
      exitCode,
      stdout: reply.stdout ?? "{}",
      stderr: reply.stderr ?? "",
      spawnError: reply.spawnError ?? null,
    }),
  );
}

export function spawnCalls(
  spawn: SpawnFunction,
): Array<[string, string[], number]> {
  return (
    spawn as unknown as {
      mock: { calls: Array<[string, string[], number]> };
    }
  ).mock.calls;
}

/** Fail closed: a test that forgets to inject a spawn seam must not run a
 * real process. */
const refuseSpawn: SpawnFunction = async () => {
  throw new Error(
    "test attempted to spawn mavctl without an injected spawn seam",
  );
};

export async function startTestHost(
  options: LocalHostOptions = {},
): Promise<RunningLocalHost> {
  const host = await startLocalHost({
    port: 0,
    availabilityCheck: async () => true,
    ...options,
    spawnImpl: options.spawnImpl ?? refuseSpawn,
  });
  runningHosts.push(host);
  return host;
}

export async function closeTestHosts(): Promise<void> {
  await Promise.all(runningHosts.splice(0).map((host) => host.close()));
}

export interface JsonResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly body: unknown;
}

export async function jsonRequest(
  baseUrl: string,
  route: string,
  init: RequestInit = {},
): Promise<JsonResponse> {
  const response = await fetch(`${baseUrl}${route}`, init);
  const text = await response.text();
  let body: unknown = null;
  if (text !== "") {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text;
    }
  }
  return { status: response.status, headers: response.headers, body };
}
