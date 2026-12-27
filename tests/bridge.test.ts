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
import {
  LocalHostError,
  LocalHostMavctlClient,
} from "../src/bridge/LocalHostMavctlClient";
import {
  normalizeTelemetry,
  normalizeVehicleStatus,
  toTelemetryDetail,
} from "../src/bridge/normalize";
import {
  classifyHealthFreshness,
  HEALTH_FRESH_MAX_AGE_S,
} from "../src/bridge/types";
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

// -- strict status / telemetry normalization -----------------------------------

function upstreamDefaultStatus(): Record<string, unknown> {
  return {
    connected: false,
    connection_string: null,
    system_id: null,
    component_id: null,
    last_heartbeat_ts: null,
    heartbeat_age_s: null,
    flight_mode: null,
    armed: null,
    system_status: null,
    landed_state: null,
    relative_alt_m: null,
    battery: { voltage_v: null, current_a: null, remaining_pct: null },
    gps: { fix_type: null, fix_label: null, satellites_visible: null },
    home_position: null,
    telemetry_age_s: null,
    gps_age_s: null,
    battery_age_s: null,
    home_position_age_s: null,
    landed_state_age_s: null,
    mission: {
      current_seq: null,
      total: null,
      state: null,
      mode: null,
      age_s: null,
    },
    health: {
      estimator: {
        status: "unknown",
        last_status: null,
        flags: [],
        flags_mask: null,
        velocity_variance: null,
        pos_horiz_variance: null,
        pos_vert_variance: null,
        compass_variance: null,
        terrain_alt_variance: null,
        airspeed_variance: null,
        age_s: null,
      },
      sensors: { present: null, enabled: null, health: null, age_s: null },
      prearm: { last_message: null, severity: null, age_s: null },
    },
  };
}

function upstreamPopulatedStatus(): Record<string, unknown> {
  return {
    connected: true,
    connection_string: "udp:127.0.0.1:14550",
    system_id: 1,
    component_id: 1,
    last_heartbeat_ts: 1234.5,
    heartbeat_age_s: 0.2,
    flight_mode: "GUIDED",
    armed: false,
    system_status: "standby",
    landed_state: null,
    relative_alt_m: -0.01,
    battery: { voltage_v: 12.6, current_a: 0.0, remaining_pct: 100 },
    gps: { fix_type: 6, fix_label: "rtk_fixed", satellites_visible: 10 },
    home_position: { lat_deg: -35.36, lon_deg: 149.16, alt_msl_m: 584.09 },
    telemetry_age_s: 0.1,
    gps_age_s: 0.2,
    battery_age_s: 0.3,
    home_position_age_s: 0.4,
    landed_state_age_s: null,
    mission: {
      current_seq: 1,
      total: 4,
      state: "active",
      mode: "mission",
      age_s: 0.5,
    },
    health: {
      estimator: {
        status: "observed",
        last_status: "observed",
        flags: ["EKF_ATTITUDE"],
        flags_mask: 831,
        velocity_variance: 0.01,
        pos_horiz_variance: 0.02,
        pos_vert_variance: 0.03,
        compass_variance: 0.04,
        terrain_alt_variance: 0.05,
        airspeed_variance: 0.06,
        age_s: 0.4,
      },
      sensors: { present: 1, enabled: 1, health: 1, age_s: 0.3 },
      prearm: {
        last_message: "PreArm: Compass not calibrated",
        severity: 2,
        age_s: 1.2,
      },
    },
    future_additive_field: { anything: [1, 2, 3] },
  };
}

function upstreamPopulatedTelemetry(): Record<string, unknown> {
  return {
    timestamp: 1234.5,
    position: {
      lat_deg: -35.3632,
      lon_deg: 149.1652,
      alt_msl_m: 584.09,
      relative_alt_m: -0.01,
    },
    attitude: { roll_deg: 0.1, pitch_deg: 0.2, yaw_deg: 90.0 },
    velocity: {
      vx_ms: 0.1,
      vy_ms: 0.2,
      vz_ms: 0.3,
      groundspeed_ms: 0.4,
      heading_deg: 90.0,
    },
  };
}

