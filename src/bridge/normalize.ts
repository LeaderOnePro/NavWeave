/**
 * Normalization of mavctl JSON payloads into NavWeave's closed types.
 * mavctl is the shape authority; these helpers only fill safe defaults for
 * missing/partial fields so the UI never renders `undefined`.
 */
import type {
  BatteryInfo,
  LatLon,
  MissionProgress,
  PrearmInfo,
  Telemetry,
  VehicleStatus,
} from "../vehicle/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeLatLon(value: unknown): LatLon | null {
  if (!isRecord(value)) {
    return null;
  }
  const lat = finiteNumber(value["lat_deg"]);
  const lon = finiteNumber(value["lon_deg"]);
  if (
    lat === null ||
    lon === null ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  return { lat_deg: lat, lon_deg: lon };
}

function normalizeBattery(value: unknown): BatteryInfo | null {
  if (isRecord(value)) {
    const remaining = finiteNumber(
      value["remaining_pct"] ?? value["remaining"] ?? value["percent"],
    );
    const voltage = finiteNumber(value["voltage_v"] ?? value["voltage"]);
    if (remaining === null && voltage === null) {
      return null;
    }
    return {
      ...(remaining !== null ? { remaining_pct: remaining } : {}),
      ...(voltage !== null ? { voltage_v: voltage } : {}),
    };
  }
  const remaining = finiteNumber(value);
  return remaining === null ? null : { remaining_pct: remaining };
}

function normalizePrearm(value: unknown): PrearmInfo | null {
  if (typeof value === "string") {
    return { status: value };
  }
  if (!isRecord(value)) {
    return null;
  }
  const status =
    typeof value["status"] === "string"
      ? value["status"]
      : typeof value["state"] === "string"
        ? value["state"]
        : null;
  const message =
    typeof value["message"] === "string" ? value["message"] : null;
  const rawChecks = value["checks"];
  const checks = Array.isArray(rawChecks)
    ? rawChecks.filter((entry): entry is string => typeof entry === "string")
    : undefined;
  if (status === null && message === null && checks === undefined) {
    return null;
  }
  return {
    ...(status !== null ? { status } : {}),
    ...(message !== null ? { message } : {}),
    ...(checks !== undefined ? { checks } : {}),
  };
}

function normalizeMissionProgress(value: unknown): MissionProgress | null {
  if (!isRecord(value)) {
    return null;
  }
  const current = finiteNumber(value["current"] ?? value["current_index"]);
  const total = finiteNumber(value["total"] ?? value["count"]);
  const state =
    typeof value["state"] === "string"
      ? value["state"]
      : typeof value["status"] === "string"
        ? value["status"]
        : null;
  if (current === null && total === null && state === null) {
    return null;
  }
  return {
    ...(current !== null ? { current } : {}),
    ...(total !== null ? { total } : {}),
    ...(state !== null ? { state } : {}),
  };
}

export function normalizeVehicleStatus(value: unknown): VehicleStatus {
  const parsed = (isRecord(value) ? value : {}) as Record<string, unknown>;
  const health = isRecord(parsed["health"]) ? parsed["health"] : {};
  const estimator = isRecord(health["estimator"])
    ? health["estimator"]
    : {};
  const estimatorStatus =
    typeof estimator["status"] === "string" ? estimator["status"] : "unknown";
  const estimatorAge = finiteNumber(estimator["age_s"]);
  const gps = isRecord(parsed["gps"]) ? parsed["gps"] : null;
  return {
    connected: parsed["connected"] === true,
    armed:
      typeof parsed["armed"] === "boolean" ? parsed["armed"] : null,
    flight_mode:
      typeof parsed["flight_mode"] === "string"
        ? parsed["flight_mode"]
        : null,
    gps:
      gps === null
        ? null
        : {
            fix_type: finiteNumber(gps["fix_type"]) ?? 0,
            fix_label:
              typeof gps["fix_label"] === "string"
                ? gps["fix_label"]
                : "unknown",
          },
    home_position: normalizeLatLon(parsed["home_position"]),
    position: normalizeLatLon(parsed["position"]),
    relative_altitude_m: finiteNumber(
      parsed["relative_altitude_m"] ?? parsed["relative_alt_m"],
    ),
    battery: normalizeBattery(parsed["battery"]),
    prearm: normalizePrearm(
      parsed["prearm"] ?? parsed["prearm_diagnostic"] ?? parsed["prearm_checks"],
    ),
    mission: normalizeMissionProgress(
      parsed["mission"] ?? parsed["mission_progress"],
    ),
    health: {
      estimator: {
        status: estimatorStatus,
        age_s: estimatorAge,
      },
    },
  };
}

export function normalizeTelemetry(value: unknown): Telemetry {
  const parsed = (isRecord(value) ? value : {}) as Record<string, unknown>;
  return { position: normalizeLatLon(parsed["position"]) };
}
