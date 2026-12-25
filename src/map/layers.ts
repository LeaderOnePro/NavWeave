/**
 * Pure layer builders shared by the offline canvas and the Leaflet adapter.
 * These functions only read planner/vehicle state; they never call mavctl.
 */
import type { GeoPoint } from "./types";

export type MapMarkerKind = "home" | "vehicle" | "waypoint";

export interface MapWaypointInput {
  readonly id: string;
  readonly latDeg: number;
  readonly lonDeg: number;
}

export interface MapMarker {
  id: string;
  kind: MapMarkerKind;
  position: GeoPoint;
  label: string;
  /** 1-based waypoint sequence number; absent for home/vehicle. */
  index?: number;
  selected?: boolean;
}

export interface MapRoute {
  points: GeoPoint[];
  /** True when the route returns to home (RTL preview). */
  closed: boolean;
}

export interface PlanningLayers {
  homeMarker: MapMarker;
  vehicleMarker: MapMarker | null;
  waypointMarkers: MapMarker[];
  route: MapRoute;
}

/**
 * Route preview for the derived mission: home → waypoints → home (RTL).
 * With no waypoints there is no route segment to preview.
 */
export function buildRoutePoints(
  home: GeoPoint,
  waypoints: readonly MapWaypointInput[],
): GeoPoint[] {
  if (waypoints.length === 0) {
    return [];
  }
  const points: GeoPoint[] = [
    { latDeg: home.latDeg, lonDeg: home.lonDeg },
    ...waypoints.map((wp) => ({ latDeg: wp.latDeg, lonDeg: wp.lonDeg })),
    { latDeg: home.latDeg, lonDeg: home.lonDeg },
  ];
  return points;
}

export interface BuildLayersInput {
  home: GeoPoint;
  vehiclePosition: GeoPoint | null;
  waypoints: readonly MapWaypointInput[];
  selectedWaypointId: string | null;
}

export function buildMapLayers(input: BuildLayersInput): PlanningLayers {
  const homeMarker: MapMarker = {
    id: "home",
    kind: "home",
    position: { latDeg: input.home.latDeg, lonDeg: input.home.lonDeg },
    label: "home",
  };
  const vehicleMarker: MapMarker | null =
    input.vehiclePosition === null
      ? null
      : {
          id: "vehicle",
          kind: "vehicle",
          position: {
            latDeg: input.vehiclePosition.latDeg,
            lonDeg: input.vehiclePosition.lonDeg,
          },
          label: "current vehicle",
        };
  const waypointMarkers: MapMarker[] = input.waypoints.map((wp, index) => ({
    id: wp.id,
    kind: "waypoint",
    position: { latDeg: wp.latDeg, lonDeg: wp.lonDeg },
    label: `waypoint ${index + 1}`,
    index: index + 1,
    selected: wp.id === input.selectedWaypointId,
  }));
  const routePoints = buildRoutePoints(input.home, input.waypoints);
  return {
    homeMarker,
    vehicleMarker,
    waypointMarkers,
    route: {
      points: routePoints,
      closed: routePoints.length > 1,
    },
  };
}

/** Compute the total route length in metres (home → waypoints → home). */
export function routeLengthMeters(route: MapRoute): number {
  let total = 0;
  for (let index = 1; index < route.points.length; index += 1) {
    const previous = route.points[index - 1];
    const current = route.points[index];
    if (previous === undefined || current === undefined) {
      continue;
    }
    const dLat = (current.latDeg - previous.latDeg) * 110_574;
    const dLon =
      (current.lonDeg - previous.lonDeg) *
      111_320 *
      Math.cos((previous.latDeg * Math.PI) / 180);
    total += Math.sqrt(dLat * dLat + dLon * dLon);
  }
  return total;
}
