import { describe, expect, it } from "vitest";

import { compareMissionSnapshots } from "../src/mission/compare";
import type { MissionDownloadSnapshot } from "../src/mission/downloadContract";
import type { MissionV1 } from "../src/mission/types";

const CURRENT: MissionV1 = {
  version: 1,
  items: [
    { type: "takeoff", altitude_m: 10 },
    {
      type: "waypoint",
      lat_deg: -35.363262,
      lon_deg: 149.165237,
      altitude_m: 10,
      hold_s: 0,
      accept_radius_m: 0,
    },
    { type: "rtl" },
  ],
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe("compareMissionSnapshots — pure canonical comparison", () => {
  it("reports equal when canonical snapshots have identical version, order, types and fields", () => {
    const result = compareMissionSnapshots(CURRENT, clone(CURRENT));
    expect(result).toEqual({ equal: true, differences: [] });
  });

  it("canonicalizes omitted optional fields and key order before comparing", () => {
    const current: MissionV1 = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        {
          type: "waypoint",
          altitude_m: 10,
          lon_deg: 149.165237,
          lat_deg: -35.363262,
        },
        { type: "rtl" },
      ],
    };
    const downloaded: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        {
          type: "waypoint",
          lat_deg: -35.363262,
          lon_deg: 149.165237,
          altitude_m: 10,
          hold_s: 0,
          accept_radius_m: 0,
        },
        { type: "rtl" },
      ],
    };
    const result = compareMissionSnapshots(current, downloaded);
    expect(result.equal).toBe(true);
    expect(result.differences).toEqual([]);

    const landWithoutDefault: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 5 },
        {
          type: "land",
          lat_deg: -35.3,
          lon_deg: 149.1,
          altitude_m: 1,
        },
      ],
    };
    const landWithDefault: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 5 },
        {
          type: "land",
          lat_deg: -35.3,
          lon_deg: 149.1,
          altitude_m: 1,
          abort_alt_m: 0,
        },
      ],
    };
    expect(compareMissionSnapshots(landWithoutDefault, landWithDefault)).toEqual({
      equal: true,
      differences: [],
    });
  });

  it("reports version differences", () => {
    const result = compareMissionSnapshots(CURRENT, {
      version: 2,
      items: CURRENT.items,
    });
    expect(result.equal).toBe(false);
    expect(result.differences).toContainEqual({
      path: "$.version",
      kind: "changed",
      currentValue: 1,
      downloadedValue: 2,
      message: "mission version differs: current 1, downloaded 2",
    });
  });

  it("reports item count, type and missing/extra item differences", () => {
    const downloaded: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        { type: "rtl" },
      ],
    };
    const result = compareMissionSnapshots(CURRENT, downloaded);
    expect(result.equal).toBe(false);
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items.length",
        kind: "missing",
        currentValue: 3,
        downloadedValue: 2,
      }),
    );
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items[1].type",
        kind: "changed",
        currentValue: "waypoint",
        downloadedValue: "rtl",
      }),
    );
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items[2]",
        kind: "missing",
      }),
    );
  });

  it("reports order and per-field differences for takeoff and waypoint items", () => {
    const downloaded = clone(CURRENT);
    downloaded.items[0] = { type: "takeoff", altitude_m: 12 };
    downloaded.items[1] = {
      type: "waypoint",
      lat_deg: -35.4,
      lon_deg: 149.2,
      altitude_m: 25,
      hold_s: 5,
      accept_radius_m: 2,
    };
    const result = compareMissionSnapshots(CURRENT, downloaded);
    expect(result.equal).toBe(false);
    expect(result.differences.map((difference) => difference.path)).toEqual(
      expect.arrayContaining([
        "$.items[0].altitude_m",
        "$.items[1].lat_deg",
        "$.items[1].lon_deg",
        "$.items[1].altitude_m",
        "$.items[1].hold_s",
        "$.items[1].accept_radius_m",
      ]),
    );
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items[1].hold_s",
        kind: "changed",
        currentValue: 0,
        downloadedValue: 5,
      }),
    );

    const currentTwoWaypoints: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        {
          type: "waypoint",
          lat_deg: -35.1,
          lon_deg: 149.1,
          altitude_m: 10,
          hold_s: 0,
          accept_radius_m: 0,
        },
        {
          type: "waypoint",
          lat_deg: -35.2,
          lon_deg: 149.2,
          altitude_m: 10,
          hold_s: 0,
          accept_radius_m: 0,
        },
        { type: "rtl" },
      ],
    };
    const reordered: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        {
          type: "waypoint",
          lat_deg: -35.2,
          lon_deg: 149.2,
          altitude_m: 10,
          hold_s: 0,
          accept_radius_m: 0,
        },
        {
          type: "waypoint",
          lat_deg: -35.1,
          lon_deg: 149.1,
          altitude_m: 10,
          hold_s: 0,
          accept_radius_m: 0,
        },
        { type: "rtl" },
      ],
    };
    const reorderedResult = compareMissionSnapshots(
      currentTwoWaypoints,
      reordered,
    );
    expect(reorderedResult.equal).toBe(false);
    expect(reorderedResult.differences.map((difference) => difference.path)).toEqual(
      expect.arrayContaining([
        "$.items[1].lat_deg",
        "$.items[1].lon_deg",
        "$.items[2].lat_deg",
        "$.items[2].lon_deg",
      ]),
    );
    expect(
      reorderedResult.differences.some(
        (difference) => difference.path === "$.items.length",
      ),
    ).toBe(false);
  });

  it("keeps land as land and reports it as unsupported/read-only rather than converting it to waypoint", () => {
    const downloaded: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        {
          type: "land",
          lat_deg: -35.3,
          lon_deg: 149.1,
          altitude_m: 2,
          abort_alt_m: 15,
        },
      ],
    };
    const result = compareMissionSnapshots(CURRENT, downloaded);
    expect(result.equal).toBe(false);
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items[1].type",
        kind: "unsupported",
        currentValue: "waypoint",
        downloadedValue: "land",
      }),
    );
    const landDifference = result.differences.find(
      (difference) => difference.path === "$.items[1].type",
    );
    expect(landDifference?.message).toContain("read-only");
    expect(landDifference?.message).toContain("cannot be applied");
    expect(JSON.stringify(result.differences)).not.toContain('"type":"waypoint"');
  });

  it("compares land fields without rewriting abort_alt_m", () => {
    const current: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        {
          type: "land",
          lat_deg: -35.3,
          lon_deg: 149.1,
          altitude_m: 2,
          abort_alt_m: 0,
        },
      ],
    };
    const downloaded: MissionDownloadSnapshot = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        {
          type: "land",
          lat_deg: -35.3,
          lon_deg: 149.1,
          altitude_m: 2,
          abort_alt_m: 15,
        },
      ],
    };
    const result = compareMissionSnapshots(current, downloaded);
    expect(result.equal).toBe(false);
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items[1].abort_alt_m",
        kind: "changed",
        currentValue: 0,
        downloadedValue: 15,
      }),
    );
  });

  it("distinguishes a takeoff+rtl draft from an empty downloaded mission", () => {
    const draft: MissionV1 = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 10 },
        { type: "rtl" },
      ],
    };
    const empty: MissionDownloadSnapshot = { version: 1, items: [] };
    const result = compareMissionSnapshots(draft, empty);
    expect(result.equal).toBe(false);
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items.length",
        kind: "missing",
        currentValue: 2,
        downloadedValue: 0,
      }),
    );
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items[0]",
        kind: "missing",
      }),
    );
    expect(result.differences).toContainEqual(
      expect.objectContaining({
        path: "$.items[1]",
        kind: "missing",
      }),
    );
  });

  it("does not mutate either input snapshot", () => {
    const current = clone(CURRENT);
    const downloaded = clone(CURRENT);
    const before = JSON.stringify({ current, downloaded });
    compareMissionSnapshots(current, downloaded);
    expect(JSON.stringify({ current, downloaded })).toBe(before);
  });
});
