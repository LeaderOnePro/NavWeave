/** Vehicle status types mirroring mavctl's `status --json` shape (subset). */

export interface GpsInfo {
  fix_type: number;
  fix_label: string;
}

export interface LatLon {
  lat_deg: number;
  lon_deg: number;
}

export interface BatteryInfo {
  remaining_pct?: number | null;
  voltage_v?: number | null;
}

export interface PrearmInfo {
  status?: string | null;
  message?: string | null;
  checks?: readonly string[];
}

export interface MissionProgress {
  current?: number | null;
  total?: number | null;
  state?: string | null;
}

export interface VehicleStatus {
  connected: boolean;
  armed: boolean | null;
  flight_mode: string | null;
  gps: GpsInfo | null;
  home_position: LatLon | null;
  position: LatLon | null;
  relative_altitude_m?: number | null;
  battery?: BatteryInfo | null;
  prearm?: PrearmInfo | null;
  mission?: MissionProgress | null;
  health: {
    estimator: {
      status: string;
      age_s: number | null;
    };
  };
}

export interface Telemetry {
  position: LatLon | null;
}

export type BridgeMode = "mock" | "local";

export type HealthFreshness = "fresh" | "stale" | "never_observed";

export const HEALTH_FRESH_MAX_AGE_S = 5;

/**
 * Classify estimator freshness for display only. This never asserts that the
 * vehicle is healthy or ready — mavctl remains the safety authority.
 */
export function classifyHealthFreshness(
  estimatorStatus: string,
  ageS: number | null,
): HealthFreshness {
  if (estimatorStatus === "stale") {
    return "stale";
  }
  if (
    estimatorStatus === "unknown" ||
    ageS === null ||
    !Number.isFinite(ageS)
  ) {
    return "never_observed";
  }
  if (ageS > HEALTH_FRESH_MAX_AGE_S) {
    return "stale";
  }
  return "fresh";
}
