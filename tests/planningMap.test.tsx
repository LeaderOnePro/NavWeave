import { act, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LeafletPlanningMap } from "../src/map/LeafletPlanningMap";
import { PlanningMap } from "../src/map/PlanningMap";
import {
  ONLINE_TILES_WARNING,
  OSM_TILE_URL,
  resolveTilePolicy,
} from "../src/map/tilePolicy";
import type { GeoPoint, MapWaypoint } from "../src/map/types";

type EventHandler = (event: unknown) => void;

interface MockMarkerProps {
  title?: string;
  draggable?: boolean;
  eventHandlers?: Record<string, EventHandler | undefined>;
}

interface MockTileLayerProps {
  url?: string;
  attribution?: string;
  eventHandlers?: { tileerror?: () => void };
}

const leafletState = vi.hoisted(() => ({
  tileLayerProps: null as MockTileLayerProps | null,
  mapHandlers: null as Record<string, EventHandler | undefined> | null,
  markers: [] as MockMarkerProps[],
  mapApi: {
    setView: vi.fn(),
    fitBounds: vi.fn(),
    getZoom: vi.fn(() => 16),
  },
}));

vi.mock("leaflet", () => ({
  default: {
    divIcon: (options: unknown) => options,
  },
}));

vi.mock("react-leaflet", async () => {
  const React = await import("react");
  return {
    MapContainer: ({ children }: { children?: ReactNode }) =>
      React.createElement(
        "div",
        { "data-testid": "leaflet-map-mock" },
        children,
      ),
    TileLayer: (props: MockTileLayerProps) => {
      leafletState.tileLayerProps = props;
      return React.createElement("div", { "data-testid": "tile-layer-mock" });
    },
    Marker: (props: MockMarkerProps) => {
      leafletState.markers.push(props);
      return React.createElement("div", {
        "data-testid": `leaflet-marker-${props.title ?? "unknown"}`,
      });
    },
    Polyline: () =>
      React.createElement("div", { "data-testid": "leaflet-polyline-mock" }),
    Polygon: () =>
      React.createElement("div", { "data-testid": "leaflet-polygon-mock" }),
    useMap: () => leafletState.mapApi,
    useMapEvents: (
      handlers: Record<string, EventHandler | undefined>,
    ) => {
      leafletState.mapHandlers = handlers;
      return leafletState.mapApi;
    },
  };
});

const HOME: GeoPoint = { latDeg: -35.363262, lonDeg: 149.165237 };
const WAYPOINTS: MapWaypoint[] = [
  { id: "wp-1", latDeg: -35.3625, lonDeg: 149.1665, altitudeM: 10 },
  { id: "wp-2", latDeg: -35.3645, lonDeg: 149.1645, altitudeM: 12 },
];
const AREA: GeoPoint[] = [
  HOME,
  { latDeg: HOME.latDeg + 0.002, lonDeg: HOME.lonDeg },
  { latDeg: HOME.latDeg + 0.002, lonDeg: HOME.lonDeg + 0.002 },
];

function baseProps() {
  return {
    home: HOME,
    vehiclePosition: HOME,
    waypoints: WAYPOINTS,
    selectedWaypointId: "wp-2",
    planningArea: AREA,
    referenceOriginLabel: "Reference origin: test",
    onAddWaypoint: vi.fn(),
    onSelectWaypoint: vi.fn(),
    onMoveWaypoint: vi.fn(),
    onAddAreaPoint: vi.fn(),
    onCursorMove: vi.fn(),
    onClearArea: vi.fn(),
  };
}

