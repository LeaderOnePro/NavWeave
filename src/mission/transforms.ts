/**
 * Transforms between the interactive planner state and Mission JSON v1.
 *
 * The planner always plans `takeoff → waypoints… → rtl` (route on the canvas
 * is home → waypoints → home, with the return leg dashed). Changing global
 * altitude syncs takeoff and every normal waypoint, never RTL; importing a
 * mission preserves each waypoint altitude for a lossless round-trip. At most
 * MAX_PLANNER_WAYPOINTS (98) normal waypoints are allowed so that
 * takeoff + 98 waypoints + rtl = 100 (MISSION_MAX_ITEMS).
 *
 * Import is lossless-only: `land` items, non-terminal or missing `rtl`,
 * extra `takeoff` items, or more than 98 waypoints are rejected with a
 * reason rather than silently rewritten.
 */
import { MISSION_MAX_ITEMS, type MissionV1, type WaypointItem } from "./types";

/** takeoff (1) + normal waypoints + terminal rtl (1) <= MISSION_MAX_ITEMS (100). */
export const MAX_PLANNER_WAYPOINTS = MISSION_MAX_ITEMS - 2;
export const DEFAULT_GLOBAL_ALTITUDE_M = 10;

export interface PlannerHome {
  latDeg: number;
  lonDeg: number;
}

export interface PlannerWaypoint {
  /** Stable UI identity (nanoid-style); never serialized into the mission. */
  readonly id: string;
  latDeg: number;
  lonDeg: number;
  altitudeM: number;
  holdS: number;
  acceptRadiusM: number;
}

export interface PlannerState {
  home: PlannerHome;
  /** Vehicle marker (mock); distinct from home. */
  vehiclePosition: PlannerHome;
  globalAltitudeM: number;
  waypoints: PlannerWaypoint[];
}

export type PlannerImportResult =
  | { ok: true; state: PlannerState }
  | { ok: false; errors: string[] };

/** Message when `value` is not a finite latitude in [-90, 90], else null. */
export function checkLatitude(latDeg: number): string | null {
  if (typeof latDeg !== "number" || !Number.isFinite(latDeg)) {
    return "latitude must be a finite number";
  }
  if (latDeg < -90 || latDeg > 90) {
    return `latitude must be between -90 and 90 (got ${latDeg})`;
  }
  return null;
}

/** Message when `value` is not a finite longitude in [-180, 180], else null. */
export function checkLongitude(lonDeg: number): string | null {
  if (typeof lonDeg !== "number" || !Number.isFinite(lonDeg)) {
    return "longitude must be a finite number";
  }
  if (lonDeg < -180 || lonDeg > 180) {
    return `longitude must be between -180 and 180 (got ${lonDeg})`;
  }
  return null;
}

export function checkLatLon(latDeg: number, lonDeg: number): string | null {
  return checkLatitude(latDeg) ?? checkLongitude(lonDeg);
}

/** Message when `altitudeM` is not finite and > 0, else null. */
export function checkAltitude(altitudeM: number): string | null {
  if (typeof altitudeM !== "number" || !Number.isFinite(altitudeM)) {
    return "altitude must be a finite number";
  }
  if (altitudeM <= 0) {
    return `altitude must be > 0 m (got ${altitudeM})`;
  }
  return null;
}

/** Message when `value` (hold or acceptance radius) is negative/non-finite. */
export function checkNonNegative(label: string, value: number): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return `${label} must be a finite number`;
  }
  if (value < 0) {
    return `${label} must be >= 0 (got ${value})`;
  }
  return null;
}

export type WaypointEditableFields = Pick<
  PlannerWaypoint,
  "latDeg" | "lonDeg" | "altitudeM" | "holdS" | "acceptRadiusM"
>;

/** All field-guard violations for a waypoint's editable values. */
export function validateWaypointFields(wp: WaypointEditableFields): string[] {
  const errors: string[] = [];
  const latError = checkLatitude(wp.latDeg);
  const lonError = checkLongitude(wp.lonDeg);
  const altError = checkAltitude(wp.altitudeM);
  const holdError = checkNonNegative("hold seconds", wp.holdS);
  const radiusError = checkNonNegative("acceptance radius", wp.acceptRadiusM);
  if (latError !== null) errors.push(latError);
  if (lonError !== null) errors.push(lonError);
  if (altError !== null) errors.push(altError);
  if (holdError !== null) errors.push(holdError);
  if (radiusError !== null) errors.push(radiusError);
  return errors;
}

let counter = 0;

