/**
 * Strict normalization of mavctl JSON payloads into NavWeave's canonical
 * bridge detail types.
 *
 * Rules (mirroring the current mavctl status/telemetry contract):
 * - unknown extra fields are ignored (forward compatible);
 * - known fields present with a wrong type reject the whole document;
 * - missing optional fields / health / mission blocks get canonical
 *   null/unknown fallbacks (old mavctl status remains accepted);
 * - malformed nested objects never reach the UI;
 * - failures throw a controlled `LocalHostError` with reason
 *   `invalid_mavctl_status` / `invalid_mavctl_telemetry` and never expose the
 *   raw payload, stack trace, local path, or binary path.
 */
import type {
  AttitudeDetail,
  BatteryDetail,
  EstimatorDetail,
  GpsDetail,
  HealthDetail,
  HomePositionDetail,
  MissionDetail,
  NormalizedLatLon,
  NormalizedTelemetry,
  PositionDetail,
  PrearmDetail,
  SensorsDetail,
  TelemetryDetail,
  VehicleStatusDetail,
  VelocityDetail,
} from "./types";
import { LocalHostError } from "./LocalHostMavctlClient";
import type { LatLon, VehicleStatus } from "../vehicle/types";

type Fail = () => never;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function invalidStatusError(): LocalHostError {
  return new LocalHostError(
    "invalid_mavctl_status",
    "mavctl returned an invalid status response",
    "verify the mavctl version or switch to Mock Mode",
    null,
    [],
  );
}

function invalidTelemetryError(): LocalHostError {
  return new LocalHostError(
    "invalid_mavctl_telemetry",
    "mavctl returned an invalid telemetry response",
    "verify the mavctl version or switch to Mock Mode",
    null,
    [],
  );
}

function failStatus(): never {
  throw invalidStatusError();
}

function failTelemetry(): never {
  throw invalidTelemetryError();
}

function readNullableString(
  record: Record<string, unknown>,
  key: string,
  fail: Fail,
): string | null {
  if (!hasOwn(record, key)) {
    return null;
  }
  const value = record[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    fail();
  }
  return value;
}

function readNullableBoolean(
  record: Record<string, unknown>,
  key: string,
  fail: Fail,
): boolean | null {
  if (!hasOwn(record, key)) {
    return null;
  }
  const value = record[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== "boolean") {
    fail();
  }
  return value;
}

function readNullableFinite(
  record: Record<string, unknown>,
  key: string,
  fail: Fail,
): number | null {
  if (!hasOwn(record, key)) {
    return null;
  }
  const value = record[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail();
  }
  return value;
}

function readNullableInteger(
  record: Record<string, unknown>,
  key: string,
  fail: Fail,
): number | null {
  if (!hasOwn(record, key)) {
    return null;
  }
  const value = record[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isInteger(value)) {
    fail();
  }
  return value;
}

function readNullableCoordinate(
  record: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  fail: Fail,
): number | null {
  const value = readNullableFinite(record, key, fail);
  if (value !== null && (value < min || value > max)) {
    fail();
  }
  return value;
}

function readRequiredCoordinate(
  record: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  fail: Fail,
): number {
  if (!hasOwn(record, key)) {
    fail();
  }
  const value = record[key];
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    fail();
  }
  return value;
}

// -- status sub-parsers -------------------------------------------------------

function defaultEstimator(): EstimatorDetail {
  return {
    status: "unknown",
    last_status: null,
    flags: [],
    flags_mask: null,
    velocity_variance: null,
    pos_horiz_variance: null,
    pos_vert_variance: null,
    compass_variance: null,
    terrain_alt_variance: null,
    airspeed_variance: null,
    age_s: null,
  };
}

function defaultSensors(): SensorsDetail {
  return {
    present: null,
    enabled: null,
    health: null,
    age_s: null,
  };
}

function defaultPrearm(): PrearmDetail {
  return {
    last_message: null,
    severity: null,
    age_s: null,
  };
}

function defaultHealth(): HealthDetail {
  return {
    estimator: defaultEstimator(),
    sensors: defaultSensors(),
    prearm: defaultPrearm(),
  };
}

function defaultMission(): MissionDetail {
  return {
    current_seq: null,
    total: null,
    state: null,
    mode: null,
    age_s: null,
  };
}