function expectInvalidStatus(value: unknown, rawMarker = "SECRET_RAW_MARKER"): void {
  let caught: unknown = null;
  try {
    normalizeVehicleStatus(value);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(LocalHostError);
  const error = caught as LocalHostError;
  expect(error.reason).toBe("invalid_mavctl_status");
  expect(error.message).toBe("mavctl returned an invalid status response");
  expect(error.hint).toBe("verify the mavctl version or switch to Mock Mode");
  expect(JSON.stringify({ reason: error.reason, message: error.message, hint: error.hint })).not.toContain(
    rawMarker,
  );
}

function expectInvalidTelemetry(value: unknown, rawMarker = "SECRET_RAW_MARKER"): void {
  let caught: unknown = null;
  try {
    normalizeTelemetry(value);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(LocalHostError);
  const error = caught as LocalHostError;
  expect(error.reason).toBe("invalid_mavctl_telemetry");
  expect(error.message).toBe("mavctl returned an invalid telemetry response");
  expect(JSON.stringify({ reason: error.reason, message: error.message, hint: error.hint })).not.toContain(
    rawMarker,
  );
}

function jsonFetch(body: unknown): typeof fetch {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  })) as unknown as typeof fetch;
}

describe("strict mavctl status normalization", () => {
  it("accepts the actual upstream default status JSON", () => {
    const normalized = normalizeVehicleStatus(upstreamDefaultStatus());
    expect(normalized.connected).toBe(false);
    expect(normalized.armed).toBeNull();
    expect(normalized.flight_mode).toBeNull();
    expect(normalized.gps).toBeNull();
    expect(normalized.gps_detail).toEqual({
      fix_type: null,
      fix_label: null,
      satellites_visible: null,
    });
    expect(normalized.battery).toEqual({
      voltage_v: null,
      current_a: null,
      remaining_pct: null,
    });
    expect(normalized.health.estimator.status).toBe("unknown");
    expect(normalized.health.estimator.age_s).toBeNull();
    expect(classifyHealthFreshness(
      normalized.health.estimator.status,
      normalized.health.estimator.age_s,
    )).toBe("never_observed");
    expect(normalized.mission).toEqual({
      current_seq: null,
      total: null,
      state: null,
      mode: null,
      age_s: null,
    });
  });

  it("accepts the actual upstream populated status JSON and ignores future extra fields", () => {
    const normalized = normalizeVehicleStatus(upstreamPopulatedStatus());
    expect(normalized.connected).toBe(true);
    expect(normalized.flight_mode).toBe("GUIDED");
    expect(normalized.armed).toBe(false);
    expect(normalized.gps).toEqual({
      fix_type: 6,
      fix_label: "rtk_fixed",
      satellites_visible: 10,
    });
    expect(normalized.gps_detail?.satellites_visible).toBe(10);
    expect(normalized.home_position_detail).toEqual({
      lat_deg: -35.36,
      lon_deg: 149.16,
      alt_msl_m: 584.09,
    });
    expect(normalized.battery).toEqual({
      voltage_v: 12.6,
      current_a: 0,
      remaining_pct: 100,
    });
    expect(normalized.health.estimator.status).toBe("observed");
    expect(normalized.health.estimator.flags_mask).toBe(831);
    expect(normalized.health.estimator.age_s).toBe(0.4);
    expect(normalized.health.sensors).toEqual({
      present: 1,
      enabled: 1,
      health: 1,
      age_s: 0.3,
    });
    expect(normalized.health.prearm).toEqual({
      last_message: "PreArm: Compass not calibrated",
      severity: 2,
      age_s: 1.2,
    });
    expect(normalized.mission).toEqual({
      current_seq: 1,
      total: 4,
      state: "active",
      mode: "mission",
      age_s: 0.5,
    });
    expect("future_additive_field" in normalized).toBe(false);
  });

  it("is idempotent for normalized status output", () => {
    const first = normalizeVehicleStatus(upstreamPopulatedStatus());
    const second = normalizeVehicleStatus(first);
    expect(second).toEqual(first);
  });

  it("accepts nullable GPS / home / battery / mission fields", () => {
    const normalized = normalizeVehicleStatus({
      connected: true,
      gps: { fix_type: null, fix_label: null, satellites_visible: null },
      home_position: { lat_deg: null, lon_deg: null, alt_msl_m: null },
      battery: { voltage_v: null, current_a: null, remaining_pct: null },
      mission: { current_seq: null, total: null, state: null, mode: null, age_s: null },
      health: {
        estimator: { status: "unknown", age_s: null },
        prearm: { last_message: null, severity: null, age_s: null },
      },
    });
    expect(normalized.gps).toBeNull();
    expect(normalized.gps_detail?.fix_label).toBeNull();
    expect(normalized.home_position).toBeNull();
    expect(normalized.home_position_detail?.lat_deg).toBeNull();
    expect(normalized.battery?.voltage_v).toBeNull();
    expect(normalized.mission.current_seq).toBeNull();
    expect(normalized.health.prearm.last_message).toBeNull();
  });

  it("falls back canonically for old status without health or mission blocks", () => {
    const normalized = normalizeVehicleStatus({
      connected: true,
      armed: false,
      flight_mode: "GUIDED",
      gps: { fix_type: 6, fix_label: "rtk_fixed" },
      home_position: null,
      position: null,
    });
    expect(normalized.connected).toBe(true);
    expect(normalized.gps?.fix_type).toBe(6);
    expect(normalized.health.estimator).toMatchObject({
      status: "unknown",
      age_s: null,
      last_status: null,
      flags: [],
    });
    expect(normalized.health.sensors.present).toBeNull();
    expect(normalized.health.prearm.last_message).toBeNull();
    expect(normalized.mission).toEqual({
      current_seq: null,
      total: null,
      state: null,
      mode: null,
      age_s: null,
    });
  });

  it("accepts a minimal legacy status with only connected", () => {
    const normalized = normalizeVehicleStatus({ connected: true });
    expect(normalized.connected).toBe(true);
    expect(normalized.gps).toBeNull();
    expect(normalized.battery).toBeNull();
    expect(normalized.health.estimator.status).toBe("unknown");
  });

  it("rejects malformed top-level status documents", () => {
    for (const value of [null, [], "nope", 42, true, {}, { connected: "yes" }]) {
      expectInvalidStatus(value, "nope");
    }
    expectInvalidStatus({ connected: true, armed: "false" }, "false");
    expectInvalidStatus({ connected: true, flight_mode: 7 }, "7");
    expectInvalidStatus({ connected: true, heartbeat_age_s: "0.2" }, "0.2");
    expectInvalidStatus({ connected: true, system_id: 1.5 }, "1.5");
  });

  it("rejects malformed gps", () => {
    expectInvalidStatus({ connected: true, gps: "rtk_fixed" }, "rtk_fixed");
    expectInvalidStatus({ connected: true, gps: [] }, "[]");
    expectInvalidStatus(
      { connected: true, gps: { fix_type: "/secret/path/mavctl" } },
      "/secret/path/mavctl",
    );
    expectInvalidStatus({ connected: true, gps: { fix_label: 6 } }, "6");
    expectInvalidStatus(
      { connected: true, gps: { satellites_visible: "10" } },
      "10",
    );
  });

  it("rejects malformed battery", () => {
    expectInvalidStatus({ connected: true, battery: "full" }, "full");
    expectInvalidStatus(
      { connected: true, battery: { voltage_v: "12.6" } },
      "12.6",
    );
    expectInvalidStatus(
      { connected: true, battery: { current_a: "1.0" } },
      "1.0",
    );
    expectInvalidStatus(
      { connected: true, battery: { remaining_pct: 12.5 } },
      "12.5",
    );
  });

  it("rejects malformed home_position", () => {
    expectInvalidStatus({ connected: true, home_position: "home" }, "home");
    expectInvalidStatus(
      { connected: true, home_position: { lat_deg: "hello" } },
      "hello",
    );
    expectInvalidStatus(
      { connected: true, home_position: { lat_deg: 100, lon_deg: 0 } },
      "100",
    );
    expectInvalidStatus(
      { connected: true, home_position: { lat_deg: 0, lon_deg: 200 } },
      "200",
    );
    expectInvalidStatus(
      { connected: true, home_position: { lat_deg: 0, lon_deg: 0, alt_msl_m: "high" } },
      "high",
    );
  });

  it("rejects malformed position / relative altitude", () => {
    expectInvalidStatus({ connected: true, position: "here" }, "here");
    expectInvalidStatus(
      { connected: true, position: { lat_deg: "-35.36", lon_deg: 149.16 } },
      "-35.36",
    );
    expectInvalidStatus(
      { connected: true, relative_alt_m: "10 m" },
      "10 m",
    );
    expectInvalidStatus(
      { connected: true, telemetry_age_s: "0.1" },
      "0.1",
    );
  });

  it("rejects malformed health blocks", () => {
    expectInvalidStatus({ connected: true, health: "ok" }, "ok");
    expectInvalidStatus({ connected: true, health: null });
    expectInvalidStatus({ connected: true, health: [] }, "[]");
    expectInvalidStatus(
      { connected: true, health: { estimator: "observed" } },
      "observed",
    );
    expectInvalidStatus(
      { connected: true, health: { estimator: { status: "healthy" } } },
      "healthy",
    );
    expectInvalidStatus(
      { connected: true, health: { estimator: { status: "observed", age_s: "0.4" } } },
      "0.4",
    );
    expectInvalidStatus(
      { connected: true, health: { estimator: { status: "observed", flags: [1] } } },
      "1",
    );
    expectInvalidStatus(
      { connected: true, health: { estimator: { status: "observed", last_status: "healthy" } } },
      "healthy",
    );
    expectInvalidStatus(
      { connected: true, health: { estimator: { status: "observed", flags_mask: 1.5 } } },
      "1.5",
    );
    expectInvalidStatus(
      { connected: true, health: { sensors: { present: "1" } } },
      "1",
    );
    expectInvalidStatus(
      { connected: true, health: { prearm: { last_message: 42 } } },
      "42",
    );
    expectInvalidStatus(
      { connected: true, health: { prearm: { severity: "2" } } },
      "2",
    );
  });

  it("rejects a null estimator health block", () => {
    expectInvalidStatus({ connected: true, health: { estimator: null } });
  });

  it("rejects a null sensors health block", () => {
    expectInvalidStatus({ connected: true, health: { sensors: null } });
  });

  it("rejects a null prearm health block", () => {
    expectInvalidStatus({ connected: true, health: { prearm: null } });
  });

  it("rejects malformed mission blocks", () => {
    expectInvalidStatus({ connected: true, mission: "active" }, "active");
    expectInvalidStatus({ connected: true, mission: null });
    expectInvalidStatus({ connected: true, mission: [] }, "[]");
    expectInvalidStatus(
      { connected: true, mission: { current_seq: "1" } },
      "1",
    );
    expectInvalidStatus(
      { connected: true, mission: { total: 4.5 } },
      "4.5",
    );
    expectInvalidStatus(
      { connected: true, mission: { state: 5 } },
      "5",
    );
    expectInvalidStatus(
      { connected: true, mission: { mode: true } },
      "true",
    );
    expectInvalidStatus(
      { connected: true, mission: { age_s: "1" } },
      "1",
    );
  });

  it("surfaces invalid status through LocalHostMavctlClient as invalid_mavctl_status", async () => {
    const client = new LocalHostMavctlClient({
      fetchImpl: jsonFetch({
        ok: true,
        status: { connected: true, gps: { fix_type: "/secret/path/mavctl" } },
      }),
    });
    const error = await client.getStatus().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LocalHostError);
    const hostError = error as LocalHostError;
    expect(hostError.reason).toBe("invalid_mavctl_status");
    expect(hostError.message).not.toContain("/secret/path/mavctl");
    expect(hostError.hint).not.toContain("/secret/path/mavctl");
  });

  it("fails closed in LocalMavctlClient on malformed status without leaking raw data", async () => {
    const spawn = spawnOutcome({
      exitCode: 0,
      stdout: JSON.stringify({
        connected: true,
        mission: { current_seq: "/secret/path/mavctl" },
      }),
    });
    const client = new LocalMavctlClient({ spawnImpl: spawn });
    const error = await client.getStatus().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LocalHostError);
    const hostError = error as LocalHostError;
    expect(hostError.reason).toBe("invalid_mavctl_status");
    expect(hostError.message).not.toContain("/secret/path/mavctl");
    expect(hostError.hint).not.toContain("/secret/path/mavctl");
  });
});

