/** Planner state management (pure React state, no external store). */
import { useCallback, useState } from "react";

import {
  MAX_PLANNER_WAYPOINTS,
  initialPlannerState,
  isValidPlannerAltitude,
  isValidPlannerLatitude,
  isValidPlannerLongitude,
  isValidPlannerNonNegative,
  makeWaypoint,
  type PlannerHome,
  type PlannerState,
  type PlannerWaypoint,
} from "../mission/transforms";
import { DEFAULT_MOCK_TOGGLES, type MockVehicleToggles } from "../vehicle/mockVehicle";

export interface UsePlannerResult {
  planner: PlannerState;
  selectedWaypointId: string | null;
  mockToggles: MockVehicleToggles;
  addWaypointAt(latDeg: number, lonDeg: number): void;
  selectWaypoint(id: string | null): void;
  deleteWaypoint(id: string): void;
  moveWaypoint(id: string, direction: "up" | "down"): void;
  updateWaypoint(id: string, patch: Partial<Omit<PlannerWaypoint, "id">>): void;
  setGlobalAltitude(altitudeM: number): void;
  setMockToggles(toggles: MockVehicleToggles): void;
  setHome(home: PlannerHome): void;
  /** Wholesale waypoint replacement (import flow). */
  replaceWaypoints(waypoints: PlannerWaypoint[]): void;
  addAreaPoint(latDeg: number, lonDeg: number): void;
  clearArea(): void;
}

function applyWaypointPatch(
  waypoint: PlannerWaypoint,
  patch: Partial<Omit<PlannerWaypoint, "id">>,
): PlannerWaypoint {
  const next: PlannerWaypoint = { ...waypoint };
  if (
    patch.latDeg !== undefined &&
    isValidPlannerLatitude(patch.latDeg)
  ) {
    next.latDeg = patch.latDeg;
  }
  if (
    patch.lonDeg !== undefined &&
    isValidPlannerLongitude(patch.lonDeg)
  ) {
    next.lonDeg = patch.lonDeg;
  }
  if (
    patch.altitudeM !== undefined &&
    isValidPlannerAltitude(patch.altitudeM)
  ) {
    next.altitudeM = patch.altitudeM;
  }
  if (patch.holdS !== undefined && isValidPlannerNonNegative(patch.holdS)) {
    next.holdS = patch.holdS;
  }
  if (
    patch.acceptRadiusM !== undefined &&
    isValidPlannerNonNegative(patch.acceptRadiusM)
  ) {
    next.acceptRadiusM = patch.acceptRadiusM;
  }
  return next;
}

/**
 * Waypoint ids are UUIDs generated once and kept stable across edits. The
 * planner keeps insertion order and always plans `takeoff → waypoints → rtl`.
 * UI mutations are validated so the planner cannot enter a Mission JSON v1
 * invalid state (including the 100-item schema limit).
 */
export function usePlanner(): UsePlannerResult {
  const [planner, setPlanner] = useState<PlannerState>(initialPlannerState);
  const [selectedWaypointId, setSelectedWaypointId] = useState<string | null>(null);
  const [mockToggles, setMockToggles] = useState<MockVehicleToggles>(DEFAULT_MOCK_TOGGLES);

  const addWaypointAt = useCallback((latDeg: number, lonDeg: number) => {
    if (
      !isValidPlannerLatitude(latDeg) ||
      !isValidPlannerLongitude(lonDeg)
    ) {
      return;
    }
    setPlanner((current) => {
      if (current.waypoints.length >= MAX_PLANNER_WAYPOINTS) {
        return current;
      }
      return {
        ...current,
        waypoints: [...current.waypoints, makeWaypoint(current, latDeg, lonDeg)],
      };
    });
  }, []);

  const selectWaypoint = useCallback((id: string | null) => {
    setSelectedWaypointId(id);
  }, []);

  const deleteWaypoint = useCallback((id: string) => {
    setPlanner((current) => {
      if (!current.waypoints.some((wp) => wp.id === id)) {
        return current;
      }
      return {
        ...current,
        waypoints: current.waypoints.filter((wp) => wp.id !== id),
      };
    });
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
    (id: string, patch: Partial<Omit<PlannerWaypoint, "id">>) => {
      setPlanner((current) => ({
        ...current,
        waypoints: current.waypoints.map((wp) =>
          wp.id === id ? applyWaypointPatch(wp, patch) : wp,
        ),
      }));
    },
    [],
  );

  const setGlobalAltitude = useCallback((altitudeM: number) => {
    if (!isValidPlannerAltitude(altitudeM)) {
      return;
    }
    setPlanner((current) => ({
      ...current,
      globalAltitudeM: altitudeM,
      // Global altitude applies to takeoff (derived from globalAltitudeM)
      // and every waypoint. Imported land items are not represented in the
      // planner state (v0), so nothing else is touched.
      waypoints: current.waypoints.map((wp) => ({
        ...wp,
        altitudeM,
      })),
    }));
  }, []);

  const setHome = useCallback((home: PlannerHome) => {
    if (
      !isValidPlannerLatitude(home.latDeg) ||
      !isValidPlannerLongitude(home.lonDeg)
    ) {
      return;
    }
    setPlanner((current) => ({
      ...current,
      home,
      vehiclePosition: home,
    }));
  }, []);

  const replaceWaypoints = useCallback((waypoints: PlannerWaypoint[]) => {
    setPlanner((current) => ({ ...current, waypoints }));
    setSelectedWaypointId(null);
  }, []);

  const addAreaPoint = useCallback((latDeg: number, lonDeg: number) => {
    if (
      !isValidPlannerLatitude(latDeg) ||
      !isValidPlannerLongitude(lonDeg)
    ) {
      return;
    }
    setPlanner((current) => ({
      ...current,
      planningArea: [
        ...(current.planningArea ?? []),
        { latDeg, lonDeg },
      ],
    }));
  }, []);

  const clearArea = useCallback(() => {
    setPlanner((current) => ({ ...current, planningArea: [] }));
  }, []);

  return {
    planner,
    selectedWaypointId,
    mockToggles,
    addWaypointAt,
    selectWaypoint,
    deleteWaypoint,
    moveWaypoint,
    updateWaypoint,
    setGlobalAltitude,
    setMockToggles,
    setHome,
    replaceWaypoints,
    addAreaPoint,
    clearArea,
  };
}
