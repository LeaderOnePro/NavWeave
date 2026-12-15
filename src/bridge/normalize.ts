/**
 * Normalization of mavctl JSON payloads into NavWeave's closed types.
 * mavctl is the shape authority; these helpers only fill safe defaults for
 * missing/partial fields so the UI never renders `undefined`.
 */
import type { Telemetry, VehicleStatus } from "../vehicle/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeVehicleStatus(value: unknown): VehicleStatus {
  const parsed = (isRecord(value) ? value : {}) as Partial<VehicleStatus>;
  return {
    connected: parsed.connected ?? false,
    armed: parsed.armed ?? null,
    flight_mode: parsed.flight_mode ?? null,
    gps: parsed.gps ?? null,
    home_position: parsed.home_position ?? null,
    position: parsed.position ?? null,
    health: parsed.health ?? {
      estimator: { status: "unknown", age_s: null },
    },
  };
}

export function normalizeTelemetry(value: unknown): Telemetry {
  const parsed = (isRecord(value) ? value : {}) as Partial<Telemetry>;
  return { position: parsed.position ?? null };
}
