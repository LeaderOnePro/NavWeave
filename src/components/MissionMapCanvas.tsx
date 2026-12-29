/**
 * Offline SVG planning canvas: coordinate grid, home/vehicle markers,
 * numbered waypoint markers, closed route polyline (home → waypoints solid,
 * last waypoint → home dashed RTL return; nothing drawn with 0 waypoints),
 * click-to-add, coordinate readout, Center / Fit controls. No tiles, no
 * network, no tokens, no waypoint dragging.
 */
import { useCallback, useState } from "react";

import type { PlannerHome, PlannerWaypoint } from "../mission/transforms";
import {
  fitWindowToPositions,
  latLonToPixels,
  pixelsToLatLon,
  type MapWindow,
} from "./mapProjection";

const WIDTH = 480;
const HEIGHT = 480;
const GRID_STEP_M = 50;
const DEFAULT_PIXELS_PER_METRE = 1.2;

export interface MissionMapCanvasProps {
  home: PlannerHome;
  vehiclePosition: PlannerHome | null;
  waypoints: readonly PlannerWaypoint[];
  selectedWaypointId: string | null;
  pixelsPerMetre: number;
  onAddWaypoint(latDeg: number, lonDeg: number): void | boolean;
  onSelectWaypoint(id: string): void;
}

export function formatCoordinatePair(latDeg: number, lonDeg: number): string {
  return `${latDeg.toFixed(6)}, ${lonDeg.toFixed(6)}`;
}

