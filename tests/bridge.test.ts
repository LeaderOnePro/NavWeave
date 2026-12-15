import { describe, expect, it, vi } from "vitest";

import {
  assertAllowedMavctlArgs,
  buildDryRunUploadArgs,
  buildStatusArgs,
  buildTelemetryArgs,
} from "../src/bridge/argv";
import { mapMavctlOutcome } from "../src/bridge/dryRun";
import { MockMavctlClient } from "../src/bridge/MockMavctlClient";
import {
  LocalMavctlClient,
  LocalMavctlExecutionError,
  type SpawnFunction,
} from "../src/bridge/LocalMavctlClient";
import type { MissionV1 } from "../src/mission/types";
import {
  createMissionFromPlannerState,
  initialPlannerState,
  makeWaypoint,
} from "../src/mission/transforms";

function validMission(): MissionV1 {
  let state = initialPlannerState();
  state = {
    ...state,
    waypoints: [makeWaypoint(state, -35.3632, 149.1652)],
  };
  return createMissionFromPlannerState(state);
}

// -- argv invariant -----------------------------------------------------------

describe("mavctl argv invariant", () => {
  const TEMP_MISSION = "/tmp/navweave-dryrun-test/mission.json";

  it("builds the exact allowed argv shapes", () => {
    expect(buildStatusArgs()).toEqual(["status", "--json"]);
    expect(buildTelemetryArgs()).toEqual(["telemetry", "--json"]);
    expect(buildDryRunUploadArgs(TEMP_MISSION)).toEqual([
      "mission",
      "upload",
      TEMP_MISSION,
      "--confirm",
      "--dry-run",
      "--json",
    ]);
  });

  it("throws on forbidden flight verbs", () => {
    for (const verb of ["arm", "disarm", "takeoff", "land", "rtl", "mode", "clear", "start"]) {
      expect(() => assertAllowedMavctlArgs(["mavctl", verb])).toThrow(/may not invoke/);
    }
  });

  it("throws on a mission upload without --dry-run", () => {
    expect(() =>
      assertAllowedMavctlArgs(["mavctl", "mission", "upload", "m.json", "--confirm", "--json"]),
    ).toThrow(/without --dry-run/);
  });

  it("throws on a mission upload without --confirm", () => {
    expect(() =>
      assertAllowedMavctlArgs(["mavctl", "mission", "upload", "m.json", "--dry-run", "--json"]),
    ).toThrow(/without --confirm/);
  });

  it("accepts the three exact allowlisted argv shapes", () => {
    expect(() => assertAllowedMavctlArgs(["status", "--json"])).not.toThrow();
    expect(() => assertAllowedMavctlArgs(["telemetry", "--json"])).not.toThrow();
    expect(() =>
      assertAllowedMavctlArgs([
        "mission",
        "upload",
        TEMP_MISSION,
        "--confirm",
        "--dry-run",
        "--json",
      ]),
    ).not.toThrow();
  });

  it("rejects extra flags on status and telemetry", () => {
    expect(() =>
      assertAllowedMavctlArgs(["status", "--json", "--extra"]),
    ).toThrow(/allowlist/);
    expect(() =>
      assertAllowedMavctlArgs(["telemetry", "--json", "--verbose"]),
    ).toThrow(/allowlist/);
  });

  it("rejects mission upload with missing --json or extra flags", () => {
    expect(() =>
      assertAllowedMavctlArgs([
        "mission",
        "upload",
        TEMP_MISSION,
        "--confirm",
        "--dry-run",
      ]),
    ).toThrow(/allowlist/);
    expect(() =>
      assertAllowedMavctlArgs([
        "mission",
        "upload",
        TEMP_MISSION,
        "--confirm",
        "--dry-run",
        "--json",
        "--force",
      ]),
    ).toThrow(/allowlist/);
  });

  it("rejects a mission file outside the bridge temp directory", () => {
    for (const file of [
      "/etc/passwd",
      "/tmp/other/mission.json",
      "navweave-dryrun-relative/mission.json",
    ]) {
      expect(() =>
        assertAllowedMavctlArgs([
          "mission",
          "upload",
          file,
          "--confirm",
          "--dry-run",
          "--json",
        ]),
      ).toThrow(/temp mission/);
    }
    expect(() =>
      assertAllowedMavctlArgs(
        [
          "mission",
          "upload",
          TEMP_MISSION,
          "--confirm",
          "--dry-run",
          "--json",
        ],
        { expectedMissionFile: "/tmp/navweave-dryrun-other/mission.json" },
      ),
    ).toThrow(/does not match/);
  });
});

interface InternalLocalClient {
  run(args: string[], expectedMissionFile?: string): Promise<unknown>;
}

const TEMP_MISSION = "/tmp/navweave-dryrun-test/mission.json";

