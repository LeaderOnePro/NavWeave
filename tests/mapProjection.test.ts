import { describe, expect, it } from "vitest";

import {
  fitWindowToPositions,
  latLonToPixels,
  pixelsToLatLon,
  type MapWindow,
} from "../src/components/mapProjection";

const WINDOW: MapWindow = {
  centerLatDeg: -35.363262,
  centerLonDeg: 149.165237,
  pixelsPerMetre: 1.2,
};

describe("mapProjection", () => {
  it("round-trips lat/lon through pixels with finite results", () => {
    const point = { latDeg: -35.362, lonDeg: 149.1665 };
    const px = latLonToPixels(point.latDeg, point.lonDeg, WINDOW, 480, 480);
    expect(Number.isFinite(px.x)).toBe(true);
    expect(Number.isFinite(px.y)).toBe(true);
    const back = pixelsToLatLon(px.x, px.y, WINDOW, 480, 480);
    expect(back.latDeg).toBeCloseTo(point.latDeg, 9);
    expect(back.lonDeg).toBeCloseTo(point.lonDeg, 9);
  });

  it("maps window center to canvas center and places north above center", () => {
    const center = latLonToPixels(WINDOW.centerLatDeg, WINDOW.centerLonDeg, WINDOW, 480, 480);
    expect(center).toEqual({ x: 240, y: 240 });
    const north = latLonToPixels(WINDOW.centerLatDeg + 0.001, WINDOW.centerLonDeg, WINDOW, 480, 480);
    expect(north.y).toBeLessThan(center.y);
    expect(north.x).toBeCloseTo(center.x, 6);
  });

  it("rejects non-finite or out-of-range coordinates", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(() => latLonToPixels(bad, 149.16, WINDOW, 480, 480)).toThrow(RangeError);
      expect(() => latLonToPixels(-35.36, bad, WINDOW, 480, 480)).toThrow(RangeError);
    }
    for (const badLat of [91, -91]) {
      expect(() => latLonToPixels(badLat, 149.16, WINDOW, 480, 480)).toThrow(RangeError);
    }
    for (const badLon of [181, -181]) {
      expect(() => latLonToPixels(-35.36, badLon, WINDOW, 480, 480)).toThrow(RangeError);
    }
    for (const badPx of [Number.NaN, Infinity, -Infinity]) {
      expect(() => pixelsToLatLon(badPx, 240, WINDOW, 480, 480)).toThrow(RangeError);
      expect(() => pixelsToLatLon(240, badPx, WINDOW, 480, 480)).toThrow(RangeError);
    }
    // Pixel positions that unproject outside latitude/longitude bounds throw.
    expect(() => pixelsToLatLon(0, -1e15, WINDOW, 480, 480)).toThrow(RangeError);
  });

  it("rejects invalid window scale, dimensions and non-finite window centers", () => {
    expect(() => latLonToPixels(-35.36, 149.16, { ...WINDOW, pixelsPerMetre: 0 }, 480, 480)).toThrow(RangeError);
    expect(() => latLonToPixels(-35.36, 149.16, { ...WINDOW, pixelsPerMetre: -1 }, 480, 480)).toThrow(RangeError);
    expect(() => latLonToPixels(-35.36, 149.16, { ...WINDOW, pixelsPerMetre: Number.NaN }, 480, 480)).toThrow(RangeError);
    expect(() => latLonToPixels(-35.36, 149.16, { ...WINDOW, centerLatDeg: Number.NaN }, 480, 480)).toThrow(RangeError);
    expect(() => latLonToPixels(-35.36, 149.16, WINDOW, 0, 480)).toThrow(RangeError);
    expect(() => latLonToPixels(-35.36, 149.16, WINDOW, 480, Infinity)).toThrow(RangeError);
    expect(() => pixelsToLatLon(240, 240, { ...WINDOW, pixelsPerMetre: 0 }, 480, 480)).toThrow(RangeError);
  });

  it("rejects invalid fit viewport dimensions and padding", () => {
    expect(() => fitWindowToPositions([], 0, 480, 1.2)).toThrow(RangeError);
    expect(() => fitWindowToPositions([], 480, Infinity, 1.2)).toThrow(RangeError);
    expect(() => fitWindowToPositions([], 480, 480, 1.2, Number.NaN)).toThrow(RangeError);
    expect(() => fitWindowToPositions([], 480, 480, 1.2, -1)).toThrow(RangeError);
  });

  it("fits a set of positions inside the viewport with finite center and scale", () => {
    const window = fitWindowToPositions(
      [
        { latDeg: -35.363262, lonDeg: 149.165237 },
        { latDeg: -35.36, lonDeg: 149.17 },
      ],
      480,
      480,
      1.2,
    );
    expect(window.centerLatDeg).toBeCloseTo(-35.361631, 6);
    expect(window.centerLonDeg).toBeCloseTo(149.1676185, 6);
    expect(window.pixelsPerMetre).toBeGreaterThan(0);
    for (const pos of [
      { latDeg: -35.363262, lonDeg: 149.165237 },
      { latDeg: -35.36, lonDeg: 149.17 },
    ]) {
      const px = latLonToPixels(pos.latDeg, pos.lonDeg, window, 480, 480);
      expect(px.x).toBeGreaterThan(0);
      expect(px.x).toBeLessThan(480);
      expect(px.y).toBeGreaterThan(0);
      expect(px.y).toBeLessThan(480);
    }
  });

  it("handles single-point fit without producing zero or non-finite scale", () => {
    const window = fitWindowToPositions(
      [{ latDeg: -35.363262, lonDeg: 149.165237 }],
      480,
      480,
      1.2,
    );
    expect(Number.isFinite(window.pixelsPerMetre)).toBe(true);
    expect(window.pixelsPerMetre).toBeGreaterThan(0);
  });

  it("fits valid positions at either exact pole without a singular projection", () => {
    for (const latDeg of [-90, 90]) {
      const window = fitWindowToPositions(
        [{ latDeg, lonDeg: 30 }, { latDeg, lonDeg: 60 }],
        480,
        480,
        1.2,
      );
      expect(window.centerLatDeg).toBe(latDeg);
      const px = latLonToPixels(latDeg, 60, window, 480, 480);
      expect(Number.isFinite(px.x)).toBe(true);
      expect(Number.isFinite(px.y)).toBe(true);
    }
  });
});
