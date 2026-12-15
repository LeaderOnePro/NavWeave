/**
 * Browser-side client for the NavWeave Local Host.
 *
 * Browser-safe by design: it only uses `fetch` and shared wire types — it
 * must never import Node built-ins. The host process lives in `src/host/`
 * and is started separately (`pnpm host`); the browser reaches it through
 * the Vite dev proxy as same-origin `/api/*`.
 */
import type {
  HostDryRunResponse,
  HostErrorResponse,
  HostHealth,
  HostStatusResponse,
  HostTelemetryResponse,
} from "../host/protocol";
import type { MissionV1 } from "../mission/types";
import type { Telemetry, VehicleStatus } from "../vehicle/types";
import { parseChecks } from "./dryRun";
import { normalizeTelemetry, normalizeVehicleStatus } from "./normalize";
import type { DryRunCheck, DryRunResult, MavctlClient } from "./types";

export const LOCAL_HOST_UNAVAILABLE_HINT =
  "start the local host (pnpm host) and retry, or switch to Mock Mode";

/** A Local Host failure with its mavctl-shaped reason/hint preserved. */
export class LocalHostError extends Error {
  constructor(
    readonly reason: string,
    message: string,
    readonly hint: string,
    readonly exitCode: number | null,
    readonly checks: DryRunCheck[],
  ) {
    super(message);
    this.name = "LocalHostError";
  }

  toDryRunResult(): DryRunResult {
    return {
      ok: false,
      exit_code: this.exitCode ?? -1,
      reason: this.reason,
      message: this.message,
      hint: this.hint,
      checks: this.checks,
    };
  }
}

export interface LocalHostMavctlClientOptions {
  /** Base URL of the Local Host. Default "" = same-origin via Vite proxy. */
  readonly baseUrl?: string;
  /** Test seam. */
  readonly fetchImpl?: typeof fetch;
  /** Per-request timeout in ms. Default 35 s (host mavctl timeout is 30 s). */
  readonly timeoutMs?: number;
}

