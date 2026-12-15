/**
 * Transforms between the interactive planner state and Mission JSON v1.
 *
 * The v0 planner always produces `takeoff → waypoints… → rtl`: the first
 * waypoint a user adds materializes the takeoff and the terminal rtl, and
 * new waypoints are inserted before the rtl. The planner never produces
 * `land` in v0 (imported `land` items are preserved by the mission, see
 * below).
 */
import type { MissionV1, WaypointItem } from "./types";
import { MISSION_MAX_ITEMS } from "./types";

export interface PlannerHome {
  latDeg: number;
  lonDeg: number;
}

export interface PlannerWaypoint {
  /** Stable UI identity (UUID); never serialized into the mission. */
  readonly id: string;
  latDeg: number;
  lonDeg: number;
  altitudeM: number;
  holdS: number;
  acceptRadiusM: number;
}

export interface PlannerState {
  home: PlannerHome;
  /** Vehicle marker (mock/local); distinct from home. */
  vehiclePosition: PlannerHome;
  globalAltitudeM: number;
  waypoints: PlannerWaypoint[];
  /** UI-only planning area annotation; never serialized into Mission JSON. */
  planningArea?: PlannerHome[];
}

/** A mission always includes takeoff + rtl around its waypoints. */
export const MAX_PLANNER_WAYPOINTS = MISSION_MAX_ITEMS - 2;

export function isValidPlannerLatitude(value: number): boolean {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidPlannerLongitude(value: number): boolean {
  return Number.isFinite(value) && value >= -180 && value <= 180;
}

export function isValidPlannerAltitude(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function isValidPlannerNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

let fallbackUuidCounter = 0;

function randomUuid(): string {
  const cryptoApi = globalThis.crypto;
  if (
    cryptoApi !== undefined &&
    typeof cryptoApi.randomUUID === "function"
  ) {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (
    cryptoApi !== undefined &&
    typeof cryptoApi.getRandomValues === "function"
  ) {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function makeWaypointId(): string {
  try {
    return randomUuid();
  } catch {
    fallbackUuidCounter += 1;
    return `00000000-0000-4000-8000-${fallbackUuidCounter
      .toString(16)
      .padStart(12, "0")}`;
  }
}

/** Create a waypoint at a position using the planner's global altitude. */
export function makeWaypoint(
  state: PlannerState,
  latDeg: number,
  lonDeg: number,
): PlannerWaypoint {
  return {
    id: makeWaypointId(),
    latDeg,
    lonDeg,
    altitudeM: state.globalAltitudeM,
    holdS: 0,
    acceptRadiusM: 0,
  };
}

/**
 * Build the Mission JSON v1 document from planner state:
 * `takeoff (globalAltitudeM) → waypoints → rtl`.
 */
export function createMissionFromPlannerState(
  state: PlannerState,
): MissionV1 {
  const waypointItems: WaypointItem[] = state.waypoints.map((wp) => ({
    type: "waypoint",
    lat_deg: wp.latDeg,
    lon_deg: wp.lonDeg,
    altitude_m: wp.altitudeM,
    hold_s: wp.holdS,
    accept_radius_m: wp.acceptRadiusM,
  }));
  return {
    version: 1,
    items: [
      { type: "takeoff", altitude_m: state.globalAltitudeM },
      ...waypointItems,
      { type: "rtl" },
    ],
  };
}

/**
 * Seed planner state from an imported mission: the takeoff altitude becomes
 * the global altitude, `waypoint` items become editable waypoints, and a
 * trailing `rtl` (or `land`) is preserved conceptually — the v0 planner
 * always appends its own rtl on export, so imported `land` terminals are
 * TODO-tracked and currently mapped to a final waypoint at the land
 * position. This keeps the editor lossy-but-honest for v0 (recorded in
 * docs/ROADMAP.md).
 */
export function createPlannerStateFromMission(
  mission: MissionV1,
  vehiclePosition: PlannerHome,
): PlannerState {
  const takeoff = mission.items.find((item) => item.type === "takeoff");
  const globalAltitudeM =
    takeoff !== undefined && takeoff.type === "takeoff"
      ? takeoff.altitude_m
      : 10;

  const waypoints: PlannerWaypoint[] = [];
  for (const item of mission.items) {
    if (item.type === "waypoint") {
      waypoints.push({
        id: makeWaypointId(),
        latDeg: item.lat_deg,
        lonDeg: item.lon_deg,
        altitudeM: item.altitude_m,
        holdS: item.hold_s ?? 0,
        acceptRadiusM: item.accept_radius_m ?? 0,
      });
    } else if (item.type === "land") {
      // v0 editor has no land marker yet: keep the landing position as a
      // final waypoint so coordinates are never silently dropped.
      // TODO(roadmap v0.x): first-class land marker editing.
      waypoints.push({
        id: makeWaypointId(),
        latDeg: item.lat_deg,
        lonDeg: item.lon_deg,
        altitudeM: item.altitude_m,
        holdS: 0,
        acceptRadiusM: 0,
      });
    }
  }

  return {
    home: vehiclePosition,
    vehiclePosition,
    globalAltitudeM,
    waypoints,
    planningArea: [],
  };
}

/** Initial mock-planner state (Canberra SITL-ish area, no waypoints). */
export function initialPlannerState(): PlannerState {
  const home: PlannerHome = { latDeg: -35.363262, lonDeg: 149.165237 };
  return {
    home,
    vehiclePosition: { latDeg: home.latDeg, lonDeg: home.lonDeg },
    globalAltitudeM: 10,
    waypoints: [],
    planningArea: [],
  };
}
