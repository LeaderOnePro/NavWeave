// @vitest-environment node
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import {
  clampLatitude,
  clampLongitude,
  formatGeoPoint,
  haversineDistanceMeters,
  isValidGeoPoint,
  latLonToLocalMetres,
  localMetresToLatLon,
  toGeoPoint,
} from "../src/map/geo";
import {
  buildMapLayers,
  buildRoutePoints,
  routeLengthMeters,
} from "../src/map/layers";
import {
  DEFAULT_MAP_MODE,
  ONLINE_TILES_WARNING,
  OSM_TILE_URL,
  isOnlineTileMode,
  resolveTilePolicy,
} from "../src/map/tilePolicy";
import type { GeoPoint } from "../src/map/types";
import {
  CANBERRA_SITL_HOME,
  FIXED_MOCK_ORIGIN,
  computeFitZoom,
  latLonToScreen,
  resolveReferenceOrigin,
  screenToLatLon,
  type MapViewport,
} from "../src/map/viewport";

const HOME: GeoPoint = { latDeg: -35.363262, lonDeg: 149.165237 };

function approxPoint(actual: GeoPoint, expected: GeoPoint): void {
  expect(actual.latDeg).toBeCloseTo(expected.latDeg, 6);
  expect(actual.lonDeg).toBeCloseTo(expected.lonDeg, 6);
}

describe("map geo conversions", () => {
  it("roundtrips local metres around the reference origin", () => {
    const point: GeoPoint = { latDeg: -35.362, lonDeg: 149.1665 };
    const local = latLonToLocalMetres(point, HOME);
    expect(local.northM).toBeGreaterThan(0);
    expect(local.eastM).toBeGreaterThan(0);
    approxPoint(localMetresToLatLon(local.eastM, local.northM, HOME), point);
  });

  it("roundtrips screen pixels deterministically", () => {
    const viewport: MapViewport = {
      origin: HOME,
      zoom: 1,
      basePixelsPerMetre: 1.2,
      widthPx: 560,
      heightPx: 520,
    };
    const center = latLonToScreen(HOME, viewport);
    expect(center).toEqual({ x: 280, y: 260 });

    const point: GeoPoint = { latDeg: -35.3628, lonDeg: 149.166 };
    const screen = latLonToScreen(point, viewport);
    // North is up, east is right.
    expect(screen.y).toBeLessThan(center.y);
    expect(screen.x).toBeGreaterThan(center.x);
    approxPoint(screenToLatLon(screen.x, screen.y, viewport), point);

    // Repeated conversion is deterministic.
    expect(latLonToScreen(point, viewport)).toEqual(screen);
  });

  it("clamps out-of-range coordinates and validates points", () => {
    expect(clampLatitude(91)).toBe(90);
    expect(clampLatitude(-91)).toBe(-90);
    expect(clampLongitude(181)).toBe(180);
    expect(clampLongitude(-181)).toBe(-180);
    expect(isValidGeoPoint({ latDeg: 0, lonDeg: 0 })).toBe(true);
    expect(isValidGeoPoint({ latDeg: 91, lonDeg: 0 })).toBe(false);
    expect(toGeoPoint({ lat_deg: -35.3, lon_deg: 149.1 })).toEqual({
      latDeg: -35.3,
      lonDeg: 149.1,
    });
    expect(toGeoPoint({ lat_deg: Number.NaN, lon_deg: 149.1 })).toBeNull();
    expect(formatGeoPoint(HOME)).toBe("-35.363262, 149.165237");
  });

  it("computes great-circle distance between points", () => {
    expect(haversineDistanceMeters(HOME, HOME)).toBe(0);
    const nearby: GeoPoint = { latDeg: HOME.latDeg + 0.001, lonDeg: HOME.lonDeg };
    expect(haversineDistanceMeters(HOME, nearby)).toBeGreaterThan(100);
    expect(haversineDistanceMeters(HOME, nearby)).toBeLessThan(120);
  });
});