function parseEstimator(value: unknown, fail: Fail): EstimatorDetail {
  if (!isRecord(value)) {
    fail();
  }
  let status: "unknown" | "observed" = "unknown";
  if (hasOwn(value, "status")) {
    const rawStatus = value["status"];
    if (rawStatus !== "unknown" && rawStatus !== "observed") {
      fail();
    }
    status = rawStatus;
  }
  let lastStatus: "observed" | null = null;
  if (hasOwn(value, "last_status")) {
    const rawLast = value["last_status"];
    if (rawLast !== null && rawLast !== "observed") {
      fail();
    }
    lastStatus = rawLast;
  }
  let flags: string[] = [];
  if (hasOwn(value, "flags")) {
    const rawFlags = value["flags"];
    if (!Array.isArray(rawFlags)) {
      fail();
    }
    const parsedFlags: string[] = [];
    for (const flag of rawFlags) {
      if (typeof flag !== "string") {
        fail();
      }
      parsedFlags.push(flag);
    }
    flags = parsedFlags;
  }
  return {
    status,
    last_status: lastStatus,
    flags,
    flags_mask: readNullableInteger(value, "flags_mask", fail),
    velocity_variance: readNullableFinite(value, "velocity_variance", fail),
    pos_horiz_variance: readNullableFinite(value, "pos_horiz_variance", fail),
    pos_vert_variance: readNullableFinite(value, "pos_vert_variance", fail),
    compass_variance: readNullableFinite(value, "compass_variance", fail),
    terrain_alt_variance: readNullableFinite(value, "terrain_alt_variance", fail),
    airspeed_variance: readNullableFinite(value, "airspeed_variance", fail),
    age_s: readNullableFinite(value, "age_s", fail),
  };
}

function parseSensors(value: unknown, fail: Fail): SensorsDetail {
  if (!isRecord(value)) {
    fail();
  }
  return {
    present: readNullableInteger(value, "present", fail),
    enabled: readNullableInteger(value, "enabled", fail),
    health: readNullableInteger(value, "health", fail),
    age_s: readNullableFinite(value, "age_s", fail),
  };
}

function parsePrearm(value: unknown, fail: Fail): PrearmDetail {
  if (!isRecord(value)) {
    fail();
  }
  return {
    last_message: readNullableString(value, "last_message", fail),
    severity: readNullableInteger(value, "severity", fail),
    age_s: readNullableFinite(value, "age_s", fail),
  };
}

function parseHealth(
  record: Record<string, unknown>,
  fail: Fail,
): HealthDetail {
  if (!hasOwn(record, "health")) {
    return defaultHealth();
  }
  const raw = record["health"];
  if (!isRecord(raw)) {
    fail();
  }
  return {
    estimator: hasOwn(raw, "estimator")
      ? parseEstimator(raw["estimator"], fail)
      : defaultEstimator(),
    sensors: hasOwn(raw, "sensors")
      ? parseSensors(raw["sensors"], fail)
      : defaultSensors(),
    prearm: hasOwn(raw, "prearm")
      ? parsePrearm(raw["prearm"], fail)
      : defaultPrearm(),
  };
}

function parseMission(
  record: Record<string, unknown>,
  fail: Fail,
): MissionDetail {
  if (!hasOwn(record, "mission")) {
    return defaultMission();
  }
  const raw = record["mission"];
  if (!isRecord(raw)) {
    fail();
  }
  return {
    current_seq: readNullableInteger(raw, "current_seq", fail),
    total: readNullableInteger(raw, "total", fail),
    state: readNullableString(raw, "state", fail),
    mode: readNullableString(raw, "mode", fail),
    age_s: readNullableFinite(raw, "age_s", fail),
  };
}

function parseGpsDetail(value: unknown, fail: Fail): GpsDetail | null {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    fail();
  }
  return {
    fix_type: readNullableInteger(value, "fix_type", fail),
    fix_label: readNullableString(value, "fix_label", fail),
    satellites_visible: readNullableInteger(value, "satellites_visible", fail),
  };
}

function parseHomePositionDetail(
  value: unknown,
  fail: Fail,
): HomePositionDetail | null {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    fail();
  }
  return {
    lat_deg: readNullableCoordinate(value, "lat_deg", -90, 90, fail),
    lon_deg: readNullableCoordinate(value, "lon_deg", -180, 180, fail),
    alt_msl_m: readNullableFinite(value, "alt_msl_m", fail),
  };
}

