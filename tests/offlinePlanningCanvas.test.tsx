import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OfflinePlanningCanvas } from "../src/map/OfflinePlanningCanvas";
import type { GeoPoint, MapWaypoint } from "../src/map/types";
import {
  DEFAULT_MAP_HEIGHT_PX,
  DEFAULT_MAP_WIDTH_PX,
  DEFAULT_PIXELS_PER_METRE,
  screenToLatLon,
  type MapViewport,
} from "../src/map/viewport";

const HOME: GeoPoint = { latDeg: -35.363262, lonDeg: 149.165237 };
const WAYPOINTS: MapWaypoint[] = [
  { id: "wp-1", latDeg: -35.3625, lonDeg: 149.1665, altitudeM: 10 },
  { id: "wp-2", latDeg: -35.3645, lonDeg: 149.1645, altitudeM: 12 },
];

function baseProps() {
  return {
    home: HOME,
    vehiclePosition: HOME,
    waypoints: WAYPOINTS,
    selectedWaypointId: "wp-2",
    referenceOriginLabel: "Reference origin: test",
    onAddWaypoint: vi.fn(),
    onSelectWaypoint: vi.fn(),
    onDeleteWaypoint: vi.fn(),
    onMoveWaypoint: vi.fn(),
    onAddAreaPoint: vi.fn(),
    onCursorMove: vi.fn(),
  };
}

function getSvg(): SVGSVGElement {
  const svg = document.querySelector('[data-testid="mission-map-canvas"]');
  if (!(svg instanceof SVGSVGElement)) {
    throw new Error("offline canvas svg missing");
  }
  return svg;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OfflinePlanningCanvas", () => {
  it("renders home, current vehicle, waypoint markers and route preview", () => {
    render(<OfflinePlanningCanvas {...baseProps()} />);
    expect(document.querySelector('[data-testid="home-marker"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="vehicle-marker"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="waypoint-marker-1"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="waypoint-marker-2"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="route-polyline"]')).not.toBeNull();
    expect(
      document.querySelector('[data-testid="reference-origin-label"]')?.textContent,
    ).toContain("Reference origin: test");
    expect(
      document.querySelector('[data-testid="waypoint-marker-2"] circle')?.getAttribute("fill"),
    ).toBe("#c678dd");
  });

  it("converts a click deterministically into lat/lon and calls onAddWaypoint", () => {
    const props = baseProps();
    render(<OfflinePlanningCanvas {...props} />);
    const svg = getSvg();

    fireEvent.click(svg, { clientX: 280, clientY: 260 });
    expect(props.onAddWaypoint).toHaveBeenCalledTimes(1);
    const first = props.onAddWaypoint.mock.calls[0] as [number, number];
    expect(first[0]).toBeCloseTo(HOME.latDeg, 6);
    expect(first[1]).toBeCloseTo(HOME.lonDeg, 6);

    fireEvent.click(svg, { clientX: 360, clientY: 200 });
    const second = props.onAddWaypoint.mock.calls[1] as [number, number];
    const viewport: MapViewport = {
      origin: HOME,
      zoom: 1,
      basePixelsPerMetre: DEFAULT_PIXELS_PER_METRE,
      widthPx: DEFAULT_MAP_WIDTH_PX,
      heightPx: DEFAULT_MAP_HEIGHT_PX,
    };
    const expected = screenToLatLon(360, 200, viewport);
    expect(second[0]).toBeCloseTo(expected.latDeg, 6);
    expect(second[1]).toBeCloseTo(expected.lonDeg, 6);
    expect(second[0]).toBeGreaterThan(first[0]);
    expect(second[1]).toBeGreaterThan(first[1]);
  });

  it("selects and drags a waypoint, updating coordinates without adding one", () => {
    const props = baseProps();
    render(<OfflinePlanningCanvas {...props} />);
    const svg = getSvg();
    const marker = document.querySelector('[data-testid="waypoint-marker-1"]');
    if (!(marker instanceof Element)) {
      throw new Error("waypoint marker missing");
    }

    fireEvent.mouseDown(marker, { clientX: 280, clientY: 260 });
    expect(props.onSelectWaypoint).toHaveBeenCalledWith("wp-1");
    fireEvent.mouseMove(svg, { clientX: 340, clientY: 200 });
    fireEvent.mouseUp(svg);

    expect(props.onMoveWaypoint).toHaveBeenCalledTimes(1);
    const call = props.onMoveWaypoint.mock.calls[0] as [string, number, number];
    const viewport: MapViewport = {
      origin: HOME,
      zoom: 1,
      basePixelsPerMetre: DEFAULT_PIXELS_PER_METRE,
      widthPx: DEFAULT_MAP_WIDTH_PX,
      heightPx: DEFAULT_MAP_HEIGHT_PX,
    };
    const expected = screenToLatLon(340, 200, viewport);
    expect(call[0]).toBe("wp-1");
    expect(call[1]).toBeCloseTo(expected.latDeg, 6);
    expect(call[2]).toBeCloseTo(expected.lonDeg, 6);

    // The click synthesized after a drag must not add a waypoint.
    fireEvent.click(svg, { clientX: 340, clientY: 200 });
    expect(props.onAddWaypoint).not.toHaveBeenCalled();
  });

  it("adds area points instead of waypoints while area annotation is active", () => {
    const props = baseProps();
    render(<OfflinePlanningCanvas {...props} areaMode planningArea={[HOME]} />);
    const svg = getSvg();
    fireEvent.click(svg, { clientX: 300, clientY: 240 });
    expect(props.onAddAreaPoint).toHaveBeenCalledTimes(1);
    expect(props.onAddWaypoint).not.toHaveBeenCalled();
  });

  it("deletes the selected waypoint from the map controls", () => {
    const props = baseProps();
    render(<OfflinePlanningCanvas {...props} />);
    const deleteButton = document.querySelector(
      '[data-testid="delete-selected-waypoint-button"]',
    ) as HTMLButtonElement;
    expect(deleteButton.disabled).toBe(false);
    fireEvent.click(deleteButton);
    expect(props.onDeleteWaypoint).toHaveBeenCalledWith("wp-2");
  });

  it("renders the UI-only planning area polygon when there are at least three points", () => {
    const area: GeoPoint[] = [
      HOME,
      { latDeg: HOME.latDeg + 0.002, lonDeg: HOME.lonDeg },
      { latDeg: HOME.latDeg + 0.002, lonDeg: HOME.lonDeg + 0.002 },
    ];
    render(<OfflinePlanningCanvas {...baseProps()} planningArea={area} />);
    expect(
      document.querySelector('[data-testid="planning-area-polygon"]'),
    ).not.toBeNull();
    expect(
      document.querySelectorAll('[data-testid^="planning-area-point-"]').length,
    ).toBe(3);
  });

  it("supports zoom controls and cursor readout without network access", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const props = baseProps();
    render(<OfflinePlanningCanvas {...props} />);

    const readout = document.querySelector('[data-testid="offline-zoom-readout"]');
    expect(readout?.textContent).toContain("1.00×");
    fireEvent.click(
      document.querySelector('button[aria-label="Zoom in"]') as HTMLButtonElement,
    );
    expect(readout?.textContent).toContain("1.25×");
    fireEvent.click(
      document.querySelector('button[aria-label="Center on home"]') as HTMLButtonElement,
    );
    expect(readout?.textContent).toContain("1.00×");

    const svg = getSvg();
    fireEvent.mouseMove(svg, { clientX: 300, clientY: 300 });
    expect(props.onCursorMove).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
