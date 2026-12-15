/**
 * Offline canvas viewport: screen ⇄ geographic conversion and reference
 * origin selection.
 *
 * Reference origin priority (never browser geolocation):
 *   1. Local Dry-Run Mode with a Local Host home position → mavctl home
 *   2. Mock Mode → Canberra SITL home
 *   3. No home available → fixed mock origin, clearly labelled
 */
import {
  clampLatitude,
  clampLongitude,
  latLonToLocalMetres,
  localMetresToLatLon,
} from "./geo";
import type { GeoPoint, ReferenceOrigin } from "./types";

export const DEFAULT_MAP_WIDTH_PX = 560;
export const DEFAULT_MAP_HEIGHT_PX = 520;
export const DEFAULT_PIXELS_PER_METRE = 1.2;
export const MIN_MAP_ZOOM = 0.25;
export const MAX_MAP_ZOOM = 8;

export const CANBERRA_SITL_HOME: GeoPoint = {
  latDeg: -35.363262,
  lonDeg: 149.165237,
};

/** Fixed fallback used when Local Mode has no home position yet. */
export const FIXED_MOCK_ORIGIN: GeoPoint = {
  latDeg: -35.363262,
  lonDeg: 149.165237,
};

export interface MapViewport {
  /** Reference origin; the offline canvas is centered on this point. */
  origin: GeoPoint;
  zoom: number;
  basePixelsPerMetre: number;
  widthPx: number;
  heightPx: number;
}

export function effectivePixelsPerMetre(viewport: MapViewport): number {
  return viewport.basePixelsPerMetre * viewport.zoom;
}

export function clampMapZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) {
    return 1;
  }
  return Math.min(MAX_MAP_ZOOM, Math.max(MIN_MAP_ZOOM, zoom));
}

export function latLonToScreen(
  point: GeoPoint,
  viewport: MapViewport,
): { x: number; y: number } {
  const local = latLonToLocalMetres(point, viewport.origin);
  const ppm = effectivePixelsPerMetre(viewport);
  return {
    x: viewport.widthPx / 2 + local.eastM * ppm,
    y: viewport.heightPx / 2 - local.northM * ppm,
  };
}

export function screenToLatLon(
  xPx: number,
  yPx: number,
  viewport: MapViewport,
): GeoPoint {
  const ppm = effectivePixelsPerMetre(viewport);
  const eastM = (xPx - viewport.widthPx / 2) / ppm;
  const northM = (viewport.heightPx / 2 - yPx) / ppm;
  const point = localMetresToLatLon(eastM, northM, viewport.origin);
  return {
    latDeg: clampLatitude(point.latDeg),
    lonDeg: clampLongitude(point.lonDeg),
  };
}

/**
 * Compute a zoom factor that fits all points in the offline viewport with
 * padding. Returns 1 for an empty or degenerate route.
 */
export function computeFitZoom(
  points: readonly GeoPoint[],
  origin: GeoPoint,
  widthPx: number,
  heightPx: number,
  basePixelsPerMetre: number,
  paddingPx = 36,
): number {
  if (points.length === 0) {
    return 1;
  }
  let minEast = Infinity;
  let maxEast = -Infinity;
  let minNorth = Infinity;
  let maxNorth = -Infinity;
  for (const point of points) {
    const local = latLonToLocalMetres(point, origin);
    minEast = Math.min(minEast, local.eastM);
    maxEast = Math.max(maxEast, local.eastM);
    minNorth = Math.min(minNorth, local.northM);
    maxNorth = Math.max(maxNorth, local.northM);
  }
  const spanEast = maxEast - minEast;
  const spanNorth = maxNorth - minNorth;
  const availableWidth = Math.max(1, widthPx - paddingPx * 2);
  const availableHeight = Math.max(1, heightPx - paddingPx * 2);
  if (spanEast < 0.01 && spanNorth < 0.01) {
    return 1;
  }
  const ppmEast = spanEast > 0.01 ? availableWidth / spanEast : Infinity;
  const ppmNorth = spanNorth > 0.01 ? availableHeight / spanNorth : Infinity;
  const targetPpm = Math.min(ppmEast, ppmNorth);
  if (!Number.isFinite(targetPpm) || basePixelsPerMetre <= 0) {
    return 1;
  }
  return clampMapZoom(targetPpm / basePixelsPerMetre);
}

export interface ReferenceOriginInput {
  mode: "mock" | "local";
  homePosition?: GeoPoint | null;
}

export function resolveReferenceOrigin(
  input: ReferenceOriginInput,
): ReferenceOrigin {
  if (
    input.mode === "local" &&
    input.homePosition !== null &&
    input.homePosition !== undefined
  ) {
    return {
      point: input.homePosition,
      source: "local-home",
      label: "Reference origin: mavctl home (Local Host)",
    };
  }
  if (input.mode === "mock") {
    return {
      point: CANBERRA_SITL_HOME,
      source: "mock-home",
      label: "Reference origin: Canberra SITL home (Mock Mode)",
    };
  }
  return {
    point: FIXED_MOCK_ORIGIN,
    source: "fixed-origin",
    label: "Reference origin: fixed mock origin (no home available)",
  };
}
