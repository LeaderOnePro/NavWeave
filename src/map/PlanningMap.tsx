/**
 * PlanningMap: selects the offline-first canvas by default and an explicit
 * opt-in Leaflet/OpenStreetMap tile layer when requested. Tile failures fall
 * back to the offline canvas automatically. This component only reads/writes
 * planner callbacks — it never invokes mavctl or any execution path.
 */
import { useMemo, useState } from "react";

import { LeafletPlanningMap } from "./LeafletPlanningMap";
import { OfflinePlanningCanvas } from "./OfflinePlanningCanvas";
import {
  DEFAULT_MAP_MODE,
  resolveTilePolicy,
} from "./tilePolicy";
import type { GeoPoint, MapMode, MapWaypoint } from "./types";

export interface PlanningMapProps {
  home: GeoPoint;
  referenceOriginLabel: string;
  vehiclePosition: GeoPoint | null;
  waypoints: readonly MapWaypoint[];
  selectedWaypointId: string | null;
  planningArea?: readonly GeoPoint[];
  onAddWaypoint(latDeg: number, lonDeg: number): void;
  onSelectWaypoint(id: string): void;
  onDeleteWaypoint?(id: string): void;
  onMoveWaypoint?(id: string, latDeg: number, lonDeg: number): void;
  onAddAreaPoint?(latDeg: number, lonDeg: number): void;
  onClearArea?(): void;
}

export function PlanningMap({
  home,
  referenceOriginLabel,
  vehiclePosition,
  waypoints,
  selectedWaypointId,
  planningArea = [],
  onAddWaypoint,
  onSelectWaypoint,
  onDeleteWaypoint,
  onMoveWaypoint,
  onAddAreaPoint,
  onClearArea,
}: PlanningMapProps) {
  const [mapMode, setMapMode] = useState<MapMode>(DEFAULT_MAP_MODE);
  const [tileFailed, setTileFailed] = useState(false);
  const [areaMode, setAreaMode] = useState(false);
  const [cursor, setCursor] = useState<GeoPoint | null>(null);

  const tilePolicy = useMemo(() => resolveTilePolicy(mapMode), [mapMode]);
  const showTileMap = mapMode === "tiles" && !tileFailed;

  const handleMapModeChange = (next: MapMode) => {
    setMapMode(next);
    setTileFailed(false);
    setCursor(null);
  };

  const handleTileError = () => {
    setTileFailed(true);
  };

  return (
    <div className="panel planning-map-panel" data-testid="planning-map">
      <div className="planning-map-toolbar">
        <label>
          map layer
          <select
            aria-label="map mode"
            value={mapMode}
            onChange={(event) =>
              handleMapModeChange(event.target.value as MapMode)
            }
          >
            <option value="offline">Offline coordinate canvas (default)</option>
            <option value="tiles">Online tiles (OpenStreetMap, optional)</option>
          </select>
        </label>
        <button
          type="button"
          aria-pressed={areaMode}
          data-testid="toggle-area-annotation"
          onClick={() => setAreaMode((value) => !value)}
        >
          {areaMode ? "Stop area annotation" : "Annotate area"}
        </button>
        <button
          type="button"
          data-testid="clear-area-button"
          disabled={planningArea.length === 0}
          onClick={() => {
            setAreaMode(false);
            onClearArea?.();
          }}
        >
          Clear area
        </button>
        <span className="map-readout" data-testid="coordinate-readout">
          {cursor === null
            ? "cursor: —"
            : `cursor: ${cursor.latDeg.toFixed(6)}, ${cursor.lonDeg.toFixed(6)}`}
        </span>
      </div>

      <p
        className="map-annotation-note"
        data-testid="area-annotation-note"
      >
        Area annotation is not a survey planner and is not uploaded.
      </p>

      {mapMode === "tiles" && (
        <p className="map-tile-warning" data-testid="tile-mode-warning">
          {tilePolicy.warning}
        </p>
      )}
      {mapMode === "tiles" && tileFailed && (
        <p className="map-tile-fallback" data-testid="tile-fallback-notice">
          Online tiles unavailable; using offline canvas.{" "}
          <button
            type="button"
            onClick={() => handleMapModeChange("offline")}
          >
            Use offline canvas
          </button>
        </p>
      )}

      {showTileMap ? (
        <LeafletPlanningMap
          home={home}
          vehiclePosition={vehiclePosition}
          waypoints={waypoints}
          selectedWaypointId={selectedWaypointId}
          planningArea={planningArea}
          areaMode={areaMode}
          referenceOriginLabel={referenceOriginLabel}
          tilePolicy={tilePolicy}
          onAddWaypoint={onAddWaypoint}
          onSelectWaypoint={onSelectWaypoint}
          onDeleteWaypoint={onDeleteWaypoint}
          onMoveWaypoint={onMoveWaypoint}
          onAddAreaPoint={onAddAreaPoint}
          onCursorMove={setCursor}
          onTileError={handleTileError}
        />
      ) : (
        <OfflinePlanningCanvas
          home={home}
          vehiclePosition={vehiclePosition}
          waypoints={waypoints}
          selectedWaypointId={selectedWaypointId}
          planningArea={planningArea}
          areaMode={areaMode}
          referenceOriginLabel={referenceOriginLabel}
          onAddWaypoint={onAddWaypoint}
          onSelectWaypoint={onSelectWaypoint}
          onDeleteWaypoint={onDeleteWaypoint}
          onMoveWaypoint={onMoveWaypoint}
          onAddAreaPoint={onAddAreaPoint}
          onCursorMove={setCursor}
        />
      )}
    </div>
  );
}
