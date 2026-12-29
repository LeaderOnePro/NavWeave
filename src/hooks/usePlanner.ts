/** Planner state management (pure React state, no external store).
 *
 * Every mutation goes through the planner input guards:
 * - finite numbers only; latitude [-90, 90], longitude [-180, 180];
 * - altitude > 0; hold_s >= 0; accept_radius_m >= 0;
 * - at most MAX_PLANNER_WAYPOINTS (98) normal waypoints;
 * - global altitude syncs takeoff + all normal waypoints (never RTL);
 * - imports apply atomically and never touch state on failure.
 */
import { useCallback, useRef, useState } from "react";

import {
  checkAltitude,
  checkLatLon,
  initialPlannerState,
  MAX_PLANNER_WAYPOINTS,
  makeWaypoint,
  validateWaypointFields,
  type PlannerHome,
  type PlannerState,
  type PlannerWaypoint,
} from "../mission/transforms";
import { DEFAULT_MOCK_TOGGLES, type MockVehicleToggles } from "../vehicle/mockVehicle";

export interface UsePlannerResult {
  planner: PlannerState;
  selectedWaypointId: string | null;
  mockToggles: MockVehicleToggles;
  /** Non-null when the latest planner input/add/import was rejected. */
  plannerError: string | null;
  clearPlannerError(): void;
  addWaypointAt(latDeg: number, lonDeg: number): boolean;
  selectWaypoint(id: string | null): void;
  deleteWaypoint(id: string): void;
  moveWaypoint(id: string, direction: "up" | "down"): void;
  updateWaypoint(
    id: string,
    patch: Partial<Omit<PlannerWaypoint, "id">>,
  ): boolean;
  setGlobalAltitude(altitudeM: number): boolean;
  setMockToggles(toggles: MockVehicleToggles): void;
  setHome(home: PlannerHome): boolean;
  /** Atomic import replacement; leaves planner state untouched on failure. */
  applyImportedPlan(next: PlannerState): boolean;
}

function validateFullPlannerState(state: PlannerState): string[] {
  const errors: string[] = [];
  const homeError = checkLatLon(state.home.latDeg, state.home.lonDeg);
  if (homeError !== null) errors.push(`home: ${homeError}`);
  const altError = checkAltitude(state.globalAltitudeM);
  if (altError !== null) errors.push(`global ${altError}`);
  if (state.waypoints.length > MAX_PLANNER_WAYPOINTS) {
    errors.push(
      `at most ${MAX_PLANNER_WAYPOINTS} normal waypoints are supported (got ${state.waypoints.length})`,
    );
  }
  state.waypoints.forEach((wp, index) => {
    const wpErrors = validateWaypointFields(wp);
    if (wpErrors.length > 0) {
      errors.push(`waypoint ${index + 1}: ${wpErrors.join(", ")}`);
    }
  });
  return errors;
}