function parseBatteryDetail(
  value: unknown,
  fail: Fail,
): BatteryDetail | null {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    fail();
  }
  return {
    voltage_v: readNullableFinite(value, "voltage_v", fail),
    current_a: readNullableFinite(value, "current_a", fail),
    remaining_pct: readNullableInteger(value, "remaining_pct", fail),
  };
}

function parseStatusPosition(value: unknown, fail: Fail): LatLon | null {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    fail();
  }
  return {
    lat_deg: readRequiredCoordinate(value, "lat_deg", -90, 90, fail),
    lon_deg: readRequiredCoordinate(value, "lon_deg", -180, 180, fail),
  };
}

function legacyGpsFromDetail(detail: GpsDetail | null): VehicleStatusDetail["gps"] {
  if (
    detail === null ||
    detail.fix_type === null ||
    detail.fix_label === null
  ) {
    return null;
  }
  return {
    fix_type: detail.fix_type,
    fix_label: detail.fix_label,
    ...(detail.satellites_visible !== null
      ? { satellites_visible: detail.satellites_visible }
      : {}),
  };
}

function legacyHomeFromDetail(
  detail: HomePositionDetail | null,
): NormalizedLatLon | null {
  if (
    detail === null ||
    detail.lat_deg === null ||
    detail.lon_deg === null
  ) {
    return null;
  }
  return {
    lat_deg: detail.lat_deg,
    lon_deg: detail.lon_deg,
    ...(detail.alt_msl_m !== null ? { alt_msl_m: detail.alt_msl_m } : {}),
  };
}

/**
 * Normalize and strictly validate `mavctl status --json`.
 * Throws a controlled `LocalHostError` (`invalid_mavctl_status`) on any
 * malformed top-level or nested field.
 */
export function normalizeVehicleStatus(value: unknown): VehicleStatusDetail {
  if (!isRecord(value)) {
    failStatus();
  }
  const connected = value["connected"];
  if (typeof connected !== "boolean") {
    failStatus();
  }

  const armed = readNullableBoolean(value, "armed", failStatus);
  const flight_mode = readNullableString(value, "flight_mode", failStatus);
  const connection_string = readNullableString(
    value,
    "connection_string",
    failStatus,
  );
  const system_id = readNullableInteger(value, "system_id", failStatus);
  const component_id = readNullableInteger(value, "component_id", failStatus);
  const last_heartbeat_ts = readNullableFinite(
    value,
    "last_heartbeat_ts",
    failStatus,
  );
  const heartbeat_age_s = readNullableFinite(
    value,
    "heartbeat_age_s",
    failStatus,
  );
  const system_status = readNullableString(value, "system_status", failStatus);
  const landed_state = readNullableString(value, "landed_state", failStatus);
  const relative_alt_m = readNullableFinite(
    value,
    "relative_alt_m",
    failStatus,
  );
  const telemetry_age_s = readNullableFinite(
    value,
    "telemetry_age_s",
    failStatus,
  );
  const gps_age_s = readNullableFinite(value, "gps_age_s", failStatus);
  const battery_age_s = readNullableFinite(value, "battery_age_s", failStatus);
  const home_position_age_s = readNullableFinite(
    value,
    "home_position_age_s",
    failStatus,
  );
  const landed_state_age_s = readNullableFinite(
    value,
    "landed_state_age_s",
    failStatus,
  );

  const position = hasOwn(value, "position")
    ? parseStatusPosition(value["position"], failStatus)
    : null;

  const gpsFromStatus = hasOwn(value, "gps")
    ? parseGpsDetail(value["gps"], failStatus)
    : null;
  const gpsFromCanonical = hasOwn(value, "gps_detail")
    ? parseGpsDetail(value["gps_detail"], failStatus)
    : null;
  const gps_detail = gpsFromCanonical ?? gpsFromStatus;

  const homeFromStatus = hasOwn(value, "home_position")
    ? parseHomePositionDetail(value["home_position"], failStatus)
    : null;
  const homeFromCanonical = hasOwn(value, "home_position_detail")
    ? parseHomePositionDetail(value["home_position_detail"], failStatus)
    : null;
  const home_position_detail = homeFromCanonical ?? homeFromStatus;

  const battery = hasOwn(value, "battery")
    ? parseBatteryDetail(value["battery"], failStatus)
    : null;

  const health = parseHealth(value, failStatus);
  const mission = parseMission(value, failStatus);

  return {
    connected,
    armed,
    flight_mode,
    gps: legacyGpsFromDetail(gps_detail),
    gps_detail,
    home_position: legacyHomeFromDetail(home_position_detail),
    home_position_detail,
    position,
    relative_alt_m,
    battery,
    health,
    mission,
    connection_string,
    system_id,
    component_id,
    last_heartbeat_ts,
    heartbeat_age_s,
    system_status,
    landed_state,
    telemetry_age_s,
    gps_age_s,
    battery_age_s,
    home_position_age_s,
    landed_state_age_s,
  };
}

