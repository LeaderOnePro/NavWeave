/**
 * Waypoint list: the derived mission sequence is shown with auto-generated
 * `takeoff`/`rtl` rows visible and clearly labelled; editing applies to the
 * planner waypoints (which the mission derives from). Only ordinary
 * waypoints can be edited, reordered, or deleted; takeoff and rtl are fixed
 * first/last mission items and are never user-deletable.
 */
import type { PlannerWaypoint } from "../mission/transforms";

export interface WaypointListProps {
  waypoints: readonly PlannerWaypoint[];
  globalAltitudeM: number;
  selectedWaypointId: string | null;
  onSelect?(waypointId: string): void;
  onGlobalAltitudeChange(altitudeM: number): void;
  onLatLonChange?(waypointId: string, latDeg: number, lonDeg: number): void;
  onAltitudeChange(waypointId: string, altitudeM: number): void;
  onHoldChange(waypointId: string, holdS: number): void;
  onAcceptRadiusChange(waypointId: string, acceptRadiusM: number): void;
  onMove(waypointId: string, direction: "up" | "down"): void;
  onDelete(waypointId: string): void;
}

function parseNumberInput(value: string): number | null {
  if (value.trim() === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function WaypointList({
  waypoints,
  globalAltitudeM,
  selectedWaypointId,
  onSelect,
  onGlobalAltitudeChange,
  onLatLonChange,
  onAltitudeChange,
  onHoldChange,
  onAcceptRadiusChange,
  onMove,
  onDelete,
}: WaypointListProps) {
  return (
    <div className="panel" data-testid="waypoint-list">
      <h2>Mission items</h2>
      <label style={{ display: "block", marginBottom: "0.4rem" }}>
        global altitude (m)
        <input
          type="number"
          min={0.1}
          step={1}
          value={globalAltitudeM}
          aria-label="global altitude"
          onChange={(event) => {
            const value = parseNumberInput(event.target.value);
            if (value !== null) {
              onGlobalAltitudeChange(value);
            }
          }}
        />
      </label>
      <ul className="waypoint-list">
        <li data-testid="auto-row-takeoff">
          <span className="waypoint-index">1</span>
          <span style={{ color: "#9aa4b2" }}>takeoff → {globalAltitudeM} m (auto)</span>
        </li>
        {waypoints.map((wp, index) => {
          const selected = wp.id === selectedWaypointId;
          const rowNumber = index + 2; // takeoff occupies row 1
          return (
            <li
              key={wp.id}
              data-testid={`waypoint-row-${rowNumber}`}
              data-selected={selected ? "true" : "false"}
              aria-current={selected ? "true" : undefined}
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  onSelect?.(wp.id);
                }
              }}
              style={
                selected
                  ? {
                      outline: "1px solid #c678dd",
                      background: "rgba(198, 120, 221, 0.08)",
                    }
                  : undefined
              }
            >
              <span className="waypoint-index">{rowNumber}</span>
              <span>waypoint</span>
              <label>
                lat
                <input
                  type="number"
                  min={-90}
                  max={90}
                  step={0.000001}
                  value={wp.latDeg}
                  aria-label={`waypoint ${rowNumber} latitude`}
                  onChange={(event) => {
                    const value = parseNumberInput(event.target.value);
                    if (value !== null) {
                      onLatLonChange?.(wp.id, value, wp.lonDeg);
                    }
                  }}
                />
              </label>
              <label>
                lon
                <input
                  type="number"
                  min={-180}
                  max={180}
                  step={0.000001}
                  value={wp.lonDeg}
                  aria-label={`waypoint ${rowNumber} longitude`}
                  onChange={(event) => {
                    const value = parseNumberInput(event.target.value);
                    if (value !== null) {
                      onLatLonChange?.(wp.id, wp.latDeg, value);
                    }
                  }}
                />
              </label>
              <label>
                alt
                <input
                  type="number"
                  min={0.1}
                  step={1}
                  value={wp.altitudeM}
                  aria-label={`waypoint ${rowNumber} altitude`}
                  onChange={(event) => {
                    const value = parseNumberInput(event.target.value);
                    if (value !== null) {
                      onAltitudeChange(wp.id, value);
                    }
                  }}
                />
              </label>
              <label>
                hold
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={wp.holdS}
                  aria-label={`waypoint ${rowNumber} hold seconds`}
                  onChange={(event) => {
                    const value = parseNumberInput(event.target.value);
                    if (value !== null) {
                      onHoldChange(wp.id, value);
                    }
                  }}
                />
              </label>
              <label>
                radius
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={wp.acceptRadiusM}
                  aria-label={`waypoint ${rowNumber} acceptance radius`}
                  onChange={(event) => {
                    const value = parseNumberInput(event.target.value);
                    if (value !== null) {
                      onAcceptRadiusChange(wp.id, value);
                    }
                  }}
                />
              </label>
              <button
                type="button"
                aria-label={`move waypoint ${rowNumber} up`}
                disabled={index === 0}
                onClick={() => onMove(wp.id, "up")}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`move waypoint ${rowNumber} down`}
                disabled={index === waypoints.length - 1}
                onClick={() => onMove(wp.id, "down")}
              >
                ↓
              </button>
              <button
                type="button"
                aria-label={`delete waypoint ${rowNumber}`}
                onClick={() => onDelete(wp.id)}
              >
                ×
              </button>
            </li>
          );
        })}
        <li data-testid="auto-row-rtl">
          <span className="waypoint-index">{waypoints.length + 2}</span>
          <span style={{ color: "#9aa4b2" }}>rtl (terminal, auto)</span>
        </li>
      </ul>
    </div>
  );
}
