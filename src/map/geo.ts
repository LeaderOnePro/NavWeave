/**
 * Pure geographic helpers for the planning map.
 *
 * Uses a local equirectangular / ENU-like approximation around a reference
 * origin. That is accurate enough for the kilometre-scale planning POC and
 * keeps the offline canvas deterministic and dependency-free.
 */
import type { GeoPoint } from "./types";

export const METRES_PER_DEG_LAT = 110_574;
export const METRES_PER_DEG_LON_AT_EQUATOR = 111_320;

export interface LocalMetres {
  /** East-positive offset from the reference origin. */
  eastM: number;
  /** North-positive offset from the reference origin. */
  northM: number;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isValidLatitude(value: number): boolean {
  return isFiniteNumber(value) && value >= -90 && value <= 90;
}

export function isValidLongitude(value: number): boolean {
  return isFiniteNumber(value) && value >= -180 && value <= 180;
}

export function isValidGeoPoint(point: GeoPoint): boolean {
  return isValidLatitude(point.latDeg) && isValidLongitude(point.lonDeg);
}

export function clampLatitude(latDeg: number): number {
  if (!Number.isFinite(latDeg)) {
    return 0;
  }
  return Math.min(90, Math.max(-90, latDeg));
}

export function clampLongitude(lonDeg: number): number {
  if (!Number.isFinite(lonDeg)) {
    return 0;
  }
  return Math.min(180, Math.max(-180, lonDeg));
}

/** Convert a `mavctl`-shaped lat/lon pair into a validated GeoPoint. */
export function toGeoPoint(
  value: { lat_deg: number; lon_deg: number } | null | undefined,
): GeoPoint | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (!isValidLatitude(value.lat_deg) || !isValidLongitude(value.lon_deg)) {
    return null;
  }
  return { latDeg: value.lat_deg, lonDeg: value.lon_deg };
}

export function metresPerDegreeLon(latDeg: number): number {
  // Guard against the poles where cos(lat) approaches zero.
  return Math.max(
    1,
    METRES_PER_DEG_LON_AT_EQUATOR * Math.cos((latDeg * Math.PI) / 180),
  );
}

export function latLonToLocalMetres(
  point: GeoPoint,
  origin: GeoPoint,
): LocalMetres {
  const metresPerLon = metresPerDegreeLon(origin.latDeg);
  return {
    eastM: (point.lonDeg - origin.lonDeg) * metresPerLon,
    northM: (point.latDeg - origin.latDeg) * METRES_PER_DEG_LAT,
  };
}

export function localMetresToLatLon(
  eastM: number,
  northM: number,
  origin: GeoPoint,
): GeoPoint {
  const metresPerLon = metresPerDegreeLon(origin.latDeg);
  return {
    latDeg: origin.latDeg + northM / METRES_PER_DEG_LAT,
    lonDeg: origin.lonDeg + eastM / metresPerLon,
  };
}

/** Great-circle distance in metres (for route readouts). */
export function haversineDistanceMeters(a: GeoPoint, b: GeoPoint): number {
  const earthRadiusM = 6_371_000;
  const lat1 = (a.latDeg * Math.PI) / 180;
  const lat2 = (b.latDeg * Math.PI) / 180;
  const dLat = lat2 - lat1;
  const dLon = ((b.lonDeg - a.lonDeg) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * earthRadiusM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatGeoPoint(point: GeoPoint, digits = 6): string {
  return `${point.latDeg.toFixed(digits)}, ${point.lonDeg.toFixed(digits)}`;
}

export function formatDistanceMeters(distanceM: number): string {
  if (!Number.isFinite(distanceM)) {
    return "n/a";
  }
  if (distanceM >= 1000) {
    return `${(distanceM / 1000).toFixed(2)} km`;
  }
  return `${distanceM.toFixed(0)} m`;
}
