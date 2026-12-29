import { describe, expect, it } from "vitest";

import {
  extractMissionDownloadError,
  parseMissionDownload,
  parseMissionDownloadJson,
} from "../src/mission/downloadContract";
import type { MissionItem } from "../src/mission/types";
import { isMissionV1, validateMission } from "../src/mission/validation";

const NON_EMPTY_STDOUT = JSON.stringify({
  version: 1,
  items: [
    { type: "takeoff", altitude_m: 12 },
    {
      type: "waypoint",
      lat_deg: -35.3632,
      lon_deg: 149.1652,
      altitude_m: 12,
      hold_s: 3,
      accept_radius_m: 1.5,
    },
    {
      type: "land",
      lat_deg: -35.3635,
      lon_deg: 149.1659,
      altitude_m: 2,
      abort_alt_m: 25,
    },
  ],
});

const EMPTY_STDOUT = JSON.stringify({ version: 1, items: [] });

describe("mission-download read-only contract — success canonicalized snapshots", () => {
  it("parses non-empty Mission JSON stdout into an independent canonicalized Mission JSON v1 snapshot and preserves `land`", () => {
    const result = parseMissionDownloadJson(NON_EMPTY_STDOUT);
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== "mission") {
      throw new Error("expected non-empty mission success");
    }
    expect(result.itemCount).toBe(3);
    expect("mission" in result).toBe(false);
    expect(result.snapshot.version).toBe(1);
    expect(result.snapshot.items.map((item) => item.type)).toEqual([
      "takeoff",
      "waypoint",
      "land",
    ]);
    // `land` item is preserved with coordinates, altitude and abort_alt_m —
    // never rewritten into a waypoint or rtl.
    const land = result.snapshot.items[2];
    expect(land).toEqual({
      type: "land",
      lat_deg: -35.3635,
      lon_deg: 149.1659,
      altitude_m: 2,
      abort_alt_m: 25,
    });
    // Canonicalized snapshot still satisfies upload validation for non-empty docs.
    expect(validateMission(result.snapshot)).toEqual([]);
    expect(isMissionV1(result.snapshot)).toBe(true);
  });

  it("keeps snapshots from separate parse calls non-shared and isolated from later input mutation (no freeze needed)", () => {
    const input = JSON.parse(NON_EMPTY_STDOUT) as {
      version: 1;
      items: Array<Record<string, unknown>>;
    };
    const first = parseMissionDownload(input);
    const second = parseMissionDownload(input);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || first.kind !== "mission" || !second.ok || second.kind !== "mission") {
      return;
    }

    // Different parse calls never share snapshot, items array, or item objects.
    expect(first.snapshot).not.toBe(second.snapshot);
    expect(first.snapshot.items).not.toBe(second.snapshot.items);
    expect(first.snapshot.items[0]).not.toBe(second.snapshot.items[0]);
    expect(first.snapshot.items[2]).not.toBe(second.snapshot.items[2]);

    // Mutating the input object afterwards does not affect an already-returned snapshot.
    input.items[0]!["altitude_m"] = 999;
    input.items[2]!["type"] = "waypoint";
    input.items.push({ type: "rtl" });
    (input as unknown as { version: number }).version = 2;

    expect(first.snapshot.version).toBe(1);
    expect(first.snapshot.items).toHaveLength(3);
    expect(first.snapshot.items[0]).toEqual({ type: "takeoff", altitude_m: 12 });
    expect(first.snapshot.items[2]?.type).toBe("land");

    // Mutating another parse result's array/items does not affect earlier ones.
    (second.snapshot.items as MissionItem[]).push({ type: "rtl" });
    expect(first.snapshot.items).toHaveLength(3);
  });

  it("returns a canonicalized Mission JSON v1 snapshot with omitted hold_s/accept_radius_m/abort_alt_m normalized to 0", () => {
    const result = parseMissionDownload({
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 8 },
        { type: "waypoint", lat_deg: -35.31, lon_deg: 149.11, altitude_m: 8 },
        { type: "land", lat_deg: -35.3, lon_deg: 149.1, altitude_m: 1 },
      ],
    });
    expect(result.ok && result.kind === "mission").toBe(true);
    if (!result.ok || result.kind !== "mission") return;
    expect(result.snapshot.items[1]).toEqual({
      type: "waypoint",
      lat_deg: -35.31,
      lon_deg: 149.11,
      altitude_m: 8,
      hold_s: 0,
      accept_radius_m: 0,
    });
    expect(result.snapshot.items[2]).toEqual({
      type: "land",
      lat_deg: -35.3,
      lon_deg: 149.1,
      altitude_m: 1,
      abort_alt_m: 0,
    });
  });

  it("treats an empty mission (`items: []`) as a successful empty snapshot without `mission`, distinct from non-empty", () => {
    for (const input of [EMPTY_STDOUT, { version: 1, items: [] }]) {
      const result = parseMissionDownload(input);
      expect(result.ok).toBe(true);
      if (!result.ok || result.kind !== "empty") {
        throw new Error("expected empty mission success");
      }
      expect(result.itemCount).toBe(0);
      expect("mission" in result).toBe(false);
      expect(result.snapshot).toEqual({ version: 1, items: [] });
      expect(result.snapshot.items).toHaveLength(0);
    }
    // Separate empty parses also return distinct snapshot objects.
    const a = parseMissionDownload(EMPTY_STDOUT);
    const b = parseMissionDownload(EMPTY_STDOUT);
    if (a.ok && b.ok) {
      expect(a.snapshot).not.toBe(b.snapshot);
      expect(a.snapshot.items).not.toBe(b.snapshot.items);
    }
  });
});

