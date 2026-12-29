/**
 * Pure read-only contract for `mavctl mission download --json` output.
 *
 * Scope & safety invariants:
 * - Pure functions only: no I/O, no process spawning, no bridge/host imports,
 *   and NO access to planner state. Results are independent snapshots —
 *   applying them to the planner is deliberately not part of this contract.
 * - `mavctl mission download --json` success prints a Mission JSON document
 *   on stdout. An empty mission (`{ version: 1, items: [] }`) is a valid,
 *   successful download here — unlike the upload validator (`validateMission`),
 *   which this module never alters and which still rejects empty uploads.
 * - `land` items (and terminal `land`/`rtl` sequences) are preserved in the
 *   snapshot as Mission JSON v1 items; they are never converted into planner
 *   waypoints.
 * - mavctl failures emit structured error JSON shaped
 *   `{"error": {"code", "message", "detail": {"reason", "hint", ...}}}`.
 *   `detail` 可缺省（视为 `{}`），但若出现必须是普通 object，否则按
 *   `kind: "invalid"` 拒绝（不当作 `mavctl_error`）。合法错误返回
 *   `{ ok: false, kind: "mavctl_error", error }` 而非 mission snapshot。
 *
 * Validation reuses `validateMission` (imported read-only) for every non-empty
 * candidate document, so the existing Mission JSON v1 rules (strict version,
 * extra="forbid", ranges, takeoff-first, terminal land/rtl, <=100 items) stay
 * the single authority for non-empty missions.
 */
import type { MissionIssue, MissionItem } from "./types";
import { validateMission } from "./validation";

/** Structured error payload returned by `mavctl mission download --json`. */
export interface MissionDownloadErrorPayload {
  /** Numeric exit code or string error code from `error.code`. */
  code: string | number;
  message: string;
  /** Extracted `detail.reason` when present as a string, else null. */
  reason: string | null;
  /** Extracted `detail.hint` when present as a string, else null. */
  hint: string | null;
  /** Shallow copy of `error.detail` (unknown extra keys preserved; `{}` if omitted). */
  detail: Record<string, unknown>;
}

/**
 * Independent canonicalized Mission JSON v1 snapshot.
 *
 * It is canonicalized by `validateMission` + per-type copy: omitted optional
 * fields (`hold_s`, `accept_radius_m`, `abort_alt_m`) are normalized to
 * mavctl's v1 defaults of `0`, and `land` items remain `land` items.
 */
export interface MissionDownloadSnapshot {
  readonly version: 1;
  readonly items: readonly MissionItem[];
}

