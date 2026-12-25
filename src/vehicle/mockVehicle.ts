/**
 * Deterministic mock vehicle state for the planning POC. The UI must always
 * label this as `Mode: Mock` — nothing here is a live vehicle.
 */
import type { VehicleStatus } from "./types";

export interface MockVehicleToggles {
  connected: boolean;
  gpsReady: boolean;
  healthObserved: boolean;
  /** Optional stale-health mock switch; defaults to false. */
  healthStale?: boolean;
}

export const DEFAULT_MOCK_TOGGLES: MockVehicleToggles = {
  connected: true,
  gpsReady: true,
  healthObserved: true,
  healthStale: false,
};

const MOCK_HOME = { lat_deg: -35.363262, lon_deg: 149.165237 };

export function createMockVehicleStatus(
  toggles: MockVehicleToggles = DEFAULT_MOCK_TOGGLES,
): VehicleStatus {
  const connected = toggles.connected;
  const estimator =
    !connected || !toggles.healthObserved
      ? { status: "unknown", age_s: null }
      : toggles.healthStale === true
        ? { status: "stale", age_s: 12.5 }
        : { status: "observed", age_s: 0.4 };
  return {
    connected,
    armed: connected ? false : null,
    flight_mode: connected ? "GUIDED" : null,
    gps: connected && toggles.gpsReady
      ? { fix_type: 6, fix_label: "rtk_fixed" }
      : connected
        ? { fix_type: 0, fix_label: "no_gps" }
        : null,
    home_position: connected ? MOCK_HOME : null,
    position: connected ? MOCK_HOME : null,
    relative_altitude_m: connected ? 0 : null,
    battery: connected
      ? { remaining_pct: 87, voltage_v: 12.4 }
      : null,
    prearm: connected
      ? {
          status: "not_run",
          message: "prearm diagnostics are not run in Mock Mode",
        }
      : null,
    mission: connected
      ? { current: 0, total: 0, state: "idle" }
      : null,
    health: {
      estimator,
    },
  };
}