export function MissionMapCanvas({
  home,
  vehiclePosition,
  waypoints,
  selectedWaypointId,
  pixelsPerMetre,
  onAddWaypoint,
  onSelectWaypoint,
}: MissionMapCanvasProps) {
  const fallbackScale =
    Number.isFinite(pixelsPerMetre) && pixelsPerMetre > 0
      ? pixelsPerMetre
      : DEFAULT_PIXELS_PER_METRE;
  const [customWindow, setCustomWindow] = useState<MapWindow | null>(null);
  const [cursorPosition, setCursorPosition] = useState<PlannerHome | null>(null);

  const window: MapWindow = customWindow ?? {
    centerLatDeg: home.latDeg,
    centerLonDeg: home.lonDeg,
    pixelsPerMetre: fallbackScale,
  };

  const toPx = useCallback(
    (lat: number, lon: number) => latLonToPixels(lat, lon, window, WIDTH, HEIGHT),
    // window is rebuilt per render from primitives; these are the only inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      window.centerLatDeg,
      window.centerLonDeg,
      window.pixelsPerMetre,
    ],
  );

  const clientToLatLon = (clientX: number, clientY: number, svg: SVGSVGElement): PlannerHome | null => {
    try {
      const rect = svg.getBoundingClientRect();
      const scaleX = rect.width > 0 ? WIDTH / rect.width : 1;
      const scaleY = rect.height > 0 ? HEIGHT / rect.height : 1;
      const xPx = (clientX - rect.left) * scaleX;
      const yPx = (clientY - rect.top) * scaleY;
      const point = pixelsToLatLon(xPx, yPx, window, WIDTH, HEIGHT);
      return { latDeg: point.latDeg, lonDeg: point.lonDeg };
    } catch {
      return null;
    }
  };

  const handleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const point = clientToLatLon(event.clientX, event.clientY, event.currentTarget);
    if (point !== null) {
      onAddWaypoint(point.latDeg, point.lonDeg);
    }
  };

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const point = clientToLatLon(event.clientX, event.clientY, event.currentTarget);
    setCursorPosition(point);
  };

  const handleCenter = () => {
    setCustomWindow({
      centerLatDeg: home.latDeg,
      centerLonDeg: home.lonDeg,
      pixelsPerMetre: window.pixelsPerMetre,
    });
  };

  const handleFit = () => {
    const positions =
      waypoints.length > 0
        ? [home, ...waypoints.map((wp) => ({ latDeg: wp.latDeg, lonDeg: wp.lonDeg }))]
        : [home];
    setCustomWindow(
      fitWindowToPositions(positions, WIDTH, HEIGHT, window.pixelsPerMetre),
    );
  };

  const homePx = toPx(home.latDeg, home.lonDeg);
  const vehiclePx = vehiclePosition
    ? toPx(vehiclePosition.latDeg, vehiclePosition.lonDeg)
    : null;
  const waypointPx = waypoints.map((wp) => ({
    wp,
    px: toPx(wp.latDeg, wp.lonDeg),
  }));

  const lastWaypointPx = waypointPx[waypointPx.length - 1]?.px;
  const outboundPoints = [
    `${homePx.x},${homePx.y}`,
    ...waypointPx.map(({ px }) => `${px.x},${px.y}`),
  ].join(" ");

  const gridLines: number[] = [];
  const gridHalfCount = Math.max(
    1,
    Math.ceil(WIDTH / 2 / (GRID_STEP_M * window.pixelsPerMetre)) + 1,
  );
  for (let index = -gridHalfCount; index <= gridHalfCount; index += 1) {
    gridLines.push(index * GRID_STEP_M * window.pixelsPerMetre + WIDTH / 2);
  }

  const readoutPosition: PlannerHome = cursorPosition ?? {
    latDeg: window.centerLatDeg,
    lonDeg: window.centerLonDeg,
  };
  const selectedWaypoint = waypoints.find((wp) => wp.id === selectedWaypointId) ?? null;

  return (
    <div className="map-panel" data-testid="map-panel">
      <div className="map-controls" style={{ marginBottom: "0.35rem" }}>
        <button type="button" data-testid="map-center-button" onClick={handleCenter}>
          Center on home
        </button>{" "}
        <button type="button" data-testid="map-fit-button" onClick={handleFit}>
          Fit route
        </button>{" "}
        <span
          data-testid="map-coordinates"
          style={{ fontSize: "0.78rem", color: "#9aa4b2" }}
        >
          cursor: {formatCoordinatePair(readoutPosition.latDeg, readoutPosition.lonDeg)}
          {selectedWaypoint !== null && (
            <span data-testid="selected-waypoint-coordinates">
              {" "}
              · selected:{" "}
              {formatCoordinatePair(selectedWaypoint.latDeg, selectedWaypoint.lonDeg)}
            </span>
          )}
        </span>
      </div>
      <svg
        className="map-svg"
        data-testid="mission-map-canvas"
        width={WIDTH}
        height={HEIGHT}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        onClick={handleClick}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setCursorPosition(null)}
        role="application"
        aria-label="Mission planning canvas. Click to add a waypoint."
      >
        {gridLines.map((x) => (
          <line key={`v${x}`} x1={x} y1={0} x2={x} y2={HEIGHT} stroke="#222a35" strokeWidth={1} />
        ))}
        {gridLines.map((y) => (
          <line key={`h${y}`} x1={0} y1={y} x2={WIDTH} y2={y} stroke="#222a35" strokeWidth={1} />
        ))}

        {/* Closed route: home → waypoints (solid) and last waypoint → home
            (dashed RTL return). Zero waypoints draws no home→home segment. */}
        {waypointPx.length > 0 && (
          <polyline
            points={outboundPoints}
            fill="none"
            stroke="#61afef"
            strokeWidth={2}
            data-testid="route-outbound"
          />
        )}
        {lastWaypointPx !== undefined && (
          <line
            x1={lastWaypointPx.x}
            y1={lastWaypointPx.y}
            x2={homePx.x}
            y2={homePx.y}
            stroke="#61afef"
            strokeWidth={2}
            strokeDasharray="6 4"
            data-testid="route-rtl-return"
          />
        )}

        {/* home marker: triangle */}
        <polygon
          points={`${homePx.x},${homePx.y - 8} ${homePx.x - 7},${homePx.y + 6} ${homePx.x + 7},${homePx.y + 6}`}
          fill="#98c379"
          data-testid="home-marker"
        />
        <text x={homePx.x + 10} y={homePx.y + 4} fill="#98c379" fontSize={11}>
          home
        </text>

        {/* vehicle marker: circle */}
        {vehiclePx !== null && (
          <circle cx={vehiclePx.x} cy={vehiclePx.y} r={5} fill="#e5c07b" data-testid="vehicle-marker" />
        )}

        {/* waypoint markers: numbered circles */}
        {waypointPx.map(({ wp, px }, index) => (
          <g
            key={wp.id}
            onClick={
              (event) => {
                event.stopPropagation();
                onSelectWaypoint(wp.id);
              }
            }
            style={{ cursor: "pointer" }}
            data-testid={`waypoint-marker-${index + 1}`}
          >
            <circle
              cx={px.x}
              cy={px.y}
              r={9}
              fill={wp.id === selectedWaypointId ? "#c678dd" : "#61afef"}
              stroke="#14171c"
              strokeWidth={2}
            />
            <text
              x={px.x}
              y={px.y + 4}
              textAnchor="middle"
              fill="#14171c"
              fontSize={11}
              fontWeight={700}
            >
              {index + 1}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
