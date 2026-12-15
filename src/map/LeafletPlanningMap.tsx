/**
 * Optional Leaflet map adapter.
 *
 * This is an enhancement layer over the offline canvas. It is rendered only
 * when the user explicitly opts into online OpenStreetMap tiles; tile
 * failures bubble up to `PlanningMap`, which falls back to
 * `OfflinePlanningCanvas`. No tile prefetching or caching is performed.
 */
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useState } from "react";
import {
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";

import { buildMapLayers, buildRoutePoints } from "./layers";
import type { TilePolicy } from "./tilePolicy";
import type { GeoPoint, MapWaypoint } from "./types";

export interface LeafletPlanningMapProps {
  home: GeoPoint;
  vehiclePosition: GeoPoint | null;
  waypoints: readonly MapWaypoint[];
  selectedWaypointId: string | null;
  planningArea?: readonly GeoPoint[];
  areaMode?: boolean;
  referenceOriginLabel?: string;
  tilePolicy: TilePolicy;
  onAddWaypoint(latDeg: number, lonDeg: number): void;
  onSelectWaypoint(id: string): void;
  onDeleteWaypoint?(id: string): void;
  onMoveWaypoint?(id: string, latDeg: number, lonDeg: number): void;
  onAddAreaPoint?(latDeg: number, lonDeg: number): void;
  onCursorMove?(point: GeoPoint | null): void;
  onTileError?(): void;
}

function latLngTuple(point: GeoPoint): [number, number] {
  return [point.latDeg, point.lonDeg];
}

function markerIcon(className: string, label: string): L.DivIcon {
  return L.divIcon({
    className: `navweave-map-icon ${className}`,
    html: `<span>${label}</span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

interface MapEventsProps {
  areaMode: boolean;
  onAddWaypoint(latDeg: number, lonDeg: number): void;
  onAddAreaPoint?(latDeg: number, lonDeg: number): void;
  onCursorMove?(point: GeoPoint | null): void;
}

function MapEvents({
  areaMode,
  onAddWaypoint,
  onAddAreaPoint,
  onCursorMove,
}: MapEventsProps) {
  useMapEvents({
    click(event) {
      if (areaMode) {
        onAddAreaPoint?.(event.latlng.lat, event.latlng.lng);
      } else {
        onAddWaypoint(event.latlng.lat, event.latlng.lng);
      }
    },
    mousemove(event) {
      onCursorMove?.({
        latDeg: event.latlng.lat,
        lonDeg: event.latlng.lng,
      });
    },
    mouseout() {
      onCursorMove?.(null);
    },
  });
  return null;
}

interface MapControllerProps {
  home: GeoPoint;
  waypoints: readonly MapWaypoint[];
  centerRequest: number;
  fitRequest: number;
}

function MapController({
  home,
  waypoints,
  centerRequest,
  fitRequest,
}: MapControllerProps) {
  const map = useMap();

  useEffect(() => {
    map.setView([home.latDeg, home.lonDeg], map.getZoom());
  }, [map, home.latDeg, home.lonDeg, centerRequest]);

  useEffect(() => {
    if (fitRequest === 0) {
      return;
    }
    const points = buildRoutePoints(home, waypoints);
    if (points.length === 0) {
      map.setView([home.latDeg, home.lonDeg], map.getZoom());
      return;
    }
    map.fitBounds(points.map(latLngTuple), { padding: [24, 24] });
  }, [map, fitRequest, home, waypoints]);

  return null;
}

export function LeafletPlanningMap({
  home,
  vehiclePosition,
  waypoints,
  selectedWaypointId,
  planningArea = [],
  areaMode = false,
  referenceOriginLabel,
  tilePolicy,
  onAddWaypoint,
  onSelectWaypoint,
  onDeleteWaypoint,
  onMoveWaypoint,
  onAddAreaPoint,
  onCursorMove,
  onTileError,
}: LeafletPlanningMapProps) {
  const [centerRequest, setCenterRequest] = useState(0);
  const [fitRequest, setFitRequest] = useState(0);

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
  const routePoints = useMemo(
    () => buildRoutePoints(home, waypoints),
    [home, waypoints],
  );
  const homeIcon = useMemo(() => markerIcon("navweave-home-icon", "H"), []);
  const vehicleIcon = useMemo(
    () => markerIcon("navweave-vehicle-icon", "V"),
    [],
  );

  return (
    <div className="leaflet-map-wrapper" data-testid="leaflet-planning-map">
      <div className="map-controls" role="toolbar" aria-label="Leaflet map controls">
        <button
          type="button"
          aria-label="Center on home"
          onClick={() => setCenterRequest((value) => value + 1)}
        >
          Center on home
        </button>
        <button
          type="button"
          aria-label="Fit route"
          onClick={() => setFitRequest((value) => value + 1)}
        >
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
      </div>
      {referenceOriginLabel !== undefined && (
        <div className="map-origin-label" data-testid="reference-origin-label">
          {referenceOriginLabel}
        </div>
      )}
      <MapContainer
        center={latLngTuple(home)}
        zoom={16}
        className="leaflet-map"
        style={{ height: 480, width: "100%" }}
      >
        {tilePolicy.url !== null && (
          <TileLayer
            url={tilePolicy.url}
            attribution={tilePolicy.attribution ?? undefined}
            maxZoom={tilePolicy.maxZoom}
            eventHandlers={{
              tileerror: () => {
                onTileError?.();
              },
            }}
          />
        )}
        <MapEvents
          areaMode={areaMode}
          onAddWaypoint={onAddWaypoint}
          onAddAreaPoint={onAddAreaPoint}
          onCursorMove={onCursorMove}
        />
        <MapController
          home={home}
          waypoints={waypoints}
          centerRequest={centerRequest}
          fitRequest={fitRequest}
        />

        {routePoints.length > 1 && (
          <Polyline
            positions={routePoints.map(latLngTuple)}
            pathOptions={{ color: "#61afef", weight: 3 }}
          />
        )}
        {planningArea.length >= 3 && (
          <Polygon
            positions={planningArea.map(latLngTuple)}
            pathOptions={{
              color: "#e5c07b",
              fillOpacity: 0.16,
              dashArray: "6 4",
            }}
          />
        )}

        <Marker
          position={latLngTuple(layers.homeMarker.position)}
          icon={homeIcon}
          interactive={false}
          bubblingMouseEvents={false}
          title="home"
        />
        {layers.vehicleMarker !== null && (
          <Marker
            position={latLngTuple(layers.vehicleMarker.position)}
            icon={vehicleIcon}
            interactive={false}
            bubblingMouseEvents={false}
            title="current vehicle"
          />
        )}

        {layers.waypointMarkers.map((marker, index) => (
          <Marker
            key={marker.id}
            position={latLngTuple(marker.position)}
            icon={markerIcon(
              marker.selected === true
                ? "navweave-waypoint-icon selected"
                : "navweave-waypoint-icon",
              String(index + 1),
            )}
            draggable
            bubblingMouseEvents={false}
            title={`waypoint ${index + 1}`}
            eventHandlers={{
              click: (event) => {
                event.originalEvent.stopPropagation();
                onSelectWaypoint(marker.id);
              },
              dragend: (event) => {
                const target = event.target as L.Marker;
                const latlng = target.getLatLng();
                onMoveWaypoint?.(marker.id, latlng.lat, latlng.lng);
              },
            }}
          />
        ))}
      </MapContainer>
    </div>
  );
}
