/**
 * Waypoint list: the derived mission sequence is shown with auto-generated
 * `takeoff`/`rtl` rows visible and clearly labelled; editing applies to the
 * planner waypoints (which the mission derives from). Input guards reject
 * non-finite, out-of-range, or non-positive altitude values at the planner
 * level and surface the reason via `plannerError`.
 */
import { useState, type CSSProperties } from "react";

import { MAX_PLANNER_WAYPOINTS, type PlannerWaypoint } from "../mission/transforms";

const DECIMAL_DRAFT_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Parse a draft string only when it is a complete decimal number. Empty or
 * whitespace strings and intermediate states ("-", "+", ".", "1e") return
 * null so they are never coerced to 0 or committed prematurely.
 */
function parseCompleteDraft(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || !DECIMAL_DRAFT_PATTERN.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

interface DraftNumberInputProps {
  /** Last committed valid value from planner state. */
  value: number;
  ariaLabel: string;
  onCommitValue(next: number): void;
  style?: CSSProperties;
}

/**
 * Per-character editable numeric input for lat / lon / hold / radius:
 * - keeps raw text as a local draft while typing (supports "", "-", "-35.");
 * - commits only complete finite decimal numbers through planner guards
 *   (invalid values are still rejected by usePlanner and surfaced there);
 * - on blur, discards any uncommitted/invalid draft and restores the last
 *   committed valid `value`.
 */
function DraftNumberInput({
  value,
  ariaLabel,
  onCommitValue,
  style,
}: DraftNumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={draft ?? String(value)}
      aria-label={ariaLabel}
      style={style}
      onChange={(event) => {
        const raw = event.target.value;
        setDraft(raw);
        const parsed = parseCompleteDraft(raw);
        if (parsed !== null) {
          onCommitValue(parsed);
        }
      }}
      onBlur={() => {
        setDraft(null);
      }}
    />
  );
}

export interface WaypointListProps {
  waypoints: readonly PlannerWaypoint[];
  globalAltitudeM: number;
  selectedWaypointId: string | null;
  plannerError?: string | null;
  onGlobalAltitudeChange(altitudeM: number): void;
  onAltitudeChange(waypointId: string, altitudeM: number): void;
  onHoldChange(waypointId: string, holdS: number): void;
  onAcceptRadiusChange(waypointId: string, acceptRadiusM: number): void;
  onLatChange?(waypointId: string, latDeg: number): void;
  onLonChange?(waypointId: string, lonDeg: number): void;
  onMove(waypointId: string, direction: "up" | "down"): void;
  onDelete(waypointId: string): void;
}

export function WaypointList({
  waypoints,
  globalAltitudeM,
  selectedWaypointId,
  plannerError = null,
  onGlobalAltitudeChange,
  onAltitudeChange,
  onHoldChange,
  onAcceptRadiusChange,
  onLatChange,
  onLonChange,
  onMove,
  onDelete,
}: WaypointListProps) {
  return (
    <div className="panel" data-testid="waypoint-list">
      <h2>Mission items</h2>
      <p style={{ margin: "0 0 0.4rem", fontSize: "0.8rem", color: "#9aa4b2" }} data-testid="waypoint-count">
        waypoints: {waypoints.length} / {MAX_PLANNER_WAYPOINTS} (global altitude syncs takeoff and all waypoints; rtl unchanged)
      </p>
      <label style={{ display: "block", marginBottom: "0.4rem" }}>
        global altitude (m)
        <input
          type="number"
          min={0.1}
          step={1}
          value={globalAltitudeM}
          aria-label="global altitude"
          onChange={(event) => onGlobalAltitudeChange(Number(event.target.value))}
        />
      </label>
      {plannerError !== null && (
        <p className="validation-list" data-testid="planner-error" style={{ margin: "0 0 0.4rem" }}>
          {plannerError}
        </p>
      )}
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
              style={selected ? { outline: "1px solid #c678dd", flexWrap: "wrap" } : { flexWrap: "wrap" }}
              data-testid={`waypoint-row-${rowNumber}`}
            >
              <span className="waypoint-index">{rowNumber}</span>
              <span>waypoint</span>
              {onLatChange !== undefined && (
                <label>
                  lat
                  <DraftNumberInput
                    value={wp.latDeg}
                    ariaLabel={`waypoint ${rowNumber} latitude`}
                    style={{ width: "6.5rem" }}
                    onCommitValue={(latDeg) => onLatChange(wp.id, latDeg)}
                  />
                </label>
              )}
              {onLonChange !== undefined && (
                <label>
                  lon
                  <DraftNumberInput
                    value={wp.lonDeg}
                    ariaLabel={`waypoint ${rowNumber} longitude`}
                    style={{ width: "6.5rem" }}
                    onCommitValue={(lonDeg) => onLonChange(wp.id, lonDeg)}
                  />
                </label>
              )}
              <label>
                alt
                <input
                  type="number"
                  min={0.1}
                  step={1}
                  value={wp.altitudeM}
                  aria-label={`waypoint ${rowNumber} altitude`}
                  onChange={(event) => onAltitudeChange(wp.id, Number(event.target.value))}
                />
              </label>
              <label>
                hold
                <DraftNumberInput
                  value={wp.holdS}
                  ariaLabel={`waypoint ${rowNumber} hold seconds`}
                  onCommitValue={(holdS) => onHoldChange(wp.id, holdS)}
                />
              </label>
              <label>
                radius
                <DraftNumberInput
                  value={wp.acceptRadiusM}
                  ariaLabel={`waypoint ${rowNumber} acceptance radius`}
                  onCommitValue={(acceptRadiusM) =>
                    onAcceptRadiusChange(wp.id, acceptRadiusM)
                  }
                />
              </label>
              <button
                type="button"
                aria-label={`move waypoint ${rowNumber} up`}
                onClick={() => onMove(wp.id, "up")}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`move waypoint ${rowNumber} down`}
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
