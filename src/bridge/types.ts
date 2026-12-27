/**
 * mavctl bridge contracts. The bridge is the ONLY layer allowed to invoke
 * the mavctl binary, and in v0 the only invocation is
 * `mission upload <file> --confirm --dry-run --json` plus the read-only
 * `status --json` / `telemetry --json`. See docs/MAVCTL_CONTRACT.md.
 */
import type { MissionV1 } from "../mission/types";
import type {
  GpsInfo,
  LatLon,
  Telemetry,
  VehicleStatus,
} from "../vehicle/types";

export type BridgeMode = "mock" | "local";

// -- vehicle status / telemetry detail contracts ------------------------------
//
// `src/vehicle/types.ts` is the legacy UI-facing subset and is intentionally
// left untouched. These bridge detail types extend it structurally so the
// normalized objects remain assignable to the legacy `VehicleStatus` /
// `Telemetry` interfaces while carrying the full current mavctl contract.

/** Display-only freshness threshold for estimator observations (seconds). */
export const HEALTH_FRESH_MAX_AGE_S = 5;

export type HealthFreshness = "fresh" | "stale" | "never_observed";

/**
 * Classify estimator observation freshness for display only. NavWeave never
 * derives a health verdict: `observed` only means a report arrived, never
 * that the estimator is healthy or the vehicle is safe.
 */
export function classifyHealthFreshness(
  estimatorStatus: string,
  ageS: number | null,
): HealthFreshness {
  if (ageS === null || !Number.isFinite(ageS)) {
    return "never_observed";
  }
  if (estimatorStatus !== "observed") {
    return "stale";
  }
  if (ageS < 0 || ageS > HEALTH_FRESH_MAX_AGE_S) {
    return "stale";
  }
  return "fresh";
}

/**
 * Advance a status-reported observation age (seconds) by the local monotonic
 * time elapsed since that status snapshot was received. Unknown (null or
 * non-finite) ages stay unknown; negative ages are preserved and never become
 * fresh as time advances.
 */
export function advanceObservationAgeS(
  reportedAgeS: number | null,
  elapsedS: number,
): number | null {
  if (reportedAgeS === null || !Number.isFinite(reportedAgeS)) {
    return null;
  }
  if (reportedAgeS < 0) {
    return reportedAgeS;
  }
  if (!Number.isFinite(elapsedS) || elapsedS <= 0) {
    return reportedAgeS;
  }
  return reportedAgeS + elapsedS;
}

export interface GpsDetail {
  fix_type: number | null;
  fix_label: string | null;
  satellites_visible: number | null;
}

export interface NormalizedGps extends GpsInfo {
  satellites_visible?: number | null;
}

export interface HomePositionDetail {
  lat_deg: number | null;
  lon_deg: number | null;
  alt_msl_m: number | null;
}

export interface NormalizedLatLon extends LatLon {
  alt_msl_m?: number | null;
}

export interface BatteryDetail {
  voltage_v: number | null;
  current_a: number | null;
  remaining_pct: number | null;
}

export interface EstimatorDetail {
  status: "unknown" | "observed";
  last_status: "observed" | null;
  flags: string[];
  flags_mask: number | null;
  velocity_variance: number | null;
  pos_horiz_variance: number | null;
  pos_vert_variance: number | null;
  compass_variance: number | null;
  terrain_alt_variance: number | null;
  airspeed_variance: number | null;
  age_s: number | null;
}

export interface SensorsDetail {
  present: number | null;
  enabled: number | null;
  health: number | null;
  age_s: number | null;
}

export interface PrearmDetail {
  last_message: string | null;
  severity: number | null;
  age_s: number | null;
}

export interface HealthDetail {
  estimator: EstimatorDetail;
  sensors: SensorsDetail;
  prearm: PrearmDetail;
}

export interface MissionDetail {
  current_seq: number | null;
  total: number | null;
  state: string | null;
  mode: string | null;
  age_s: number | null;
}

export interface PositionDetail {
  lat_deg: number | null;
  lon_deg: number | null;
  alt_msl_m: number | null;
  relative_alt_m: number | null;
}

export interface AttitudeDetail {
  roll_deg: number | null;
  pitch_deg: number | null;
  yaw_deg: number | null;
}

export interface VelocityDetail {
  vx_ms: number | null;
  vy_ms: number | null;
  vz_ms: number | null;
  groundspeed_ms: number | null;
  heading_deg: number | null;
}

/** Full normalized status carrying the current mavctl status contract. */
export type VehicleStatusDetail = Omit<
  VehicleStatus,
  "gps" | "home_position" | "health"
> & {
  gps: NormalizedGps | null;
  gps_detail: GpsDetail | null;
  home_position: NormalizedLatLon | null;
  home_position_detail: HomePositionDetail | null;
  relative_alt_m: number | null;
  battery: BatteryDetail | null;
  health: HealthDetail;
  mission: MissionDetail;
  connection_string: string | null;
  system_id: number | null;
  component_id: number | null;
  last_heartbeat_ts: number | null;
  heartbeat_age_s: number | null;
  system_status: string | null;
  landed_state: string | null;
  /**
   * Age (seconds) of the telemetry stream as reported by `mavctl status
   * --json`. NavWeave only advances this reported age locally; it does not
   * independently verify telemetry timestamps.
   */
  telemetry_age_s: number | null;
  gps_age_s: number | null;
  battery_age_s: number | null;
  home_position_age_s: number | null;
  landed_state_age_s: number | null;
};

/** Normalized telemetry that stays assignable to the legacy `Telemetry`. */
export type NormalizedTelemetry = Omit<Telemetry, "position"> & {
  position:
    | (LatLon & {
        alt_msl_m?: number | null;
        relative_alt_m?: number | null;
      })
    | null;
  position_detail?: PositionDetail | null;
  timestamp?: number | null;
  attitude?: AttitudeDetail | null;
  velocity?: VelocityDetail | null;
};

/** View model for telemetry (current position / relative altitude). */
export interface TelemetryDetail {
  position: PositionDetail | null;
  timestamp: number | null;
  attitude: AttitudeDetail | null;
  velocity: VelocityDetail | null;
}

/** One mavctl guard check line (`detail.checks` entries). */
export interface DryRunCheck {
  name: string;
  passed: boolean;
  detail: string;
}

/** Normalized dry-run outcome across mock and local bridges. */
export interface DryRunResult {
  /** true = guards passed and mavctl WOULD execute the upload (nothing was sent). */
  ok: boolean;
  exit_code: number;
  /** mavctl `reason` token (e.g. mission_requires_disarmed) — null on success. */
  reason: string | null;
  message: string;
  hint: string | null;
  checks: DryRunCheck[];
}

export interface MavctlClient {
  readonly mode: BridgeMode;
  getStatus(): Promise<VehicleStatus>;
  getTelemetry(): Promise<Telemetry>;
  validateMissionDryRun(mission: MissionV1): Promise<DryRunResult>;
}

/** Mock scenarios the development panel can cycle through. */
export type MockScenario =
  | "pass"
  | "mission_requires_disarmed"
  | "ground_state_stale"
  | "not_connected"
  | "invalid_mission";