export function makeWaypointId(): string {
  counter += 1;
  return `wp-${counter}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Create a waypoint at a position using the planner's global altitude.
 * Throws RangeError on invalid coordinates/altitude so callers cannot
 * construct out-of-guard planner waypoints.
 */
export function makeWaypoint(
  state: PlannerState,
  latDeg: number,
  lonDeg: number,
): PlannerWaypoint {
  const coordinateError = checkLatLon(latDeg, lonDeg);
  if (coordinateError !== null) {
    throw new RangeError(coordinateError);
  }
  const altitudeError = checkAltitude(state.globalAltitudeM);
  if (altitudeError !== null) {
    throw new RangeError(`global ${altitudeError}`);
  }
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
  if (state.waypoints.length > MAX_PLANNER_WAYPOINTS) {
    throw new RangeError(
      `planner supports at most ${MAX_PLANNER_WAYPOINTS} normal waypoints (got ${state.waypoints.length})`,
    );
  }
  const altitudeError = checkAltitude(state.globalAltitudeM);
  if (altitudeError !== null) {
    throw new RangeError(`invalid global ${altitudeError}`);
  }
  state.waypoints.forEach((wp, index) => {
    const errors = validateWaypointFields(wp);
    if (errors.length > 0) {
      throw new RangeError(`invalid waypoint ${index + 1}: ${errors.join(", ")}`);
    }
  });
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
 * Seed planner state from an imported mission ONLY when the planner can
 * represent it losslessly as `takeoff → waypoint… (0..98) → rtl`:
 * - items[0] is the single `takeoff` (its altitude becomes globalAltitudeM);
 * - items[last] is the terminal `rtl` (RTL itself has no location; the route
 *   returns to home);
 * - every middle item is a `waypoint` (at most 98 of them).
 *
 * `land` items, extra `takeoff` items, a missing/misplaced `rtl`, or > 98
 * waypoints are rejected with explicit reasons and produce no state, so the
 * caller can keep the current plan untouched. Callers are expected to run
 * `parseMission`/`validateMission` first; field guards run here too.
 */
export function createPlannerStateFromMission(
  mission: MissionV1,
  home: PlannerHome,
): PlannerImportResult {
  const errors: string[] = [];
  const homeError = checkLatLon(home.latDeg, home.lonDeg);
  if (homeError !== null) {
    errors.push(`home: ${homeError}`);
  }

  const items = mission.items;
  if (items.length === 0) {
    errors.push("mission has no items");
    return { ok: false, errors };
  }

  const first = items[0];
  if (first === undefined || first.type !== "takeoff") {
    errors.push("first item must be 'takeoff'");
  }
  const last = items[items.length - 1];
  if (last === undefined || last.type !== "rtl") {
    errors.push(
      "last item must be terminal 'rtl' (land or open-ended plans cannot be represented losslessly)",
    );
  }

  const globalAltitudeM =
    first !== undefined && first.type === "takeoff"
      ? first.altitude_m
      : DEFAULT_GLOBAL_ALTITUDE_M;
  const altError = checkAltitude(globalAltitudeM);
  if (altError !== null) {
    errors.push(`takeoff ${altError}`);
  }

  const waypoints: PlannerWaypoint[] = [];
  for (let index = 1; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined) {
      continue;
    }
    if (item.type === "rtl" && index === items.length - 1) {
      continue;
    }
    if (item.type === "land") {
      errors.push(
        `items[${index}] 'land' is not supported by the planner and cannot be imported losslessly`,
      );
      continue;
    }
    if (item.type !== "waypoint") {
      errors.push(
        `items[${index}] '${item.type}' between takeoff and terminal rtl cannot be imported losslessly`,
      );
      continue;
    }
    const wpErrors = validateWaypointFields({
      latDeg: item.lat_deg,
      lonDeg: item.lon_deg,
      altitudeM: item.altitude_m,
      holdS: item.hold_s ?? 0,
      acceptRadiusM: item.accept_radius_m ?? 0,
    });
    if (wpErrors.length > 0) {
      errors.push(`items[${index}]: ${wpErrors.join(", ")}`);
      continue;
    }
    waypoints.push({
      id: makeWaypointId(),
      latDeg: item.lat_deg,
      lonDeg: item.lon_deg,
      altitudeM: item.altitude_m,
      holdS: item.hold_s ?? 0,
      acceptRadiusM: item.accept_radius_m ?? 0,
    });
  }

  if (waypoints.length > MAX_PLANNER_WAYPOINTS) {
    errors.push(
      `mission has ${waypoints.length} normal waypoints; planner supports at most ${MAX_PLANNER_WAYPOINTS}`,
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    state: {
      home: { latDeg: home.latDeg, lonDeg: home.lonDeg },
      vehiclePosition: { latDeg: home.latDeg, lonDeg: home.lonDeg },
      globalAltitudeM,
      waypoints,
    },
  };
}

/** Initial mock-planner state (Canberra SITL-ish area, no waypoints). */
export function initialPlannerState(): PlannerState {
  const home: PlannerHome = { latDeg: -35.363262, lonDeg: 149.165237 };
  return {
    home,
    vehiclePosition: { latDeg: home.latDeg, lonDeg: home.lonDeg },
    globalAltitudeM: DEFAULT_GLOBAL_ALTITUDE_M,
    waypoints: [],
  };
}
