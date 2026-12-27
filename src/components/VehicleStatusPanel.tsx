/** Vehicle status panel: planning context only.
 *
 * Always shows the bridge mode — Mock must never be mistaken for a live
 * vehicle. Health/telemetry freshness is descriptive only; unknown or stale
 * data is never presented as healthy, ready, safe, or realtime. This panel
 * is not an execution control surface and renders no command buttons.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { toTelemetryDetail, toVehicleStatusDetail } from "../bridge/normalize";
import {
  HEALTH_FRESH_MAX_AGE_S,
  advanceObservationAgeS,
  classifyHealthFreshness,
  type BatteryDetail,
  type GpsDetail,
  type HomePositionDetail,
  type MissionDetail,
  type PrearmDetail,
  type TelemetryDetail,
  type VehicleStatusDetail,
} from "../bridge/types";
import type { Telemetry, VehicleStatus } from "../vehicle/types";

export interface VehicleStatusPanelProps {
  mode: "mock" | "local";
  status: VehicleStatus | VehicleStatusDetail;
  /** Current position / relative altitude come from telemetry.position. */
  telemetry?: Telemetry | TelemetryDetail | null;
  /** Honest local-mode note, e.g. `status unavailable: reason=...`. */
  note?: string | null;
}

/** Local display refresh cadence for advancing reported observation ages. */
const AGE_TICK_MS = 100;

/**
 * Fail-closed jump added to the fallback monotonic clock when the wall clock
 * moves backwards. It exceeds the freshness threshold so an existing
 * observation becomes stale immediately instead of staying fresh longer.
 */
const FALLBACK_ROLLBACK_JUMP_MS = (HEALTH_FRESH_MAX_AGE_S + 1) * 1000;

interface FallbackClockState {
  lastWallMs: number;
  monotonicMs: number;
}

interface MonotonicClockReading {
  nowMs: number;
  /** Next committed fallback state, or null when performance.now is used. */
  fallback: FallbackClockState | null;
}

/**
 * Monotonic local clock for aging status-reported ages. Wall-clock changes
 * (including rollback) must never make a stale observation look fresh. The
 * normal path uses performance.now(); when that is unavailable the wall
 * clock is projected onto a monotonic timeline and backward jumps fail closed
 * by advancing past the freshness threshold.
 */
function readMonotonicClock(
  previous: FallbackClockState | null,
): MonotonicClockReading {
  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  ) {
    return { nowMs: performance.now(), fallback: null };
  }
  const wallMs = Date.now();
  if (previous === null) {
    return {
      nowMs: wallMs,
      fallback: { lastWallMs: wallMs, monotonicMs: wallMs },
    };
  }
  if (wallMs >= previous.lastWallMs) {
    const monotonicMs =
      previous.monotonicMs + (wallMs - previous.lastWallMs);
    return {
      nowMs: monotonicMs,
      fallback: { lastWallMs: wallMs, monotonicMs },
    };
  }
  const monotonicMs = previous.monotonicMs + FALLBACK_ROLLBACK_JUMP_MS;
  return {
    nowMs: monotonicMs,
    fallback: { lastWallMs: wallMs, monotonicMs },
  };
}