beforeEach(() => {
  leafletState.tileLayerProps = null;
  leafletState.mapHandlers = null;
  leafletState.markers = [];
  leafletState.mapApi.setView.mockClear();
  leafletState.mapApi.fitBounds.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LeafletPlanningMap adapter (mocked map/tile layer)", () => {
  it("renders markers, route, area polygon and the opt-in tile layer", () => {
    const props = baseProps();
    render(
      <LeafletPlanningMap
        {...props}
        tilePolicy={resolveTilePolicy("tiles")}
      />,
    );

    expect(document.querySelector('[data-testid="leaflet-map-mock"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="tile-layer-mock"]')).not.toBeNull();
    expect(leafletState.tileLayerProps?.url).toBe(OSM_TILE_URL);
    expect(document.querySelector('[data-testid="leaflet-polyline-mock"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="leaflet-polygon-mock"]')).not.toBeNull();
    expect(
      document.querySelector('[data-testid="reference-origin-label"]')?.textContent,
    ).toContain("Reference origin: test");

    const titles = leafletState.markers.map((marker) => marker.title);
    expect(titles).toContain("home");
    expect(titles).toContain("current vehicle");
    expect(titles).toContain("waypoint 1");
    expect(titles).toContain("waypoint 2");
    expect(
      leafletState.markers.find((marker) => marker.title === "waypoint 1")
        ?.draggable,
    ).toBe(true);
  });

  it("handles map clicks, cursor movement, marker selection/drag and tile errors", () => {
    const props = baseProps();
    const onTileError = vi.fn();
    render(
      <LeafletPlanningMap
        {...props}
        tilePolicy={resolveTilePolicy("tiles")}
        onTileError={onTileError}
      />,
    );

    leafletState.mapHandlers?.click?.({
      latlng: { lat: -35.361, lng: 149.168 },
    });
    expect(props.onAddWaypoint).toHaveBeenCalledWith(-35.361, 149.168);

    leafletState.mapHandlers?.mousemove?.({
      latlng: { lat: -35.362, lng: 149.167 },
    });
    expect(props.onCursorMove).toHaveBeenCalledWith({
      latDeg: -35.362,
      lonDeg: 149.167,
    });

    const waypointMarker = leafletState.markers.find(
      (marker) => marker.title === "waypoint 1",
    );
    waypointMarker?.eventHandlers?.click?.({
      originalEvent: { stopPropagation: vi.fn() },
    });
    expect(props.onSelectWaypoint).toHaveBeenCalledWith("wp-1");

    waypointMarker?.eventHandlers?.dragend?.({
      target: { getLatLng: () => ({ lat: -35.37, lng: 149.17 }) },
    });
    expect(props.onMoveWaypoint).toHaveBeenCalledWith("wp-1", -35.37, 149.17);

    leafletState.tileLayerProps?.eventHandlers?.tileerror?.();
    expect(onTileError).toHaveBeenCalledTimes(1);
  });

  it("supports area clicks and center/fit controls", () => {
    const props = baseProps();
    const { rerender } = render(
      <LeafletPlanningMap
        {...props}
        tilePolicy={resolveTilePolicy("tiles")}
      />,
    );

    fireEvent.click(
      document.querySelector('button[aria-label="Center on home"]') as HTMLButtonElement,
    );
    fireEvent.click(
      document.querySelector('button[aria-label="Fit route"]') as HTMLButtonElement,
    );
    expect(leafletState.mapApi.setView).toHaveBeenCalled();
    expect(leafletState.mapApi.fitBounds).toHaveBeenCalled();

    rerender(
      <LeafletPlanningMap
        {...props}
        areaMode
        tilePolicy={resolveTilePolicy("tiles")}
      />,
    );
    leafletState.mapHandlers?.click?.({
      latlng: { lat: -35.36, lng: 149.16 },
    });
    expect(props.onAddAreaPoint).toHaveBeenCalledWith(-35.36, 149.16);
  });
});

describe("PlanningMap offline-first behavior", () => {
  it("defaults to the offline canvas with no tile warning or network calls", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const props = baseProps();
    render(<PlanningMap {...props} />);

    expect(document.querySelector('[data-testid="mission-map-canvas"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="leaflet-planning-map"]')).toBeNull();
    expect(document.querySelector('[data-testid="tile-mode-warning"]')).toBeNull();
    expect(
      document.querySelector('[data-testid="area-annotation-note"]')?.textContent,
    ).toBe("Area annotation is not a survey planner and is not uploaded.");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("opts into online tiles only explicitly and falls back on tile failure", () => {
    const props = baseProps();
    render(<PlanningMap {...props} />);

    const select = document.querySelector(
      'select[aria-label="map mode"]',
    ) as HTMLSelectElement;
    expect(select.value).toBe("offline");
    fireEvent.change(select, { target: { value: "tiles" } });

    expect(document.querySelector('[data-testid="leaflet-planning-map"]')).not.toBeNull();
    expect(
      document.querySelector('[data-testid="tile-mode-warning"]')?.textContent,
    ).toBe(ONLINE_TILES_WARNING);

    act(() => {
      leafletState.tileLayerProps?.eventHandlers?.tileerror?.();
    });

    expect(document.querySelector('[data-testid="mission-map-canvas"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="leaflet-planning-map"]')).toBeNull();
    expect(
      document.querySelector('[data-testid="tile-fallback-notice"]')?.textContent,
    ).toContain("Online tiles unavailable; using offline canvas.");
  });

  it("routes map clicks to area points while annotating and clears area via callback", () => {
    const props = baseProps();
    const first = render(<PlanningMap {...props} planningArea={[]} />);

    fireEvent.click(
      document.querySelector('[data-testid="toggle-area-annotation"]') as HTMLButtonElement,
    );
    const svg = document.querySelector(
      '[data-testid="mission-map-canvas"]',
    ) as SVGSVGElement;
    fireEvent.click(svg, { clientX: 280, clientY: 260 });
    expect(props.onAddAreaPoint).toHaveBeenCalledTimes(1);
    expect(props.onAddWaypoint).not.toHaveBeenCalled();

    const clearButton = document.querySelector(
      '[data-testid="clear-area-button"]',
    ) as HTMLButtonElement;
    expect(clearButton.disabled).toBe(true);
    first.unmount();

    // With area points present, clear invokes the planner callback.
    render(<PlanningMap {...props} planningArea={AREA} />);
    const activeClear = document.querySelector(
      '[data-testid="clear-area-button"]',
    ) as HTMLButtonElement;
    expect(activeClear.disabled).toBe(false);
    fireEvent.click(activeClear);
    expect(props.onClearArea).toHaveBeenCalled();
  });
});