describe("LocalMavctlClient execution boundary", () => {
  it("rejects unauthorized calls before spawn", async () => {
    const spawn = spawnOutcome();
    const client = new LocalMavctlClient({ spawnImpl: spawn });
    const internal = client as unknown as InternalLocalClient;
    const forbidden: Array<[string[], string?]> = [
      [["arm"]],
      [["mission", "upload", TEMP_MISSION, "--confirm", "--json"]],
      [
        [
          "mission",
          "upload",
          TEMP_MISSION,
          "--confirm",
          "--dry-run",
          "--json",
          "--force",
        ],
      ],
      [["status", "--json", "--extra"]],
      [["telemetry", "--json", "--verbose"]],
      [
        [
          "mission",
          "upload",
          "/tmp/evil/mission.json",
          "--confirm",
          "--dry-run",
          "--json",
        ],
      ],
      [
        [
          "mission",
          "upload",
          TEMP_MISSION,
          "--confirm",
          "--dry-run",
          "--json",
        ],
      ],
      [
        [
          "mission",
          "upload",
          TEMP_MISSION,
          "--confirm",
          "--dry-run",
          "--json",
        ],
        "/tmp/navweave-dryrun-other/mission.json",
      ],
    ];

    for (const [args, expected] of forbidden) {
      await expect(internal.run(args, expected)).rejects.toThrow();
    }
    expect(spawn as unknown as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it("accepts the three allowlisted argv shapes at the execution boundary", async () => {
    const spawn = spawnOutcome();
    const client = new LocalMavctlClient({ spawnImpl: spawn });
    const internal = client as unknown as InternalLocalClient;

    await internal.run(["status", "--json"]);
    await internal.run(["telemetry", "--json"]);
    await internal.run(
      [
        "mission",
        "upload",
        TEMP_MISSION,
        "--confirm",
        "--dry-run",
        "--json",
      ],
      TEMP_MISSION,
    );

    const mock = spawn as unknown as ReturnType<typeof vi.fn>;
    expect(mock.mock.calls.map((call) => call[1])).toEqual([
      ["status", "--json"],
      ["telemetry", "--json"],
      [
        "mission",
        "upload",
        TEMP_MISSION,
        "--confirm",
        "--dry-run",
        "--json",
      ],
    ]);
  });

  it("keeps the public entry points to the three bridge methods", () => {
    const client = new LocalMavctlClient({ spawnImpl: spawnOutcome() });
    expect(typeof client.getStatus).toBe("function");
    expect(typeof client.getTelemetry).toBe("function");
    expect(typeof client.validateMissionDryRun).toBe("function");
    expect("invoke" in client).toBe(false);
  });

  it("falls back to mavctl when the configured binary is blank", async () => {
    for (const binary of ["", "   "]) {
      const spawn = spawnOutcome({
        exitCode: 0,
        stdout: JSON.stringify({ connected: true }),
      });
      const client = new LocalMavctlClient({ binary, spawnImpl: spawn });
      await client.getStatus();
      const mock = spawn as unknown as ReturnType<typeof vi.fn>;
      expect(mock.mock.calls[0]?.[0]).toBe("mavctl");
    }
  });

  it("does not echo the binary path in user-visible errors", async () => {
    const secret = "/secret/location/mavctl";
    const spawn = spawnOutcome({
      spawnError: Object.assign(new Error(`spawn ${secret} ENOENT`), {
        code: "ENOENT",
      }),
    });
    const client = new LocalMavctlClient({ binary: secret, spawnImpl: spawn });

    const dryRun = await client.validateMissionDryRun(validMission());
    expect(dryRun.reason).toBe("mavctl_unavailable");
    expect(dryRun.message).not.toContain(secret);

    const error = await client.getStatus().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LocalMavctlExecutionError);
    expect((error as Error).message).not.toContain(secret);
  });
});

// -- mock client ----------------------------------------------------------------

describe("MockMavctlClient", () => {
  it("passes a valid mission in the default scenario with guard checks", async () => {
    const client = new MockMavctlClient("pass");
    const result = await client.validateMissionDryRun(validMission());
    expect(result.ok).toBe(true);
    expect(result.exit_code).toBe(0);
    expect(result.checks.map((check) => check.name)).toEqual([
      "confirm",
      "connected",
      "ground_state",
    ]);
  });

  it("returns mavctl-style rejections per scenario", async () => {
    for (const [scenario, reason, exit] of [
      ["mission_requires_disarmed", "mission_requires_disarmed", 5],
      ["ground_state_stale", "ground_state_stale", 5],
      ["not_connected", "not_connected", 4],
    ] as const) {
      const client = new MockMavctlClient(scenario);
      const result = await client.validateMissionDryRun(validMission());
      expect(result.ok).toBe(false);
      expect(result.reason).toBe(reason);
      expect(result.exit_code).toBe(exit);
      expect(result.hint).toBeTruthy();
    }
  });

  it("rejects invalid missions locally before any scenario", async () => {
    const client = new MockMavctlClient("pass");
    const result = await client.validateMissionDryRun({
      version: 1,
      items: [{ type: "waypoint", lat_deg: 1, lon_deg: 1, altitude_m: 5 }],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("invalid_mission");
    expect(result.message).toContain("first mission item must be 'takeoff'");
  });

  it("provides mock status honoring toggles", async () => {
    const connected = new MockMavctlClient("pass");
    expect((await connected.getStatus()).connected).toBe(true);
    const disconnected = new MockMavctlClient("not_connected");
    expect((await disconnected.getStatus()).connected).toBe(false);
  });
});

// -- local client (spawn mocked; never a real mavctl call) ----------------------

function spawnOutcome(overrides: Partial<{
  exitCode: number | null;
  stdout: string;
  stderr: string;
  spawnError: Error | null;
}> = {}): SpawnFunction {
  return vi.fn().mockResolvedValue({
    exitCode: 0,
    stdout: "",
    stderr: "",
    spawnError: null,
    ...overrides,
  });
}

describe("LocalMavctlClient", () => {
  it("constructs dry-run argv and parses a success stdout", async () => {
    const spawn = spawnOutcome({ exitCode: 0, stdout: '{"ok": true}' });
    const client = new LocalMavctlClient({ binary: "mavctl", spawnImpl: spawn });
    const result = await client.validateMissionDryRun(validMission());

    expect(result.ok).toBe(true);
    const call = (spawn as ReturnType<typeof vi.fn>).mock.calls[0];
    if (call === undefined) {
      throw new Error("spawn was not called");
    }
    const [_binary, args] = call as [string, string[]];
    expect(args).toEqual([
      "mission",
      "upload",
      expect.stringMatching(/navweave-dryrun-.*\.json$/),
      "--confirm",
      "--dry-run",
      "--json",
    ]);
  });

  it("parses a structured stderr guard rejection (exit 5)", async () => {
    const spawn = spawnOutcome({
      exitCode: 5,
      stderr: JSON.stringify({
        error: {
          code: 5,
          message: "refusing to mission_upload: the vehicle is armed",
          detail: {
            reason: "mission_requires_disarmed",
            hint: "disarm first",
            checks: [{ name: "armed", passed: false, detail: "armed=true" }],
          },
        },
      }),
    });
    const client = new LocalMavctlClient({ spawnImpl: spawn });
    const result = await client.validateMissionDryRun(validMission());

    expect(result.ok).toBe(false);
    expect(result.exit_code).toBe(5);
    expect(result.reason).toBe("mission_requires_disarmed");
    expect(result.hint).toBe("disarm first");
    expect(result.checks).toHaveLength(1);
  });

  it("maps a missing binary to mavctl_unavailable", async () => {
    const spawn = spawnOutcome({
      spawnError: Object.assign(new Error("spawn mavctl ENOENT"), { code: "ENOENT" }),
    });
    const client = new LocalMavctlClient({ spawnImpl: spawn });
    const result = await client.validateMissionDryRun(validMission());

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("mavctl_unavailable");
    expect(result.hint).toBe("install mavctl or switch to Mock Mode");
  });

  it("deletes the temporary mission file after the run", async () => {
    const fs = await import("node:fs/promises");
    let capturedFile: string | null = null;
    const spawn: SpawnFunction = vi.fn(async (_binary, args) => {
      capturedFile = args[2] ?? null;
      return { exitCode: 0, stdout: "{}", stderr: "", spawnError: null };
    });
    const client = new LocalMavctlClient({ spawnImpl: spawn });
    await client.validateMissionDryRun(validMission());

    if (capturedFile === null) {
      throw new Error("spawn never received a mission file path");
    }
    await expect(fs.stat(capturedFile)).rejects.toThrow();
  });

  it("keeps read-only status on the allowed surface", async () => {
    const spawn = spawnOutcome({
      exitCode: 0,
      stdout: JSON.stringify({ connected: true, armed: false, flight_mode: "GUIDED" }),
    });
    const client = new LocalMavctlClient({ spawnImpl: spawn });
    const status = await client.getStatus();

    expect(status.connected).toBe(true);
    expect(status.flight_mode).toBe("GUIDED");
    const call = (spawn as ReturnType<typeof vi.fn>).mock.calls[0];
    if (call === undefined) {
      throw new Error("spawn was not called");
    }
    expect(call[1]).toEqual(["status", "--json"]);
  });
});

// -- outcome mapping --------------------------------------------------------------

describe("mapMavctlOutcome", () => {
  it("maps structured stderr errors to reason/hint", () => {
    const result = mapMavctlOutcome(
      5,
      "",
      JSON.stringify({
        error: {
          code: 5,
          message: "refusing",
          detail: { reason: "ground_state_stale", hint: "wait" },
        },
      }),
      "dry-run",
    );
    expect(result).toMatchObject({
      ok: false,
      exit_code: 5,
      reason: "ground_state_stale",
      hint: "wait",
    });
  });

  it("falls back to raw stderr when no structured error exists", () => {
    const result = mapMavctlOutcome(1, "", "boom", "dry-run");
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("mavctl_exit_1");
    expect(result.message).toContain("boom");
  });
});