describe("mission-download read-only contract — structured mavctl error & detail rules", () => {
  it("surfaces `error.code` / `message` / `detail.reason` / `detail.hint` and shallow-copies object detail", () => {
    const detail = {
      reason: "not_connected",
      hint: "connect to the vehicle or SITL first",
      checks: [{ name: "heartbeat", passed: false, detail: "no recent heartbeat" }],
    };
    const envelope = {
      error: {
        code: 5,
        message: "refusing to read mission: vehicle state unavailable",
        detail,
      },
    };
    const result = parseMissionDownload(JSON.stringify(envelope));
    expect(result.ok).toBe(false);
    if (result.ok || result.kind !== "mavctl_error") {
      throw new Error("expected mavctl_error result");
    }
    expect(result.error.code).toBe(5);
    expect(result.error.message).toBe("refusing to read mission: vehicle state unavailable");
    expect(result.error.reason).toBe("not_connected");
    expect(result.error.hint).toBe("connect to the vehicle or SITL first");
    expect(result.error.detail).toEqual(detail);
    expect("snapshot" in result).toBe(false);
    expect("mission" in result).toBe(false);

    // Object detail is shallow-copied (not the same reference as input detail).
    const objectInput = { error: { code: 4, message: "offline", detail } };
    const objectResult = parseMissionDownload(objectInput);
    expect(objectResult.ok).toBe(false);
    if (objectResult.ok || objectResult.kind !== "mavctl_error") return;
    expect(objectResult.error.detail).not.toBe(detail);
    expect(objectResult.error.detail).toEqual(detail);
  });

  it("accepts omitted `detail` as `{}` with reason/hint null and string codes", () => {
    const result = parseMissionDownload({
      error: { code: "E_DAEMON_DOWN", message: "daemon not running" },
    });
    expect(result.ok).toBe(false);
    if (result.ok || result.kind !== "mavctl_error") return;
    expect(result.error.code).toBe("E_DAEMON_DOWN");
    expect(result.error.reason).toBeNull();
    expect(result.error.hint).toBeNull();
    expect(result.error.detail).toEqual({});
  });

  it("rejects explicit non-plain `detail` (null, string, array, number, boolean, Date, Map, class instance) as kind='invalid', never mavctl_error", () => {
    class CustomDetail {
      reason = "custom";
    }
    const badDetails: unknown[] = [
      null,
      "not-an-object",
      [{ reason: "x" }],
      42,
      0,
      true,
      false,
      new Date(),
      new Map([["reason", "map-reason"]]),
      new CustomDetail(),
    ];
    for (const badDetail of badDetails) {
      const envelope = {
        error: {
          code: 5,
          message: "mavctl failed",
          detail: badDetail,
        },
      };
      const directExtract = extractMissionDownloadError(envelope);
      expect(directExtract).toBeNull();

      const result = parseMissionDownload(envelope);
      expect(result.ok).toBe(false);
      expect(result.kind).toBe("invalid");
      expect(result.kind).not.toBe("mavctl_error");
      if (!result.ok) {
        expect(result.issues.length).toBeGreaterThan(0);
      }
      expect("snapshot" in result).toBe(false);
    }
  });

  it("accepts null-prototype plain object as `detail`", () => {
    const nullProtoDetail = Object.assign(Object.create(null) as Record<string, unknown>, {
      reason: "not_connected",
      hint: "retry",
    });
    const result = parseMissionDownload({
      error: { code: 4, message: "not connected", detail: nullProtoDetail },
    });
    expect(result.ok).toBe(false);
    if (result.ok || result.kind !== "mavctl_error") {
      throw new Error("expected mavctl_error for null-prototype detail");
    }
    expect(result.error.reason).toBe("not_connected");
    expect(result.error.hint).toBe("retry");
  });

  it("rejects malformed error envelopes and malformed JSON as `invalid` rather than mission", () => {
    const malformedEnvelope = parseMissionDownload({ error: { code: 5 } });
    expect(malformedEnvelope.ok).toBe(false);
    expect(malformedEnvelope.kind).toBe("invalid");

    const nonJson = parseMissionDownloadJson("not json at all");
    expect(nonJson.ok).toBe(false);
    expect(nonJson.kind).toBe("invalid");
    expect(extractMissionDownloadError({ error: "nope" })).toBeNull();
  });
});

describe("mission-download read-only contract — invalid mission rejection & upload isolation", () => {
  it("rejects invalid non-empty mission documents with issues", () => {
    const badVersion = parseMissionDownload({ version: 2, items: [] });
    expect(badVersion.ok).toBe(false);
    expect(badVersion.kind).toBe("invalid");

    const badSequence = parseMissionDownload({
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        { type: "rtl" },
        { type: "land", lat_deg: -35.3, lon_deg: 149.1, altitude_m: 1 },
      ],
    });
    expect(badSequence.ok).toBe(false);
    if (!badSequence.ok) {
      expect(badSequence.issues.length).toBeGreaterThan(0);
    }

    const extraTopLevelKeyOnEmpty = parseMissionDownload({
      version: 1,
      items: [],
      extra: true,
    });
    expect(extraTopLevelKeyOnEmpty.ok).toBe(false);
  });

  it("keeps the existing upload validator strict: it STILL rejects empty missions (and parseMission)", async () => {
    const { parseMission } = await import("../src/mission/schema");
    const empty = { version: 1, items: [] };

    // Upload validator is unchanged: empty mission is rejected for upload.
    const issues = validateMission(empty);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.map((issue) => issue.message)).toContain("upload missions must not be empty");
    expect(isMissionV1(empty)).toBe(false);

    const parsedForUpload = parseMission(empty);
    expect(parsedForUpload.ok).toBe(false);

    // Whereas the download contract treats the very same document as ok.
    const download = parseMissionDownload(empty);
    expect(download.ok).toBe(true);
  });
});
