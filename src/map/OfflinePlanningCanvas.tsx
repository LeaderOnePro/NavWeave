/**
 * Offline-first SVG planning canvas.
 *
 * This is the reliable primary map surface: no tiles, no network, no API
 * keys. It renders a local ENU-like coordinate grid, home / current vehicle
 * / waypoint markers, the route preview, and the UI-only planning area
 * annotation. Click adds a waypoint (or an area point while annotating);
 * dragging a waypoint updates its coordinates.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { buildMapLayers, buildRoutePoints } from "./layers";
import type { GeoPoint, MapWaypoint } from "./types";
import {
  DEFAULT_MAP_HEIGHT_PX,
  DEFAULT_MAP_WIDTH_PX,
  DEFAULT_PIXELS_PER_METRE,
  clampMapZoom,
  computeFitZoom,
  effectivePixelsPerMetre,
  latLonToScreen,
  screenToLatLon,
  type MapViewport,
} from "./viewport";

const GRID_STEP_METRES = 50;

export interface OfflinePlanningCanvasProps {
  home: GeoPoint;
  vehiclePosition: GeoPoint | null;
  waypoints: readonly MapWaypoint[];
  selectedWaypointId: string | null;
  planningArea?: readonly GeoPoint[];
  areaMode?: boolean;
  referenceOriginLabel?: string;
  widthPx?: number;
  heightPx?: number;
  basePixelsPerMetre?: number;
  onAddWaypoint(latDeg: number, lonDeg: number): void;
  onSelectWaypoint(id: string): void;
  onDeleteWaypoint?(id: string): void;
  onMoveWaypoint?(id: string, latDeg: number, lonDeg: number): void;
  onAddAreaPoint?(latDeg: number, lonDeg: number): void;
  onCursorMove?(point: GeoPoint | null): void;
}

interface DragState {
  id: string;
  moved: boolean;
  lastClientX: number | null;
  lastClientY: number | null;
}

export function OfflinePlanningCanvas({
  home,
  vehiclePosition,
  waypoints,
  selectedWaypointId,
  planningArea = [],
  areaMode = false,
  referenceOriginLabel,
  widthPx = DEFAULT_MAP_WIDTH_PX,
  heightPx = DEFAULT_MAP_HEIGHT_PX,
  basePixelsPerMetre = DEFAULT_PIXELS_PER_METRE,
  onAddWaypoint,
  onSelectWaypoint,
  onDeleteWaypoint,
  onMoveWaypoint,
  onAddAreaPoint,
  onCursorMove,
}: OfflinePlanningCanvasProps) {
  const [zoom, setZoom] = useState(1);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);

  // Recenter the canvas when the reference origin changes (mode/status).
  useEffect(() => {
    setZoom(1);
  }, [home.latDeg, home.lonDeg]);

  const viewport: MapViewport = useMemo(
    () => ({
      origin: home,
      zoom,
      basePixelsPerMetre,
      widthPx,
      heightPx,
    }),
    [home, zoom, basePixelsPerMetre, widthPx, heightPx],
  );
  const ppm = effectivePixelsPerMetre(viewport);
  const layers = useMemo(
    () =>
      buildMapLayers({
        home,
        vehiclePosition,
        waypoints,
        selectedWaypointId,
      }),
    [home, vehiclePosition, waypoints, selectedWaypointId],
  );

  const homePx = latLonToScreen(layers.homeMarker.position, viewport);
  const vehiclePx =
    layers.vehicleMarker === null
      ? null
      : latLonToScreen(layers.vehicleMarker.position, viewport);
  const waypointPx = layers.waypointMarkers.map((marker) => ({
    marker,
    px: latLonToScreen(marker.position, viewport),
  }));
  const areaPx = planningArea.map((point) =>
    latLonToScreen(point, viewport),
  );
  const routePoints = buildRoutePoints(home, waypoints);
  const routePx = routePoints.map((point) => latLonToScreen(point, viewport));

  const gridStepMetres =
    ppm >= 1.2 ? GRID_STEP_METRES : ppm >= 0.5 ? 100 : 250;
  const gridStepPx = gridStepMetres * ppm;
  const verticalGridLines: number[] = [];
  const horizontalGridLines: number[] = [];
  if (gridStepPx >= 8) {
    const halfWidthCount = Math.ceil(widthPx / 2 / gridStepPx);
    for (let k = -halfWidthCount; k <= halfWidthCount; k += 1) {
      verticalGridLines.push(widthPx / 2 + k * gridStepPx);
    }
    const halfHeightCount = Math.ceil(heightPx / 2 / gridStepPx);
    for (let k = -halfHeightCount; k <= halfHeightCount; k += 1) {
      horizontalGridLines.push(heightPx / 2 + k * gridStepPx);
    }
  }

  const clientToSvg = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const rect = svgRef.current?.getBoundingClientRect();
      const left = rect?.left ?? 0;
      const top = rect?.top ?? 0;
      const rectWidth = rect?.width ?? 0;
      const rectHeight = rect?.height ?? 0;
      const scaleX = rectWidth > 0 ? widthPx / rectWidth : 1;
      const scaleY = rectHeight > 0 ? heightPx / rectHeight : 1;
      return {
        x: (clientX - left) * scaleX,
        y: (clientY - top) * scaleY,
      };
    },
    [widthPx, heightPx],
  );

  const clientToGeo = useCallback(
    (clientX: number, clientY: number): GeoPoint => {
      const svgPoint = clientToSvg(clientX, clientY);
      return screenToLatLon(svgPoint.x, svgPoint.y, viewport);
    },
    [clientToSvg, viewport],
  );

  const handleSvgClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const point = clientToGeo(event.clientX, event.clientY);
    if (areaMode) {
      onAddAreaPoint?.(point.latDeg, point.lonDeg);
      return;
    }
    onAddWaypoint(point.latDeg, point.lonDeg);
  };

  const startDrag = (
    id: string,
    event:
      | React.PointerEvent<SVGGElement>
      | React.MouseEvent<SVGGElement>,
  ) => {
    event.stopPropagation();
    if (dragRef.current !== null) {
      return;
    }
    event.preventDefault();
    onSelectWaypoint(id);
    dragRef.current = {
      id,
      moved: false,
      lastClientX: null,
      lastClientY: null,
    };
    suppressClickRef.current = false;
    const pointerEvent = event as React.PointerEvent<SVGGElement>;
    if (
      pointerEvent.pointerId !== undefined &&
      typeof svgRef.current?.setPointerCapture === "function"
    ) {
      try {
        svgRef.current.setPointerCapture(pointerEvent.pointerId);
      } catch {
        // Pointer capture is an enhancement; dragging still works in jsdom.
      }
    }
  };

  const handlePointerMove = (
    event:
      | React.PointerEvent<SVGSVGElement>
      | React.MouseEvent<SVGSVGElement>,
  ) => {
    const point = clientToGeo(event.clientX, event.clientY);
    onCursorMove?.(point);
    const drag = dragRef.current;
    if (drag !== null) {
      if (
        drag.lastClientX === event.clientX &&
        drag.lastClientY === event.clientY
      ) {
        return;
      }
      drag.lastClientX = event.clientX;
      drag.lastClientY = event.clientY;
      drag.moved = true;
      suppressClickRef.current = true;
      onMoveWaypoint?.(drag.id, point.latDeg, point.lonDeg);
    }
  };

  const endDrag = () => {
    if (dragRef.current !== null) {
      dragRef.current = null;
    }
  };

  const zoomBy = (factor: number) => {
    setZoom((current) => clampMapZoom(current * factor));
  };

  const centerOnHome = () => {
    setZoom(1);
  };

  const fitRoute = () => {
    const points = routePoints.length > 0 ? routePoints : [home];
    setZoom(
      computeFitZoom(
        points,
        home,
        widthPx,
        heightPx,
        basePixelsPerMetre,
      ),
    );
  };

  return (
    <div className="offline-map" data-testid="offline-planning-canvas">
      <div className="map-controls" role="toolbar" aria-label="Offline map controls">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>
          +
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(0.8)}>
          −
        </button>
        <button type="button" aria-label="Center on home" onClick={centerOnHome}>
          Center on home
        </button>
        <button type="button" aria-label="Fit route" onClick={fitRoute}>
          Fit route
        </button>
        <button
          type="button"
          aria-label="Delete selected waypoint"
          data-testid="delete-selected-waypoint-button"
          disabled={
            selectedWaypointId === null ||
            !waypoints.some((waypoint) => waypoint.id === selectedWaypointId)
          }
          onClick={() => {
            if (selectedWaypointId !== null) {
              onDeleteWaypoint?.(selectedWaypointId);
            }
          }}
        >
          Delete selected
        </button>
        <span data-testid="offline-zoom-readout" className="map-readout">
          zoom {zoom.toFixed(2)}× · grid {gridStepMetres} m
        </span>
      </div>
      <svg
        ref={svgRef}
        className="map-svg"
        data-testid="mission-map-canvas"
        width={widthPx}
        height={heightPx}
        viewBox={`0 0 ${widthPx} ${heightPx}`}
        onClick={handleSvgClick}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerLeave={() => onCursorMove?.(null)}
        onMouseMove={handlePointerMove}
        onMouseUp={endDrag}
        onMouseLeave={() => onCursorMove?.(null)}
        role="application"
        aria-label={
          areaMode
            ? "Mission planning canvas. Click to add a planning area point."
            : "Mission planning canvas. Click to add a waypoint."
        }
      >
        <rect
          x={0}
          y={0}
          width={widthPx}
          height={heightPx}
          fill="#0f1217"
        />
        {verticalGridLines.map((x) => (
          <line
            key={`v-${x}`}
            x1={x}
            y1={0}
            x2={x}
            y2={heightPx}
            stroke="#222a35"
            strokeWidth={1}
          />
        ))}
        {horizontalGridLines.map((y) => (
          <line
            key={`h-${y}`}
            x1={0}
            y1={y}
            x2={widthPx}
            y2={y}
            stroke="#222a35"
            strokeWidth={1}
          />
        ))}

        {referenceOriginLabel !== undefined && (
          <text
            x={8}
            y={16}
            fill="#9aa4b2"
            fontSize={10}
            data-testid="reference-origin-label"
          >
            {referenceOriginLabel}
          </text>
        )}

        {/* UI-only planning area annotation (never serialized into the mission). */}
        {areaPx.length >= 3 && (
          <polygon
            data-testid="planning-area-polygon"
            points={areaPx.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="rgba(229, 192, 123, 0.16)"
            stroke="#e5c07b"
            strokeWidth={2}
            strokeDasharray="6 4"
          />
        )}
        {areaPx.length === 2 && (
          <polyline
            data-testid="planning-area-preview"
            points={areaPx.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke="#e5c07b"
            strokeWidth={2}
            strokeDasharray="6 4"
          />
        )}
        {areaPx.map((p, index) => (
          <circle
            key={`area-${index}-${p.x}-${p.y}`}
            data-testid={`planning-area-point-${index + 1}`}
            cx={p.x}
            cy={p.y}
            r={4}
            fill="#e5c07b"
          />
        ))}

        {/* Route preview: home → waypoints → home (RTL). */}
        {routePx.length > 1 && (
          <polyline
            data-testid="route-polyline"
            points={routePx.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke="#61afef"
            strokeWidth={2}
          />
        )}

        {/* Home / reference origin marker: triangle. */}
        <polygon
          data-testid="home-marker"
          points={`${homePx.x},${homePx.y - 9} ${homePx.x - 8},${homePx.y + 7} ${homePx.x + 8},${homePx.y + 7}`}
          fill="#98c379"
        />
        <text x={homePx.x + 11} y={homePx.y + 4} fill="#98c379" fontSize={11}>
          home
        </text>

        {/* Current vehicle marker: circle. */}
        {vehiclePx !== null && (
          <g data-testid="vehicle-marker-group">
            <circle
              data-testid="vehicle-marker"
              cx={vehiclePx.x}
              cy={vehiclePx.y}
              r={5}
              fill="#e5c07b"
              stroke="#14171c"
              strokeWidth={1}
            />
            <text
              x={vehiclePx.x + 8}
              y={vehiclePx.y - 6}
              fill="#e5c07b"
              fontSize={10}
            >
              vehicle
            </text>
          </g>
        )}

        {/* Waypoint markers: numbered, selectable, draggable. */}
        {waypointPx.map(({ marker, px }, index) => {
          const selected = marker.selected === true;
          return (
            <g
              key={marker.id}
              data-testid={`waypoint-marker-${index + 1}`}
              data-waypoint-id={marker.id}
              onPointerDown={(event) => startDrag(marker.id, event)}
              onMouseDown={(event) => startDrag(marker.id, event)}
              onClick={(event) => {
                event.stopPropagation();
                onSelectWaypoint(marker.id);
              }}
              style={{
                cursor: dragRef.current?.id === marker.id ? "grabbing" : "grab",
              }}
            >
              <title>{`waypoint ${index + 1}`}</title>
              <circle
                cx={px.x}
                cy={px.y}
                r={selected ? 11 : 9}
                fill={selected ? "#c678dd" : "#61afef"}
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
          );
        })}
      </svg>
    </div>
  );
}