export function usePlanner(): UsePlannerResult {
  const [planner, setPlanner] = useState<PlannerState>(initialPlannerState);
  const [selectedWaypointId, setSelectedWaypointId] = useState<string | null>(null);
  const [plannerError, setPlannerError] = useState<string | null>(null);
  const [mockToggles, setMockToggles] = useState<MockVehicleToggles>(DEFAULT_MOCK_TOGGLES);

  // Mirror latest committed state for synchronous guard checks inside
  // event handlers without performing side effects in state updaters.
  const plannerRef = useRef(planner);
  plannerRef.current = planner;

  const clearPlannerError = useCallback(() => {
    setPlannerError(null);
  }, []);

  const addWaypointAt = useCallback((latDeg: number, lonDeg: number): boolean => {
    const current = plannerRef.current;
    if (current.waypoints.length >= MAX_PLANNER_WAYPOINTS) {
      setPlannerError(
        `rejected: waypoint limit reached — at most ${MAX_PLANNER_WAYPOINTS} normal waypoints are allowed (the ${MAX_PLANNER_WAYPOINTS + 1}th normal waypoint is refused; takeoff + ${MAX_PLANNER_WAYPOINTS} waypoints + rtl = 100 items)`,
      );
      return false;
    }
    const coordError = checkLatLon(latDeg, lonDeg);
    const altError = checkAltitude(current.globalAltitudeM);
    if (coordError !== null || altError !== null) {
      setPlannerError(
        `rejected waypoint: ${[coordError, altError].filter(Boolean).join("; ")}`,
      );
      return false;
    }
    const waypoint = makeWaypoint(current, latDeg, lonDeg);
    setPlanner((prev) =>
      prev.waypoints.length >= MAX_PLANNER_WAYPOINTS
        ? prev
        : { ...prev, waypoints: [...prev.waypoints, waypoint] },
    );
    setPlannerError(null);
    return true;
  }, []);

  const selectWaypoint = useCallback((id: string | null) => {
    setSelectedWaypointId(id);
  }, []);

  const deleteWaypoint = useCallback((id: string) => {
    setPlanner((current) => ({
      ...current,
      waypoints: current.waypoints.filter((wp) => wp.id !== id),
    }));
    setSelectedWaypointId((current) => (current === id ? null : current));
  }, []);

  const moveWaypoint = useCallback((id: string, direction: "up" | "down") => {
    setPlanner((current) => {
      const index = current.waypoints.findIndex((wp) => wp.id === id);
      const target = direction === "up" ? index - 1 : index + 1;
      if (index < 0 || target < 0 || target >= current.waypoints.length) {
        return current;
      }
      const waypoints = [...current.waypoints];
      const [moved] = waypoints.splice(index, 1);
      if (moved === undefined) {
        return current;
      }
      waypoints.splice(target, 0, moved);
      return { ...current, waypoints };
    });
  }, []);

  const updateWaypoint = useCallback(
    (id: string, patch: Partial<Omit<PlannerWaypoint, "id">>): boolean => {
      const current = plannerRef.current;
      const target = current.waypoints.find((wp) => wp.id === id);
      if (target === undefined) {
        return false;
      }
      const merged: PlannerWaypoint = { ...target, ...patch };
      const errors = validateWaypointFields(merged);
      if (errors.length > 0) {
        setPlannerError(`rejected waypoint edit: ${errors.join("; ")}`);
        return false;
      }
      setPlanner((prev) => ({
        ...prev,
        waypoints: prev.waypoints.map((wp) =>
          wp.id === id ? { ...wp, ...patch } : wp,
        ),
      }));
      setPlannerError(null);
      return true;
    },
    [],
  );

  const setGlobalAltitude = useCallback((altitudeM: number): boolean => {
    const altError = checkAltitude(altitudeM);
    if (altError !== null) {
      setPlannerError(`rejected global altitude: ${altError}`);
      return false;
    }
    setPlanner((current) => ({
      ...current,
      globalAltitudeM: altitudeM,
      waypoints: current.waypoints.map((wp) => ({ ...wp, altitudeM })),
    }));
    setPlannerError(null);
    return true;
  }, []);

  const setHome = useCallback((home: PlannerHome): boolean => {
    const error = checkLatLon(home.latDeg, home.lonDeg);
    if (error !== null) {
      setPlannerError(`rejected home position: ${error}`);
      return false;
    }
    setPlanner((current) => ({
      ...current,
      home: { latDeg: home.latDeg, lonDeg: home.lonDeg },
      vehiclePosition: { latDeg: home.latDeg, lonDeg: home.lonDeg },
    }));
    setPlannerError(null);
    return true;
  }, []);

  const applyImportedPlan = useCallback((next: PlannerState): boolean => {
    const errors = validateFullPlannerState(next);
    if (errors.length > 0) {
      setPlannerError(`rejected imported plan: ${errors.join("; ")}`);
      return false;
    }
    setPlanner({
      home: { latDeg: next.home.latDeg, lonDeg: next.home.lonDeg },
      vehiclePosition: {
        latDeg: next.vehiclePosition.latDeg,
        lonDeg: next.vehiclePosition.lonDeg,
      },
      globalAltitudeM: next.globalAltitudeM,
      waypoints: next.waypoints.map((wp) => ({ ...wp })),
    });
    setSelectedWaypointId(null);
    setPlannerError(null);
    return true;
  }, []);

  return {
    planner,
    selectedWaypointId,
    mockToggles,
    plannerError,
    clearPlannerError,
    addWaypointAt,
    selectWaypoint,
    deleteWaypoint,
    moveWaypoint,
    updateWaypoint,
    setGlobalAltitude,
    setMockToggles,
    setHome,
    applyImportedPlan,
  };
}