interface StatusSnapshotBaseline {
  status: VehicleStatus | VehicleStatusDetail;
  mode: VehicleStatusPanelProps["mode"];
  receivedAtMs: number;
  /** True when the mode changed without a new status snapshot arriving. */
  invalidated: boolean;
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatLatLon(lat: number | null, lon: number | null): string {
  if (!isFiniteNumber(lat) || !isFiniteNumber(lon)) {
    return "n/a";
  }
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

function formatGps(detail: GpsDetail | null): string {
  if (detail === null) {
    return "n/a";
  }
  if (
    detail.fix_type === null &&
    detail.fix_label === null &&
    detail.satellites_visible === null
  ) {
    return "n/a";
  }
  const label = detail.fix_label ?? "unknown";
  const fix = detail.fix_type === null ? "n/a" : String(detail.fix_type);
  const sats =
    detail.satellites_visible === null
      ? "n/a"
      : String(detail.satellites_visible);
  return `${label} (fix ${fix}, sats ${sats})`;
}

function formatHome(detail: HomePositionDetail | null): string {
  if (detail === null) {
    return "n/a";
  }
  const coords = formatLatLon(detail.lat_deg, detail.lon_deg);
  if (coords === "n/a") {
    return "n/a";
  }
  return isFiniteNumber(detail.alt_msl_m)
    ? `${coords} (alt ${detail.alt_msl_m.toFixed(1)} m)`
    : coords;
}

function formatRelativeAltitude(value: number | null | undefined): string {
  if (!isFiniteNumber(value)) {
    return "n/a";
  }
  return `${value.toFixed(1)} m`;
}

function formatBattery(battery: BatteryDetail | null): string {
  if (battery === null) {
    return "n/a";
  }
  const parts: string[] = [];
  if (isFiniteNumber(battery.voltage_v)) {
    parts.push(`${battery.voltage_v.toFixed(2)} V`);
  }
  if (isFiniteNumber(battery.current_a)) {
    parts.push(`${battery.current_a.toFixed(2)} A`);
  }
  if (isFiniteNumber(battery.remaining_pct) && battery.remaining_pct >= 0) {
    parts.push(`${battery.remaining_pct}%`);
  }
  return parts.length > 0 ? parts.join(" / ") : "n/a";
}

function formatPrearm(prearm: PrearmDetail): string {
  if (prearm.last_message === null || prearm.last_message === "") {
    return "n/a";
  }
  const parts = [prearm.last_message];
  if (prearm.severity !== null) {
    parts.push(`severity=${prearm.severity}`);
  }
  if (isFiniteNumber(prearm.age_s)) {
    parts.push(`age ${prearm.age_s.toFixed(1)}s`);
  }
  return parts.join(" ");
}

function formatMission(mission: MissionDetail): string {
  const allMissing =
    mission.current_seq === null &&
    mission.total === null &&
    mission.state === null &&
    mission.mode === null &&
    mission.age_s === null;
  if (allMissing) {
    return "n/a";
  }
  const current =
    mission.current_seq === null ? "n/a" : String(mission.current_seq);
  const total = mission.total === null ? "n/a" : String(mission.total);
  const state =
    mission.state === null || mission.state === "" ? "unknown" : mission.state;
  const mode = mission.mode === null || mission.mode === "" ? "n/a" : mission.mode;
  const age = isFiniteNumber(mission.age_s)
    ? `${mission.age_s.toFixed(1)}s`
    : "n/a";
  return `current=${current} total=${total} state=${state} mode=${mode} age=${age}`;
}

function formatTelemetryFreshness(
  connected: boolean,
  ageS: number | null,
  hasTelemetry: boolean,
  invalidated: boolean,
): string {
  if (!connected) {
    return "cached (link down)";
  }
  if (!hasTelemetry) {
    return "age n/a (no telemetry)";
  }
  if (!isFiniteNumber(ageS)) {
    return "age n/a";
  }
  if (invalidated || ageS < 0 || ageS > HEALTH_FRESH_MAX_AGE_S) {
    return `stale (${ageS.toFixed(1)}s)`;
  }
  return `fresh (${ageS.toFixed(1)}s)`;
}

export function VehicleStatusPanel({
  mode,
  status,
  telemetry = null,
  note,
}: VehicleStatusPanelProps) {
  const detail = toVehicleStatusDetail(status);
  const telemetryDetail = toTelemetryDetail(telemetry);
  const estimator = detail.health.estimator;

  // Baseline only moves when a new status snapshot arrives. A plain rerender
  // with the same snapshot keeps aging from the original receipt time, and a
  // mode change without a new snapshot invalidates it instead of rebasing it
  // to "now".
  const fallbackClockRef = useRef<FallbackClockState | null>(null);
  const clock = readMonotonicClock(fallbackClockRef.current);
  const nowMs = clock.nowMs;
  const snapshotRef = useRef<StatusSnapshotBaseline | null>(null);
  const committedSnapshot = snapshotRef.current;
  let snapshot: StatusSnapshotBaseline;
  if (committedSnapshot === null || committedSnapshot.status !== status) {
    snapshot = {
      status,
      mode,
      receivedAtMs: nowMs,
      invalidated: false,
    };
  } else if (committedSnapshot.mode !== mode) {
    snapshot = { ...committedSnapshot, mode, invalidated: true };
  } else {
    snapshot = committedSnapshot;
  }

  // Commit the baseline and fallback-clock state after the render commits so
  // an abandoned concurrent render can never pollute the committed snapshot.
  useLayoutEffect(() => {
    fallbackClockRef.current = clock.fallback;
    snapshotRef.current = snapshot;
  });

  const elapsedMs = nowMs - snapshot.receivedAtMs;
  const elapsedS =
    elapsedMs >= 0 ? elapsedMs / 1000 : FALLBACK_ROLLBACK_JUMP_MS / 1000;
  const invalidated = snapshot.invalidated;

  const estimatorAgeS = advanceObservationAgeS(estimator.age_s, elapsedS);
  const telemetryAgeS = advanceObservationAgeS(
    detail.telemetry_age_s,
    elapsedS,
  );

  // Re-render periodically while there is a live numeric age to advance so
  // freshness can transition from fresh to stale without network polling.
  const [, setTick] = useState(0);
  const shouldTick =
    detail.connected &&
    (isFiniteNumber(estimator.age_s) || isFiniteNumber(detail.telemetry_age_s));
  useEffect(() => {
    if (!shouldTick) {
      return;
    }
    const timer = window.setInterval(() => {
      setTick((value) => value + 1);
    }, AGE_TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [shouldTick]);

  const freshness = classifyHealthFreshness(estimator.status, estimatorAgeS);
  // A disconnected link turns any "fresh" observation into cached history;
  // a snapshot from a previous mode is likewise never shown as fresh.
  const effectiveFreshness =
    freshness === "fresh" && (!detail.connected || invalidated)
      ? "stale"
      : freshness;
  const freshnessLabel =
    effectiveFreshness === "fresh"
      ? "fresh observation"
      : effectiveFreshness === "stale"
        ? "stale cached"
        : "never observed";
  const linkNote =
    !detail.connected && freshness === "fresh" ? ", link down" : "";
  const healthAgeText = isFiniteNumber(estimatorAgeS)
    ? `, age ${estimatorAgeS.toFixed(1)}s`
    : ", age n/a";

  const gpsDetail: GpsDetail | null =
    detail.gps_detail ??
    (detail.gps === null
      ? null
      : {
          fix_type: detail.gps.fix_type,
          fix_label: detail.gps.fix_label,
          satellites_visible: detail.gps.satellites_visible ?? null,
        });
  const homeDetail: HomePositionDetail | null =
    detail.home_position_detail ??
    (detail.home_position === null
      ? null
      : {
          lat_deg: detail.home_position.lat_deg,
          lon_deg: detail.home_position.lon_deg,
          alt_msl_m: detail.home_position.alt_msl_m ?? null,
        });

  const position = telemetryDetail.position;
  const hasTelemetryObservation =
    position !== null &&
    ((isFiniteNumber(position.lat_deg) && isFiniteNumber(position.lon_deg)) ||
      isFiniteNumber(position.relative_alt_m));
  const currentPositionText =
    position === null
      ? "n/a"
      : formatLatLon(position.lat_deg, position.lon_deg);
  const relativeAltitudeText = formatRelativeAltitude(
    position?.relative_alt_m,
  );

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
      <ul className="waypoint-list" style={{ fontSize: "0.85rem" }}>
        <li data-testid="status-connected">
          connected: {detail.connected ? "yes" : "no (disconnected)"}
        </li>
        <li data-testid="status-armed">
          armed: {detail.armed === null ? "unknown" : detail.armed ? "ARMED" : "disarmed"}
        </li>
        <li data-testid="status-mode">mode: {detail.flight_mode ?? "n/a"}</li>
        <li data-testid="status-gps">gps: {formatGps(gpsDetail)}</li>
        <li data-testid="status-home">home: {formatHome(homeDetail)}</li>
        <li data-testid="status-position">
          current position: {currentPositionText}
        </li>
        <li data-testid="status-relative-altitude">
          relative altitude: {relativeAltitudeText}
        </li>
        <li data-testid="status-telemetry-freshness">
          telemetry freshness:{" "}
          {formatTelemetryFreshness(
            detail.connected,
            telemetryAgeS,
            hasTelemetryObservation,
            invalidated,
          )}
        </li>
        <li data-testid="status-battery">
          battery: {formatBattery(detail.battery)}
        </li>
        <li data-testid="status-health">
          health: estimator={estimator.status}{" "}
          <span data-testid="status-health-freshness">
            ({freshnessLabel}
            {linkNote}
            {healthAgeText})
          </span>
        </li>
        <li data-testid="status-prearm">
          prearm: {formatPrearm(detail.health.prearm)}
        </li>
        <li data-testid="status-mission">
          mission: {formatMission(detail.mission)}
        </li>
      </ul>
      <p style={{ margin: "0.4rem 0 0", fontSize: "0.75rem", color: "#9aa4b2" }}>
        Planning context only. Health observations are observe-only; unknown or
        stale data is not a health verdict. Telemetry freshness reflects the
        age reported by status, not an independently verified telemetry
        timestamp.
      </p>
    </div>
  );
}