export class LocalHostMavctlClient implements MavctlClient {
  readonly mode = "local" as const;

  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: LocalHostMavctlClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
    this.fetchImpl =
      options.fetchImpl ??
      ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 35_000;
  }

  /** Health probe; throws `LocalHostError` when the host is unreachable. */
  async health(): Promise<HostHealth> {
    try {
      const response = await this.request("/api/health");
      const body = await readJson(response);
      if (!response.ok) {
        throw this.errorFromEnvelope(body, response.status);
      }
      if (!isHostHealth(body)) {
        throw invalidResponse("health");
      }
      return body;
    } catch (error) {
      throw this.toHostError(error, "health");
    }
  }

  async getStatus(): Promise<VehicleStatus> {
    try {
      const response = await this.request("/api/mavctl/status");
      const body = await readJson(response);
      if (!response.ok) {
        throw this.errorFromEnvelope(body, response.status);
      }
      if (!isStatusResponse(body)) {
        throw invalidResponse("status");
      }
      return normalizeVehicleStatus(body.status);
    } catch (error) {
      throw this.toHostError(error, "status");
    }
  }

  async getTelemetry(): Promise<Telemetry> {
    try {
      const response = await this.request("/api/mavctl/telemetry");
      const body = await readJson(response);
      if (!response.ok) {
        throw this.errorFromEnvelope(body, response.status);
      }
      if (!isTelemetryResponse(body)) {
        throw invalidResponse("telemetry");
      }
      return normalizeTelemetry(body.telemetry);
    } catch (error) {
      throw this.toHostError(error, "telemetry");
    }
  }

  async validateMissionDryRun(mission: MissionV1): Promise<DryRunResult> {
    try {
      const response = await this.request("/api/mavctl/mission/dry-run", {
        method: "POST",
        body: JSON.stringify({ mission }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        return this.errorFromEnvelope(body, response.status).toDryRunResult();
      }
      if (!isDryRunResponse(body)) {
        throw invalidResponse("dry-run");
      }
      return normalizeDryRunResult(body.result);
    } catch (error) {
      return this.toHostError(error, "dry-run").toDryRunResult();
    }
  }

  private async request(
    path: string,
    init: { readonly method?: "GET" | "POST"; readonly body?: string } = {},
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = { accept: "application/json" };
      if (init.body !== undefined) {
        headers["content-type"] = "application/json";
      }
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method ?? "GET",
        headers,
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private errorFromEnvelope(body: unknown, status: number): LocalHostError {
    if (isHostErrorResponse(body)) {
      return new LocalHostError(
        body.error.reason,
        body.error.message,
        body.error.hint,
        body.error.exit_code ?? null,
        body.error.checks ?? [],
      );
    }
    return new LocalHostError(
      status >= 500 ? "local_host_unavailable" : "mavctl_failed",
      `local host returned HTTP ${status}`,
      LOCAL_HOST_UNAVAILABLE_HINT,
      null,
      [],
    );
  }

  private toHostError(error: unknown, context: string): LocalHostError {
    if (error instanceof LocalHostError) {
      return error;
    }
    if (isAbortError(error)) {
      return new LocalHostError(
        "local_host_unavailable",
        `local host ${context} request timed out`,
        LOCAL_HOST_UNAVAILABLE_HINT,
        null,
        [],
      );
    }
    if (error instanceof SyntaxError) {
      return new LocalHostError(
        "mavctl_failed",
        `local host returned invalid JSON for ${context}`,
        "verify that the local host is running this NavWeave version",
        null,
        [],
      );
    }
    return new LocalHostError(
      "local_host_unavailable",
      `local host unavailable while requesting ${context}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      LOCAL_HOST_UNAVAILABLE_HINT,
      null,
      [],
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHostHealth(value: unknown): value is HostHealth {
  return (
    isRecord(value) &&
    value["mode"] === "local-host-dry-run" &&
    typeof value["host"] === "string" &&
    value["dryRunOnly"] === true &&
    typeof value["mavctlAvailable"] === "boolean" &&
    value["mavctlPath"] === null
  );
}

function isHostErrorResponse(value: unknown): value is HostErrorResponse {
  if (
    !isRecord(value) ||
    value["ok"] !== false ||
    !isRecord(value["error"])
  ) {
    return false;
  }
  const error = value["error"];
  return (
    typeof error["reason"] === "string" &&
    typeof error["message"] === "string" &&
    typeof error["hint"] === "string"
  );
}

function isStatusResponse(value: unknown): value is HostStatusResponse {
  return isRecord(value) && value["ok"] === true && isRecord(value["status"]);
}

function isTelemetryResponse(value: unknown): value is HostTelemetryResponse {
  return (
    isRecord(value) && value["ok"] === true && isRecord(value["telemetry"])
  );
}

function isDryRunResponse(value: unknown): value is HostDryRunResponse {
  return isRecord(value) && value["ok"] === true && isRecord(value["result"]);
}

function invalidResponse(context: string): LocalHostError {
  return new LocalHostError(
    "mavctl_failed",
    `unexpected ${context} response from the local host`,
    "verify that the local host is running this NavWeave version",
    null,
    [],
  );
}

function normalizeDryRunResult(value: unknown): DryRunResult {
  const record = isRecord(value) ? value : {};
  return {
    ok: record["ok"] === true,
    exit_code:
      typeof record["exit_code"] === "number" ? record["exit_code"] : -1,
    reason: typeof record["reason"] === "string" ? record["reason"] : null,
    message:
      typeof record["message"] === "string"
        ? record["message"]
        : "local host returned an empty dry-run result",
    hint: typeof record["hint"] === "string" ? record["hint"] : null,
    checks: parseChecks(record["checks"]),
  };
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === "") {
    return null;
  }
  return JSON.parse(text) as unknown;
}
