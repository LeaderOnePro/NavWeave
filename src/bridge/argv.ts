/**
 * The v0 mavctl bridge surface: argv builders plus a strict allowlist
 * invariant. The ONLY commands NavWeave may assemble are:
 *
 *   mavctl status --json
 *   mavctl telemetry --json
 *   mavctl mission upload <temp mission file> --confirm --dry-run --json
 *
 * Every other argv throws at construction time — there is no code path that
 * can assemble a non-dry-run upload or a flight command.
 */

/** Verbs mavctl treats as state-changing; never constructable by NavWeave. */
const FORBIDDEN_VERBS = new Set([
  "arm",
  "disarm",
  "takeoff",
  "land",
  "rtl",
  "mode",
  "clear",
  "start",
  "set-current",
]);

const TEMP_MISSION_DIR_PREFIX = "navweave-dryrun-";
const TEMP_MISSION_FILE_NAME = "mission.json";

export interface AllowlistOptions {
  /** Exact temp mission file created by LocalMavctlClient for this run. */
  readonly expectedMissionFile?: string;
}

export function buildStatusArgs(): string[] {
  const args = ["status", "--json"];
  assertAllowedMavctlArgs(args);
  return args;
}

export function buildTelemetryArgs(): string[] {
  const args = ["telemetry", "--json"];
  assertAllowedMavctlArgs(args);
  return args;
}

export function buildDryRunUploadArgs(missionFile: string): string[] {
  const args = [
    "mission",
    "upload",
    missionFile,
    "--confirm",
    "--dry-run",
    "--json",
  ];
  assertAllowedMavctlArgs(args);
  return args;
}

/**
 * Hard dry-run + exact-allowlist invariant. Rejects any argv that:
 * (a) contains a forbidden mavctl verb,
 * (b) is a `mission upload` without BOTH --confirm and --dry-run,
 * (c) does not exactly match one of the three allowlisted argv shapes, or
 * (d) names a mission file outside the bridge's temp mission directory.
 *
 * Throws — callers must never proceed to spawn.
 */
export function assertAllowedMavctlArgs(
  args: readonly string[],
  options: AllowlistOptions = {},
): void {
  if (args.length === 0) {
    throw new Error("mavctl argv is empty");
  }
  const tokens = args.map((token) => token.toLowerCase());
  for (const token of tokens) {
    if (FORBIDDEN_VERBS.has(token)) {
      throw new Error(
        `NavWeave may not invoke the mavctl verb "${token}" — execution belongs to mavctl`,
      );
    }
  }
  const uploadIndex = tokens.indexOf("upload");
  if (uploadIndex !== -1) {
    if (tokens[uploadIndex - 1] !== "mission") {
      throw new Error('unexpected "upload" outside a mission command');
    }
    if (!tokens.includes("--dry-run")) {
      throw new Error(
        "mission upload without --dry-run is forbidden in NavWeave v0",
      );
    }
    if (!tokens.includes("--confirm")) {
      throw new Error(
        "mission upload without --confirm is rejected by mavctl",
      );
    }
  }

  if (isExactStatus(args) || isExactTelemetry(args)) {
    return;
  }
  if (isExactDryRunUpload(args)) {
    const missionFile = args[2] ?? "";
    if (!isTempMissionFile(missionFile)) {
      throw new Error(
        "mission upload requires a single temp mission.json inside a navweave-dryrun-* directory",
      );
    }
    if (
      options.expectedMissionFile !== undefined &&
      missionFile !== options.expectedMissionFile
    ) {
      throw new Error(
        "mission upload temp file does not match the file created by the bridge",
      );
    }
    return;
  }
  throw new Error("mavctl argv is not in the NavWeave allowlist");
}

function isExactStatus(args: readonly string[]): boolean {
  return args.length === 2 && args[0] === "status" && args[1] === "--json";
}

function isExactTelemetry(args: readonly string[]): boolean {
  return args.length === 2 && args[0] === "telemetry" && args[1] === "--json";
}

function isExactDryRunUpload(args: readonly string[]): boolean {
  return (
    args.length === 6 &&
    args[0] === "mission" &&
    args[1] === "upload" &&
    typeof args[2] === "string" &&
    args[3] === "--confirm" &&
    args[4] === "--dry-run" &&
    args[5] === "--json"
  );
}

function isTempMissionFile(missionFile: string): boolean {
  if (missionFile.length === 0 || missionFile.includes("\0")) {
    return false;
  }
  const normalized = missionFile.replace(/\\/g, "/");
  if (normalized.includes("/../") || normalized.endsWith("/..")) {
    return false;
  }
  const isAbsolute =
    normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized);
  if (!isAbsolute) {
    return false;
  }
  const suffix = `/${TEMP_MISSION_FILE_NAME}`;
  if (!normalized.endsWith(suffix)) {
    return false;
  }
  const directory = normalized.slice(0, -suffix.length);
  const lastSlash = directory.lastIndexOf("/");
  const directoryName =
    lastSlash === -1 ? directory : directory.slice(lastSlash + 1);
  return (
    directoryName.startsWith(TEMP_MISSION_DIR_PREFIX) &&
    directoryName.length > TEMP_MISSION_DIR_PREFIX.length
  );
}
