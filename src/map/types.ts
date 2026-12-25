/**
 * Shared, Leaflet-free map planning types.
 *
 * The offline canvas is the primary planning surface. Leaflet is an optional
 * adapter behind `PlanningMap`; none of the mission/bridge libraries import
 * map SDKs.
 */

export interface GeoPoint {
  latDeg: number;
  lonDeg: number;
}

export type MapMode = "offline" | "tiles";

export type ReferenceOriginSource = "local-home" | "mock-home" | "fixed-origin";

export interface ReferenceOrigin {
  point: GeoPoint;
  source: ReferenceOriginSource;
  /** Human-readable label rendered on the map. */
  label: string;
}

export interface MapCursorPosition {
  latDeg: number;
  lonDeg: number;
}

/** Planner waypoint shape consumed by map components (structural subset). */
export interface MapWaypoint extends GeoPoint {
  readonly id: string;
  readonly altitudeM: number;
}
