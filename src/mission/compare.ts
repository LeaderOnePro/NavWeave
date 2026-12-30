/**
 * Pure read-only comparison of canonical Mission JSON v1 snapshots.
 *
 * `compareMissionSnapshots` compares the current planner mission with a
 * downloaded mission snapshot without mutating either input or touching
 * planner state. It compares the document version, item count, item order,
 * item types and per-type fields. Omitted optional fields are canonicalized
 * to mavctl v1 defaults (`0`) before comparison, so this is structural rather
 * than raw JSON string equality.
 */
import type { MissionItem } from "./types";

/** Minimal structural view shared by planner missions and download snapshots. */
export interface ComparableMissionSnapshot {
  readonly version: number;
  readonly items: readonly MissionItem[];
}

export type MissionDifferenceKind =
  | "missing"
  | "extra"
  | "changed"
  | "unsupported";

export interface MissionDifference {
  /** JSONPath-like location, e.g. `$.items[1].altitude_m`. */
  path: string;
  kind: MissionDifferenceKind;
  currentValue?: unknown;
  downloadedValue?: unknown;
  message: string;
}

export interface MissionComparison {
  equal: boolean;
  differences: MissionDifference[];
}

function canonicalizeItem(item: MissionItem): MissionItem {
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
}

function formatValue(value: unknown): string {
  if (typeof value === "string") {
    return `"${value}"`;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value === null) {
    return "null";
  }
  return JSON.stringify(value) ?? String(value);
}

function compareField(
  index: number,
  field: string,
  currentValue: number,
  downloadedValue: number,
  differences: MissionDifference[],
): void {
  if (currentValue !== downloadedValue) {
    differences.push({
      path: `$.items[${index}].${field}`,
      kind: "changed",
      currentValue,
      downloadedValue,
      message: `items[${index}].${field} changed: current ${formatValue(currentValue)}, downloaded ${formatValue(downloadedValue)}`,
    });
  }
}

function compareItemFields(
  index: number,
  current: MissionItem,
  downloaded: MissionItem,
  differences: MissionDifference[],
): void {
  switch (current.type) {
    case "takeoff":
      if (downloaded.type === "takeoff") {
        compareField(
          index,
          "altitude_m",
          current.altitude_m,
          downloaded.altitude_m,
          differences,
        );
      }
      return;
    case "waypoint":
      if (downloaded.type === "waypoint") {
        compareField(index, "lat_deg", current.lat_deg, downloaded.lat_deg, differences);
        compareField(index, "lon_deg", current.lon_deg, downloaded.lon_deg, differences);
        compareField(
          index,
          "altitude_m",
          current.altitude_m,
          downloaded.altitude_m,
          differences,
        );
        compareField(
          index,
          "hold_s",
          current.hold_s ?? 0,
          downloaded.hold_s ?? 0,
          differences,
        );
        compareField(
          index,
          "accept_radius_m",
          current.accept_radius_m ?? 0,
          downloaded.accept_radius_m ?? 0,
          differences,
        );
      }
      return;
    case "land":
      if (downloaded.type === "land") {
        compareField(index, "lat_deg", current.lat_deg, downloaded.lat_deg, differences);
        compareField(index, "lon_deg", current.lon_deg, downloaded.lon_deg, differences);
        compareField(
          index,
          "altitude_m",
          current.altitude_m,
          downloaded.altitude_m,
          differences,
        );
        compareField(
          index,
          "abort_alt_m",
          current.abort_alt_m ?? 0,
          downloaded.abort_alt_m ?? 0,
          differences,
        );
      }
      return;
    case "rtl":
      return;
  }
}

/**
 * Compare the current planner's canonical Mission JSON v1 against a canonical
 * downloaded mission snapshot. Pure and side-effect-free; neither input is
 * mutated. `equal` is true only when version, item count, order, types and
 * all per-type fields match.
 */
export function compareMissionSnapshots(
  current: ComparableMissionSnapshot,
  downloaded: ComparableMissionSnapshot,
): MissionComparison {
  const differences: MissionDifference[] = [];

  if (current.version !== downloaded.version) {
    differences.push({
      path: "$.version",
      kind: "changed",
      currentValue: current.version,
      downloadedValue: downloaded.version,
      message: `mission version differs: current ${formatValue(current.version)}, downloaded ${formatValue(downloaded.version)}`,
    });
  }

  const currentItems = current.items.map(canonicalizeItem);
  const downloadedItems = downloaded.items.map(canonicalizeItem);

  if (currentItems.length !== downloadedItems.length) {
    const currentHasMore = currentItems.length > downloadedItems.length;
    differences.push({
      path: "$.items.length",
      kind: currentHasMore ? "missing" : "extra",
      currentValue: currentItems.length,
      downloadedValue: downloadedItems.length,
      message: currentHasMore
        ? `item count differs: current has ${currentItems.length}, downloaded has ${downloadedItems.length} (downloaded is missing ${currentItems.length - downloadedItems.length} item(s))`
        : `item count differs: current has ${currentItems.length}, downloaded has ${downloadedItems.length} (downloaded has ${downloadedItems.length - currentItems.length} extra item(s))`,
    });
  }

  const maxItems = Math.max(currentItems.length, downloadedItems.length);
  for (let index = 0; index < maxItems; index += 1) {
    const currentItem = currentItems[index];
    const downloadedItem = downloadedItems[index];
    if (currentItem === undefined && downloadedItem === undefined) {
      continue;
    }
    if (currentItem === undefined && downloadedItem !== undefined) {
      const landNote =
        downloadedItem.type === "land"
          ? "; 'land' is read-only in NavWeave POC and cannot be applied to the planner"
          : "";
      differences.push({
        path: `$.items[${index}]`,
        kind: "extra",
        downloadedValue: downloadedItem,
        message: `downloaded mission has extra item at index ${index} (${downloadedItem.type})${landNote}`,
      });
      continue;
    }
    if (currentItem !== undefined && downloadedItem === undefined) {
      differences.push({
        path: `$.items[${index}]`,
        kind: "missing",
        currentValue: currentItem,
        message: `downloaded mission is missing current item at index ${index} (${currentItem.type})`,
      });
      continue;
    }
    if (currentItem === undefined || downloadedItem === undefined) {
      continue;
    }
    if (currentItem.type !== downloadedItem.type) {
      const isUnsupportedLand = downloadedItem.type === "land";
      differences.push({
        path: `$.items[${index}].type`,
        kind: isUnsupportedLand ? "unsupported" : "changed",
        currentValue: currentItem.type,
        downloadedValue: downloadedItem.type,
        message: isUnsupportedLand
          ? `item type changed at index ${index}: current "${currentItem.type}", downloaded "land" ('land' is read-only in NavWeave POC and cannot be applied to the planner)`
          : `item type changed at index ${index}: current "${currentItem.type}", downloaded "${downloadedItem.type}"`,
      });
      continue;
    }
    compareItemFields(index, currentItem, downloadedItem, differences);
  }

  return { equal: differences.length === 0, differences };
}
