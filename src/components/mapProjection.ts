/** Planner-side SVG mapping helpers: lat/lon ⇄ canvas pixels.

 * Equirectangular approximation around the window center latitude — fine
 * for the kilometre scales a planning POC deals with; not a projection
 * library. Every function guards non-finite inputs, out-of-range lat/lon,
 * non-positive pixel dimensions and non-positive pixelsPerMetre, throwing
 * RangeError instead of returning NaN/Infinity coordinates.
 */
import { checkLatLon } from "../mission/transforms";

export interface MapWindow {
  /** Center of the window (home position or fitted center). */
  centerLatDeg: number;
  centerLonDeg: number;
  /** Pixels per metre of ground distance (> 0). */
  pixelsPerMetre: number;
}

const METRES_PER_DEG_LAT = 110_574;
const METRES_PER_DEG_LON_AT_EQUATOR = 111_320;

function assertFinitePositive(name: string, value: number): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite number > 0 (got ${String(value)})`);
  }
}

function assertFiniteNonNegative(name: string, value: number): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number >= 0 (got ${String(value)})`);
  }
}

function assertValidWindow(window: MapWindow): void {
  const centerError = checkLatLon(window.centerLatDeg, window.centerLonDeg);
  if (centerError !== null) {
    throw new RangeError(`window center: ${centerError}`);
  }
  assertFinitePositive("pixelsPerMetre", window.pixelsPerMetre);
  assertFinitePositive(
    "metresPerDegreeLongitude",
    metresPerDegLonAt(window.centerLatDeg),
  );
}

function metresPerDegLonAt(latDeg: number): number {
  // Longitude distance tends to zero at the poles; keep a tiny positive floor
  // so valid ±90° coordinates remain finite and can be fitted safely.
  return Math.max(
    1e-3,
    METRES_PER_DEG_LON_AT_EQUATOR * Math.cos((latDeg * Math.PI) / 180),
  );
}

export function latLonToPixels(
  latDeg: number,
  lonDeg: number,
  window: MapWindow,
  widthPx: number,
  heightPx: number,
): { x: number; y: number } {
  const pointError = checkLatLon(latDeg, lonDeg);
  if (pointError !== null) {
    throw new RangeError(pointError);
  }
  assertValidWindow(window);
  assertFinitePositive("widthPx", widthPx);
  assertFinitePositive("heightPx", heightPx);
  const metresPerDegLon = metresPerDegLonAt(window.centerLatDeg);
  const dxMetres = (lonDeg - window.centerLonDeg) * metresPerDegLon;
  const dyMetres = (latDeg - window.centerLatDeg) * METRES_PER_DEG_LAT;
  const x = widthPx / 2 + dxMetres * window.pixelsPerMetre;
  const y = heightPx / 2 - dyMetres * window.pixelsPerMetre;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError("projected pixel coordinates are not finite");
  }
  return { x, y };
}

export function pixelsToLatLon(
  xPx: number,
  yPx: number,
  window: MapWindow,
  widthPx: number,
  heightPx: number,
): { latDeg: number; lonDeg: number } {
  if (typeof xPx !== "number" || !Number.isFinite(xPx)) {
    throw new RangeError(`xPx must be finite (got ${String(xPx)})`);
  }
  if (typeof yPx !== "number" || !Number.isFinite(yPx)) {
    throw new RangeError(`yPx must be finite (got ${String(yPx)})`);
  }
  assertValidWindow(window);
  assertFinitePositive("widthPx", widthPx);
  assertFinitePositive("heightPx", heightPx);
  const metresPerDegLon = metresPerDegLonAt(window.centerLatDeg);
  const dxMetres = (xPx - widthPx / 2) / window.pixelsPerMetre;
  const dyMetres = (heightPx / 2 - yPx) / window.pixelsPerMetre;
  const latDeg = window.centerLatDeg + dyMetres / METRES_PER_DEG_LAT;
  const lonDeg = window.centerLonDeg + dxMetres / metresPerDegLon;
  const resultError = checkLatLon(latDeg, lonDeg);
  if (resultError !== null) {
    throw new RangeError(`unprojected position out of range: ${resultError}`);
  }
  return { latDeg, lonDeg };
}

/**
 * Compute a window that fits all given positions inside width×height with
 * `paddingPx` margin on every side. Falls back to `fallbackPixelsPerMetre`
 * for degenerate single-point spans; always returns finite center and a
 * positive scale.
 */
export function fitWindowToPositions(
  positions: readonly { latDeg: number; lonDeg: number }[],
  widthPx: number,
  heightPx: number,
  fallbackPixelsPerMetre: number,
  paddingPx = 48,
): MapWindow {
  assertFinitePositive("widthPx", widthPx);
  assertFinitePositive("heightPx", heightPx);
  assertFiniteNonNegative("paddingPx", paddingPx);
  if (positions.length === 0) {
    assertFinitePositive("fallbackPixelsPerMetre", fallbackPixelsPerMetre);
    return { centerLatDeg: 0, centerLonDeg: 0, pixelsPerMetre: fallbackPixelsPerMetre };
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const pos of positions) {
    const error = checkLatLon(pos.latDeg, pos.lonDeg);
    if (error !== null) {
      throw new RangeError(error);
    }
    minLat = Math.min(minLat, pos.latDeg);
    maxLat = Math.max(maxLat, pos.latDeg);
    minLon = Math.min(minLon, pos.lonDeg);
    maxLon = Math.max(maxLon, pos.lonDeg);
  }
  const centerLatDeg = (minLat + maxLat) / 2;
  const centerLonDeg = (minLon + maxLon) / 2;
  const spanYM = (maxLat - minLat) * METRES_PER_DEG_LAT;
  const spanXM = (maxLon - minLon) * Math.abs(metresPerDegLonAt(centerLatDeg));
  const availW = Math.max(16, widthPx - 2 * paddingPx);
  const availH = Math.max(16, heightPx - 2 * paddingPx);
  assertFinitePositive("fallbackPixelsPerMetre", fallbackPixelsPerMetre);
  const scaleX = spanXM > 1 ? availW / spanXM : Infinity;
  const scaleY = spanYM > 1 ? availH / spanYM : Infinity;
  const rawScale = Math.min(scaleX, scaleY);
  const pixelsPerMetre = Number.isFinite(rawScale)
    ? Math.min(20, Math.max(0.0005, rawScale))
    : fallbackPixelsPerMetre;
  const window: MapWindow = { centerLatDeg, centerLonDeg, pixelsPerMetre };
  assertValidWindow(window);
  return window;
}