describe("map viewport and reference origin", () => {
  it("computes a fitting zoom and clamps it", () => {
    const zoom = computeFitZoom(
      [HOME, { latDeg: HOME.latDeg + 0.01, lonDeg: HOME.lonDeg + 0.01 }],
      HOME,
      560,
      520,
      1.2,
    );
    expect(zoom).toBeGreaterThan(0.25);
    expect(zoom).toBeLessThan(8);
    expect(computeFitZoom([], HOME, 560, 520, 1.2)).toBe(1);
    expect(computeFitZoom([HOME], HOME, 560, 520, 1.2)).toBe(1);
  });

  it("selects the Local Host home first in Local mode", () => {
    const localHome: GeoPoint = { latDeg: 47.397742, lonDeg: 8.545594 };
    const origin = resolveReferenceOrigin({
      mode: "local",
      homePosition: localHome,
    });
    expect(origin.source).toBe("local-home");
    expect(origin.point).toEqual(localHome);
    expect(origin.label).toContain("mavctl home");
  });

  it("falls back to the labelled fixed origin in Local mode without home", () => {
    const origin = resolveReferenceOrigin({
      mode: "local",
      homePosition: null,
    });
    expect(origin.source).toBe("fixed-origin");
    expect(origin.point).toEqual(FIXED_MOCK_ORIGIN);
    expect(origin.label).toContain("fixed mock origin");
    expect(origin.label).toContain("no home available");
  });

  it("uses the Canberra SITL home in Mock mode", () => {
    const origin = resolveReferenceOrigin({ mode: "mock" });
    expect(origin.source).toBe("mock-home");
    expect(origin.point).toEqual(CANBERRA_SITL_HOME);
    expect(origin.label).toContain("Canberra SITL home");
  });
});

describe("map tile policy", () => {
  it("defaults to offline with no remote tile URL", () => {
    expect(DEFAULT_MAP_MODE).toBe("offline");
    const policy = resolveTilePolicy("offline");
    expect(policy.url).toBeNull();
    expect(policy.attribution).toBeNull();
    expect(policy.warning).toBeNull();
    expect(isOnlineTileMode("offline")).toBe(false);
  });

  it("opts into the public OpenStreetMap tile URL with the required warning", () => {
    const policy = resolveTilePolicy("tiles");
    expect(policy.url).toBe(OSM_TILE_URL);
    expect(policy.url).toContain("tile.openstreetmap.org");
    expect(policy.warning).toBe(ONLINE_TILES_WARNING);
    expect(policy.warning).toBe(
      "Online tiles are optional and may require network access.",
    );
    expect(isOnlineTileMode("tiles")).toBe(true);
  });
});

describe("map layers", () => {
  it("builds home, vehicle, numbered waypoint markers and a closed route", () => {
    const waypoints = [
      { id: "wp-1", latDeg: -35.362, lonDeg: 149.166, altitudeM: 10 },
      { id: "wp-2", latDeg: -35.364, lonDeg: 149.167, altitudeM: 12 },
    ];
    const layers = buildMapLayers({
      home: HOME,
      vehiclePosition: HOME,
      waypoints,
      selectedWaypointId: "wp-2",
    });
    expect(layers.homeMarker.kind).toBe("home");
    expect(layers.vehicleMarker?.kind).toBe("vehicle");
    expect(layers.waypointMarkers).toHaveLength(2);
    expect(layers.waypointMarkers[0]?.index).toBe(1);
    expect(layers.waypointMarkers[1]?.selected).toBe(true);
    expect(layers.route.points[0]).toEqual(HOME);
    expect(layers.route.points[layers.route.points.length - 1]).toEqual(HOME);
    expect(layers.route.closed).toBe(true);
    expect(buildRoutePoints(HOME, [])).toEqual([]);
    expect(routeLengthMeters(layers.route)).toBeGreaterThan(0);
  });
});

describe("map architecture boundaries", () => {
  it("keeps Leaflet out of mission and bridge libraries", async () => {
    const files = [
      "../src/mission/types.ts",
      "../src/mission/schema.ts",
      "../src/mission/validation.ts",
      "../src/mission/serialize.ts",
      "../src/mission/transforms.ts",
      "../src/bridge/types.ts",
      "../src/bridge/dryRun.ts",
      "../src/bridge/normalize.ts",
      "../src/bridge/MockMavctlClient.ts",
      "../src/bridge/LocalHostMavctlClient.ts",
    ];
    for (const file of files) {
      const source = await readFile(new URL(file, import.meta.url), "utf8");
      expect(source, file).not.toMatch(
        /from\s+["'](?:leaflet|react-leaflet)(?:\/[^"']*)?["']/,
      );
    }
  });

  it("keeps map components free of process spawning and mavctl clients", async () => {
    const files = [
      "../src/map/types.ts",
      "../src/map/geo.ts",
      "../src/map/viewport.ts",
      "../src/map/layers.ts",
      "../src/map/tilePolicy.ts",
      "../src/map/OfflinePlanningCanvas.tsx",
      "../src/map/LeafletPlanningMap.tsx",
      "../src/map/PlanningMap.tsx",
    ];
    for (const file of files) {
      const source = await readFile(new URL(file, import.meta.url), "utf8");
      expect(source, file).not.toMatch(
        /from\s+["'](?:node:)?child_process["']/,
      );
      expect(source, file).not.toMatch(/LocalMavctlClient|LocalHostMavctlClient/);
    }
  });
});