describe("strict mavctl telemetry normalization", () => {
  it("accepts legacy telemetry and preserves the exact legacy output shape", () => {
    const normalized = normalizeTelemetry({
      position: { lat_deg: -35.3632, lon_deg: 149.1652 },
    });
    expect(normalized).toEqual({
      position: { lat_deg: -35.3632, lon_deg: 149.1652 },
    });
  });

  it("accepts the actual upstream default telemetry JSON", () => {
    const normalized = normalizeTelemetry({
      timestamp: null,
      position: {
        lat_deg: null,
        lon_deg: null,
        alt_msl_m: null,
        relative_alt_m: null,
      },
      attitude: { roll_deg: null, pitch_deg: null, yaw_deg: null },
      velocity: {
        vx_ms: null,
        vy_ms: null,
        vz_ms: null,
        groundspeed_ms: null,
        heading_deg: null,
      },
    });
    expect(normalized.position).toBeNull();
    expect(normalized.position_detail).toEqual({
      lat_deg: null,
      lon_deg: null,
      alt_msl_m: null,
      relative_alt_m: null,
    });
    expect(toTelemetryDetail(normalized).position).toEqual({
      lat_deg: null,
      lon_deg: null,
      alt_msl_m: null,
      relative_alt_m: null,
    });
  });

  it("accepts the actual upstream populated telemetry JSON", () => {
    const normalized = normalizeTelemetry(upstreamPopulatedTelemetry());
    expect(normalized.position).toMatchObject({
      lat_deg: -35.3632,
      lon_deg: 149.1652,
      alt_msl_m: 584.09,
      relative_alt_m: -0.01,
    });
    const detail = toTelemetryDetail(normalized);
    expect(detail.position).toEqual({
      lat_deg: -35.3632,
      lon_deg: 149.1652,
      alt_msl_m: 584.09,
      relative_alt_m: -0.01,
    });
    expect(detail.attitude?.yaw_deg).toBe(90);
    expect(detail.velocity?.heading_deg).toBe(90);
  });

  it("is idempotent for normalized telemetry output", () => {
    const first = normalizeTelemetry(upstreamPopulatedTelemetry());
    expect(normalizeTelemetry(first)).toEqual(first);
    const defaultFirst = normalizeTelemetry({
      timestamp: null,
      position: { lat_deg: null, lon_deg: null, alt_msl_m: null, relative_alt_m: null },
      attitude: { roll_deg: null, pitch_deg: null, yaw_deg: null },
      velocity: { vx_ms: null, vy_ms: null, vz_ms: null, groundspeed_ms: null, heading_deg: null },
    });
    expect(normalizeTelemetry(defaultFirst)).toEqual(defaultFirst);
  });

  it("rejects malformed telemetry documents", () => {
    for (const value of [null, [], "nope", 42, { position: "here" }]) {
      expectInvalidTelemetry(value, "nope");
    }
    expectInvalidTelemetry(
      { position: { lat_deg: "/secret/path/mavctl", lon_deg: 149.16 } },
      "/secret/path/mavctl",
    );
    expectInvalidTelemetry(
      { position: { lat_deg: 95, lon_deg: 0 } },
      "95",
    );
    expectInvalidTelemetry(
      { position: { lat_deg: 0, lon_deg: -200 } },
      "-200",
    );
    expectInvalidTelemetry(
      { position: { relative_alt_m: "10" } },
      "10",
    );
    expectInvalidTelemetry({ position_detail: { lat_deg: "x" } }, "x");
    expectInvalidTelemetry({ attitude: "bad" }, "bad");
    expectInvalidTelemetry(
      { velocity: { groundspeed_ms: "fast" } },
      "fast",
    );
    expectInvalidTelemetry({ timestamp: "now" }, "now");
  });

  it("surfaces invalid telemetry through LocalHostMavctlClient as invalid_mavctl_telemetry", async () => {
    const client = new LocalHostMavctlClient({
      fetchImpl: jsonFetch({
        ok: true,
        telemetry: { position: { lat_deg: "/secret/path/mavctl", lon_deg: 1 } },
      }),
    });
    const error = await client.getTelemetry().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LocalHostError);
    const hostError = error as LocalHostError;
    expect(hostError.reason).toBe("invalid_mavctl_telemetry");
    expect(hostError.message).not.toContain("/secret/path/mavctl");
  });
});

describe("health freshness classification", () => {
  it("uses the 5 second threshold and never infers a health verdict", () => {
    expect(HEALTH_FRESH_MAX_AGE_S).toBe(5);
    expect(classifyHealthFreshness("observed", 0.4)).toBe("fresh");
    expect(classifyHealthFreshness("observed", 5)).toBe("fresh");
    expect(classifyHealthFreshness("observed", 5.1)).toBe("stale");
    expect(classifyHealthFreshness("observed", 30)).toBe("stale");
    expect(classifyHealthFreshness("observed", null)).toBe("never_observed");
    expect(classifyHealthFreshness("unknown", null)).toBe("never_observed");
    expect(classifyHealthFreshness("unknown", 0.4)).toBe("stale");
    expect(classifyHealthFreshness("unknown", 30)).toBe("stale");
    expect(classifyHealthFreshness("observed", -1)).toBe("stale");
  });
});
