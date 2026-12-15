/**
 * Wire protocol between the browser UI and the NavWeave Local Host.
 *
 * Browser-safe by design: this module only declares types/constants and
 * must never import Node built-ins. The host server lives in
 * `src/host/server.ts`; the browser client lives in
 * `src/bridge/LocalHostMavctlClient.ts`.
 */
import type { DryRunCheck, DryRunResult } from "../bridge/types";
import type { MissionIssue } from "../mission/types";
import type { Telemetry, VehicleStatus } from "../vehicle/types";

export const LOCAL_HOST_MODE = "local-host-dry-run" as const;

/**
 * Operational failures use the four documented reasons
 * (`mavctl_unavailable`, `local_host_unavailable`, `mavctl_failed`,
 * `invalid_mission`). The routing reasons are protocol-level only.
 */
export type HostErrorReason =
  | "mavctl_unavailable"
  | "local_host_unavailable"
  | "mavctl_failed"
  | "invalid_mission"
  | "not_found"
  | "method_not_allowed"
  | "forbidden_origin";

export interface HostErrorDetail {
  reason: HostErrorReason;
  message: string;
  hint: string;
  /** mavctl's own reason token, preserved when the failure came from mavctl. */
  mavctl_reason?: string;
  exit_code?: number;
  checks?: DryRunCheck[];
  /** mavctl's structured `error.detail` object, preserved verbatim. */
  detail?: unknown;
  /** Mission validation issues for `invalid_mission`. */
  issues?: MissionIssue[];
}

export interface HostErrorResponse {
  ok: false;
  error: HostErrorDetail;
}

export interface HostHealth {
  mode: typeof LOCAL_HOST_MODE;
  host: string;
  dryRunOnly: true;
  mavctlAvailable: boolean;
  /** Always null: the host never exposes the resolved binary path. */
  mavctlPath: null;
}

export interface HostStatusResponse {
  ok: true;
  status: VehicleStatus;
}

export interface HostTelemetryResponse {
  ok: true;
  telemetry: Telemetry;
}

export interface HostDryRunResponse {
  ok: true;
  result: DryRunResult;
}

export interface HostDryRunRequest {
  mission: unknown;
}
