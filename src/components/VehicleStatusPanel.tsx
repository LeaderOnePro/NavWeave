/** Vehicle status panel. Always shows the bridge mode — Mock must never be
 * mistaken for a live vehicle. Freshness is descriptive only; the panel never
 * emits a "healthy" or "ready" conclusion. */
import {
  classifyHealthFreshness,
  type BatteryInfo,
  type LatLon,
  type MissionProgress,
  type PrearmInfo,
  type VehicleStatus,
} from "../vehicle/types";

export interface VehicleStatusPanelProps {
  mode: "mock" | "local";
  status: VehicleStatus;
  /** Honest local-mode note, e.g. `status unavailable: reason=...`. */
  note?: string | null;
  /** Manual refresh (local mode); no aggressive polling. */
  onRefresh?: () => void;
  refreshing?: boolean;
}

function formatLatLon(value: LatLon | null): string {
  if (value === null) {
    return "n/a";
  }
  return `${value.lat_deg.toFixed(6)}, ${value.lon_deg.toFixed(6)}`;
}

function formatRelativeAltitude(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "n/a";
  }
  return `${value.toFixed(1)} m`;
}

function formatBattery(battery: BatteryInfo | null | undefined): string {
  if (battery === null || battery === undefined) {
    return "n/a";
  }
  const parts: string[] = [];
  if (
    typeof battery.remaining_pct === "number" &&
    Number.isFinite(battery.remaining_pct)
  ) {
    parts.push(`${battery.remaining_pct.toFixed(0)}%`);
  }
  if (
    typeof battery.voltage_v === "number" &&
    Number.isFinite(battery.voltage_v)
  ) {
    parts.push(`${battery.voltage_v.toFixed(2)} V`);
  }
  return parts.length > 0 ? parts.join(" / ") : "n/a";
}

function formatPrearm(prearm: PrearmInfo | null | undefined): string {
  if (prearm === null || prearm === undefined) {
    return "n/a";
  }
  const parts: string[] = [];
  if (typeof prearm.status === "string" && prearm.status !== "") {
    parts.push(prearm.status);
  }
  if (typeof prearm.message === "string" && prearm.message !== "") {
    parts.push(prearm.message);
  }
  if (prearm.checks !== undefined && prearm.checks.length > 0) {
    parts.push(prearm.checks.join(", "));
  }
  return parts.length > 0 ? parts.join(" — ") : "n/a";
}

function formatMission(mission: MissionProgress | null | undefined): string {
  if (mission === null || mission === undefined) {
    return "n/a";
  }
  const current =
    typeof mission.current === "number" ? String(mission.current) : "?";
  const total = typeof mission.total === "number" ? String(mission.total) : "?";
  const state =
    typeof mission.state === "string" && mission.state !== ""
      ? mission.state
      : "unknown";
  return `current=${current} total=${total} state=${state}`;
}

export function VehicleStatusPanel({
  mode,
  status,
  note,
  onRefresh,
  refreshing = false,
}: VehicleStatusPanelProps) {
  const freshness = classifyHealthFreshness(
    status.health.estimator.status,
    status.health.estimator.age_s,
  );
  const freshnessLabel =
    freshness === "never_observed" ? "never observed" : freshness;
  const ageText =
    status.health.estimator.age_s === null
      ? ""
      : `, ${status.health.estimator.age_s}s`;

  return (
    <div className="panel" data-testid="vehicle-status-panel">
      <h2>Vehicle</h2>
      <p style={{ margin: "0 0 0.4rem" }}>
        Mode: <strong data-testid="bridge-mode">{mode === "mock" ? "Mock" : "Local dry-run"}</strong>
      </p>
      {note !== undefined && note !== null && (
        <p
          data-testid="vehicle-status-note"
          style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "#9aa4b2" }}
        >
          {note}
        </p>
      )}
      {mode === "local" && onRefresh !== undefined && (
        <p style={{ margin: "0 0 0.4rem" }}>
          <button
            type="button"
            data-testid="refresh-vehicle-status-button"
            disabled={refreshing}
            onClick={onRefresh}
          >
            {refreshing ? "Refreshing…" : "Refresh vehicle status"}
          </button>
        </p>
      )}
      <ul className="waypoint-list status-list" style={{ fontSize: "0.85rem" }}>
        <li data-testid="status-connected">
          connected: {status.connected ? "yes (connected)" : "no (disconnected)"}
        </li>
        <li data-testid="status-armed">
          armed: {status.armed === null ? "unknown" : status.armed ? "ARMED" : "disarmed"}
        </li>
        <li data-testid="status-mode">flight mode: {status.flight_mode ?? "n/a"}</li>
        <li data-testid="status-gps">
          gps: {status.gps ? `${status.gps.fix_label} (fix ${status.gps.fix_type})` : "n/a"}
        </li>
        <li data-testid="status-home">
          home: {formatLatLon(status.home_position)}
        </li>
        <li data-testid="status-position">
          current position: {formatLatLon(status.position)}
        </li>
        <li data-testid="status-relative-altitude">
          relative altitude: {formatRelativeAltitude(status.relative_altitude_m)}
        </li>
        <li data-testid="status-battery">
          battery: {formatBattery(status.battery)}
        </li>
        <li data-testid="status-health">
          health: estimator={status.health.estimator.status}{" "}
          <span data-testid="status-health-freshness">
            ({freshnessLabel}{ageText})
          </span>
        </li>
        <li data-testid="status-prearm">
          prearm: {formatPrearm(status.prearm)}
        </li>
        <li data-testid="status-mission">
          mission: {formatMission(status.mission)}
        </li>
      </ul>
    </div>
  );
}