// -- telemetry -----------------------------------------------------------------

function parsePositionDetail(
  value: unknown,
  fail: Fail,
): PositionDetail | null {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    fail();
  }
  return {
    lat_deg: readNullableCoordinate(value, "lat_deg", -90, 90, fail),
    lon_deg: readNullableCoordinate(value, "lon_deg", -180, 180, fail),
    alt_msl_m: readNullableFinite(value, "alt_msl_m", fail),
    relative_alt_m: readNullableFinite(value, "relative_alt_m", fail),
  };
}

function parseAttitudeDetail(
  value: unknown,
  fail: Fail,
): AttitudeDetail {
  if (!isRecord(value)) {
    fail();
  }
  return {
    roll_deg: readNullableFinite(value, "roll_deg", fail),
    pitch_deg: readNullableFinite(value, "pitch_deg", fail),
    yaw_deg: readNullableFinite(value, "yaw_deg", fail),
  };
}

function parseVelocityDetail(
  value: unknown,
  fail: Fail,
): VelocityDetail {
  if (!isRecord(value)) {
    fail();
  }
  return {
    vx_ms: readNullableFinite(value, "vx_ms", fail),
    vy_ms: readNullableFinite(value, "vy_ms", fail),
    vz_ms: readNullableFinite(value, "vz_ms", fail),
    groundspeed_ms: readNullableFinite(value, "groundspeed_ms", fail),
    heading_deg: readNullableFinite(value, "heading_deg", fail),
  };
}

/**
 * Normalize and strictly validate `mavctl telemetry --json`.
 * Throws a controlled `LocalHostError` (`invalid_mavctl_telemetry`).
 */
export function normalizeTelemetry(value: unknown): NormalizedTelemetry {
  if (!isRecord(value)) {
    failTelemetry();
  }

  let positionFromStatus: PositionDetail | null = null;
  let positionStatusKeys = { alt: false, rel: false };
  if (hasOwn(value, "position")) {
    const rawPosition = value["position"];
    if (rawPosition !== null && isRecord(rawPosition)) {
      positionStatusKeys = {
        alt: hasOwn(rawPosition, "alt_msl_m"),
        rel: hasOwn(rawPosition, "relative_alt_m"),
      };
    }
    positionFromStatus = parsePositionDetail(rawPosition, failTelemetry);
  }

  const canonicalPositionPresent = hasOwn(value, "position_detail");
  const positionFromCanonical = canonicalPositionPresent
    ? parsePositionDetail(value["position_detail"], failTelemetry)
    : null;
  const positionDetail = canonicalPositionPresent
    ? positionFromCanonical
    : positionFromStatus;

  let legacyPosition: NormalizedTelemetry["position"] = null;
  let outPositionDetail: PositionDetail | null | undefined;
  if (positionDetail === null) {
    if (canonicalPositionPresent) {
      outPositionDetail = null;
    }
  } else if (
    positionDetail.lat_deg !== null &&
    positionDetail.lon_deg !== null
  ) {
    const includeAlt = canonicalPositionPresent || positionStatusKeys.alt;
    const includeRel = canonicalPositionPresent || positionStatusKeys.rel;
    legacyPosition = {
      lat_deg: positionDetail.lat_deg,
      lon_deg: positionDetail.lon_deg,
      ...(includeAlt ? { alt_msl_m: positionDetail.alt_msl_m } : {}),
      ...(includeRel ? { relative_alt_m: positionDetail.relative_alt_m } : {}),
    };
    if (canonicalPositionPresent) {
      outPositionDetail = positionDetail;
    }
  } else {
    legacyPosition = null;
    outPositionDetail = positionDetail;
  }

  let timestamp: number | null | undefined;
  if (hasOwn(value, "timestamp")) {
    timestamp = readNullableFinite(value, "timestamp", failTelemetry);
  }

  let attitude: AttitudeDetail | undefined;
  if (hasOwn(value, "attitude")) {
    attitude = parseAttitudeDetail(value["attitude"], failTelemetry);
  }

  let velocity: VelocityDetail | undefined;
  if (hasOwn(value, "velocity")) {
    velocity = parseVelocityDetail(value["velocity"], failTelemetry);
  }

  const normalized: NormalizedTelemetry = { position: legacyPosition };
  if (outPositionDetail !== undefined) {
    normalized.position_detail = outPositionDetail;
  }
  if (timestamp !== undefined) {
    normalized.timestamp = timestamp;
  }
  if (attitude !== undefined) {
    normalized.attitude = attitude;
  }
  if (velocity !== undefined) {
    normalized.velocity = velocity;
  }
  return normalized;
}