export type MissionDownloadResult =
  | {
      readonly ok: true;
      readonly kind: "mission";
      readonly snapshot: MissionDownloadSnapshot;
      readonly itemCount: number;
    }
  | {
      readonly ok: true;
      readonly kind: "empty";
      readonly snapshot: MissionDownloadSnapshot;
      readonly itemCount: 0;
    }
  | {
      readonly ok: false;
      readonly kind: "mavctl_error";
      readonly error: MissionDownloadErrorPayload;
      readonly issues: readonly MissionIssue[];
    }
  | {
      readonly ok: false;
      readonly kind: "invalid";
      readonly issues: readonly MissionIssue[];
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Plain-record guard used ONLY for `error.detail`: allows ordinary object
 * literals (Object.prototype) or null-prototype records, and rejects Date,
 * Map, class instances and other exotic objects. Other envelope guards keep
 * using `isRecord`.
 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidErrorCode(value: unknown): value is string | number {
  return (
    (typeof value === "string" && value.trim().length > 0) ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

/**
 * Recognize `{"error": {code, message, detail: {reason?, hint?, ...}}}`.
 *
 * `error.detail` 可缺省（归一为 `{}`），但若出现必须是普通 object；
 * 显式为 null / array / string / number / boolean 时返回 null，由调用方
 * 判为 `kind: "invalid"`（绝不归类为 `mavctl_error`）。
 */
export function extractMissionDownloadError(
  value: unknown,
): MissionDownloadErrorPayload | null {
  if (!isRecord(value) || !("error" in value)) {
    return null;
  }
  const rawError = value["error"];
  if (!isRecord(rawError)) {
    return null;
  }
  const code = rawError["code"];
  const message = rawError["message"];
  if (!isValidErrorCode(code) || typeof message !== "string" || message.length === 0) {
    return null;
  }
  let detail: Record<string, unknown> = {};
  if ("detail" in rawError) {
    const rawDetail = rawError["detail"];
    if (!isPlainRecord(rawDetail)) {
      return null;
    }
    detail = { ...rawDetail };
  }
  const rawReason = detail["reason"];
  const rawHint = detail["hint"];
  const reason = typeof rawReason === "string" ? rawReason : null;
  const hint = typeof rawHint === "string" ? rawHint : null;
  return { code, message, reason, hint, detail };
}

function normalizeDownloadItems(items: readonly MissionItem[]): MissionItem[] {
  // Per-type copy into fresh objects so callers mutating the result (or the
  // input) never share item references; canonicalizes omitted optional
  // fields to mavctl v1 defaults of 0.
  return items.map((item): MissionItem => {
    switch (item.type) {
      case "takeoff":
        return { type: "takeoff", altitude_m: item.altitude_m };
      case "waypoint":
        return {
          type: "waypoint",
          lat_deg: item.lat_deg,
          lon_deg: item.lon_deg,
          altitude_m: item.altitude_m,
          hold_s: item.hold_s ?? 0,
          accept_radius_m: item.accept_radius_m ?? 0,
        };
      case "land":
        return {
          type: "land",
          lat_deg: item.lat_deg,
          lon_deg: item.lon_deg,
          altitude_m: item.altitude_m,
          abort_alt_m: item.abort_alt_m ?? 0,
        };
      case "rtl":
        return { type: "rtl" };
    }
  });
}

/**
 * Parse and validate the output of `mavctl mission download --json` into an
 * independent canonicalized Mission JSON v1 snapshot (omitted `hold_s` /
 * `accept_radius_m` / `abort_alt_m` normalized to 0).
 *
 * Accepts either an already-parsed JSON value (`unknown`) or a JSON string.
 * Never throws and never mutates its input or any planner state.
 */
export function parseMissionDownload(input: unknown): MissionDownloadResult {
  let value: unknown = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input) as unknown;
    } catch (error) {
      return {
        ok: false,
        kind: "invalid",
        issues: [
          {
            path: "$",
            message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
      };
    }
  }

  if (isRecord(value) && "error" in value) {
    const error = extractMissionDownloadError(value);
    if (error !== null) {
      return {
        ok: false,
        kind: "mavctl_error",
        error,
        issues: [],
      };
    }
    return {
      ok: false,
      kind: "invalid",
      issues: [
        {
          path: "$.error",
          message:
            "malformed error envelope: expected error.code (string|number), non-empty error.message, and error.detail omitted or an object",
        },
      ],
    };
  }

  // Download-only allowance: `{ version: 1, items: [] }` is a successful
  // empty mission download, even though uploading an empty mission is not.
  if (isRecord(value) && value["version"] === 1 && Array.isArray(value["items"]) && value["items"].length === 0) {
    const keys = Object.keys(value);
    const hasExtraKeys = keys.some((key) => key !== "version" && key !== "items");
    if (!hasExtraKeys && Number.isInteger(value["version"])) {
      return {
        ok: true,
        kind: "empty",
        snapshot: { version: 1, items: [] },
        itemCount: 0,
      };
    }
  }

  const issues = validateMission(value);
  if (issues.length > 0) {
    return { ok: false, kind: "invalid", issues };
  }
  const validatedItems = (value as { items: readonly MissionItem[] }).items;
  const snapshotItems: readonly MissionItem[] = normalizeDownloadItems(validatedItems).map(
    (item) => ({ ...item }),
  );
  const snapshot: MissionDownloadSnapshot = { version: 1, items: snapshotItems };
  return {
    ok: true,
    kind: "mission",
    snapshot,
    itemCount: snapshotItems.length,
  };
}

/** Convenience wrapper when the raw stdout text is passed directly. */
export function parseMissionDownloadJson(text: string): MissionDownloadResult {
  return parseMissionDownload(text);
}
