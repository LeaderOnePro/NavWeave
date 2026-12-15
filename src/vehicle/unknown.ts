/**
 * Honest unknown vehicle state. Local Dry-Run Mode uses this whenever the
 * Local Host cannot provide `mavctl status --json`; it must never fall back
 * to plausible-looking mock data.
 */
import type { VehicleStatus } from "./types";

export const UNKNOWN_VEHICLE_STATUS: VehicleStatus = {
  connected: false,
  armed: null,
  flight_mode: null,
  gps: null,
  home_position: null,
  position: null,
  relative_altitude_m: null,
  battery: null,
  prearm: null,
  mission: null,
  health: {
    estimator: { status: "unknown", age_s: null },
  },
};