// -- safe view-model adapters --------------------------------------------------

function lenientFinite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function lenientCoordinate(
  value: unknown,
  min: number,
  max: number,
): number | null {
  const parsed = lenientFinite(value);
  return parsed !== null && parsed >= min && parsed <= max ? parsed : null;
}

function lenientPosition(value: unknown): PositionDetail | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    lat_deg: lenientCoordinate(value["lat_deg"], -90, 90),
    lon_deg: lenientCoordinate(value["lon_deg"], -180, 180),
    alt_msl_m: lenientFinite(value["alt_msl_m"]),
    relative_alt_m: lenientFinite(value["relative_alt_m"]),
  };
}

function lenientAttitude(value: unknown): AttitudeDetail | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    roll_deg: lenientFinite(value["roll_deg"]),
    pitch_deg: lenientFinite(value["pitch_deg"]),
    yaw_deg: lenientFinite(value["yaw_deg"]),
  };
}

function lenientVelocity(value: unknown): VelocityDetail | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    vx_ms: lenientFinite(value["vx_ms"]),
    vy_ms: lenientFinite(value["vy_ms"]),
    vz_ms: lenientFinite(value["vz_ms"]),
    groundspeed_ms: lenientFinite(value["groundspeed_ms"]),
    heading_deg: lenientFinite(value["heading_deg"]),
  };
}

/** Safe telemetry view-model extraction for the UI (never throws). */
export function toTelemetryDetail(value: unknown): TelemetryDetail {
  const record = isRecord(value) ? value : null;
  if (record === null) {
    return {
      position: null,
      timestamp: null,
      attitude: null,
      velocity: null,
    };
  }
  const canonical = hasOwn(record, "position_detail")
    ? lenientPosition(record["position_detail"])
    : null;
  const position =
    canonical ?? lenientPosition(record["position"]);
  return {
    position,
    timestamp: lenientFinite(record["timestamp"]),
    attitude: lenientAttitude(record["attitude"]),
    velocity: lenientVelocity(record["velocity"]),
  };
}

/** Canonical honest-unknown detail used when status is unavailable/invalid. */
export function unknownVehicleStatusDetail(): VehicleStatusDetail {
  return {
    connected: false,
    armed: null,
    flight_mode: null,
    gps: null,
    gps_detail: null,
    home_position: null,
    home_position_detail: null,
    position: null,
    relative_alt_m: null,
    battery: null,
    health: defaultHealth(),
    mission: defaultMission(),
    connection_string: null,
    system_id: null,
    component_id: null,
    last_heartbeat_ts: null,
    heartbeat_age_s: null,
    system_status: null,
    landed_state: null,
    telemetry_age_s: null,
    gps_age_s: null,
    battery_age_s: null,
    home_position_age_s: null,
    landed_state_age_s: null,
  };
}

/**
 * Convert a legacy/mock/unknown or already-normalized status into the
 * canonical detail type. Malformed input fails closed to honest unknown.
 */
export function toVehicleStatusDetail(
  value: VehicleStatus | VehicleStatusDetail | null,
): VehicleStatusDetail {
  if (value === null) {
    return unknownVehicleStatusDetail();
  }
  try {
    return normalizeVehicleStatus(value);
  } catch {
    return unknownVehicleStatusDetail();
  }
}
