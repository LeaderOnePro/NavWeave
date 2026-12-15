/**
 * Local Host health/status probe for the browser Local Dry-Run Mode.
 * Requests are same-origin `/api/*` (Vite dev proxy) and never spawn a
 * process from the browser. Status comes from `/api/mavctl/status` and
 * telemetry from `/api/mavctl/telemetry`; a telemetry failure does not
 * fabricate data — the status is shown as returned, or an honest unknown
 * state is used when status itself is unavailable.
 */
import { useCallback, useEffect, useState } from "react";

import {
  LOCAL_HOST_UNAVAILABLE_HINT,
  LocalHostError,
  LocalHostMavctlClient,
} from "../bridge/LocalHostMavctlClient";
import type { HostHealth } from "../host/protocol";
import type { Telemetry, VehicleStatus } from "../vehicle/types";

export interface UseLocalHostResult {
  health: HostHealth | null;
  healthError: LocalHostError | null;
  status: VehicleStatus | null;
  statusError: LocalHostError | null;
  telemetry: Telemetry | null;
  telemetryError: LocalHostError | null;
  busy: boolean;
  refresh(): void;
}

export function useLocalHost(active: boolean): UseLocalHostResult {
  const [refreshToken, setRefreshToken] = useState(0);
  const [health, setHealth] = useState<HostHealth | null>(null);
  const [healthError, setHealthError] = useState<LocalHostError | null>(null);
  const [status, setStatus] = useState<VehicleStatus | null>(null);
  const [statusError, setStatusError] = useState<LocalHostError | null>(null);
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [telemetryError, setTelemetryError] = useState<LocalHostError | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active) {
      setHealth(null);
      setHealthError(null);
      setStatus(null);
      setStatusError(null);
      setTelemetry(null);
      setTelemetryError(null);
      setBusy(false);
      return;
    }

    let cancelled = false;
    const client = new LocalHostMavctlClient();
    setBusy(true);
    setHealthError(null);
    setStatusError(null);
    setTelemetryError(null);

    void (async () => {
      try {
        const nextHealth = await client.health();
        if (cancelled) {
          return;
        }
        setHealth(nextHealth);

        const [statusResult, telemetryResult] = await Promise.allSettled([
          client.getStatus(),
          client.getTelemetry(),
        ]);
        if (cancelled) {
          return;
        }

        let nextTelemetry: Telemetry | null = null;
        if (telemetryResult.status === "fulfilled") {
          nextTelemetry = telemetryResult.value;
          setTelemetry(nextTelemetry);
          setTelemetryError(null);
        } else {
          setTelemetry(null);
          setTelemetryError(toLocalHostError(telemetryResult.reason));
        }

        if (statusResult.status === "fulfilled") {
          const baseStatus = statusResult.value;
          // Telemetry is a fallback for a missing status position; status
          // fields are never invented when the host did not provide them.
          const position = baseStatus.position ?? nextTelemetry?.position ?? null;
          setStatus({ ...baseStatus, position });
          setStatusError(null);
        } else {
          setStatus(null);
          setStatusError(toLocalHostError(statusResult.reason));
        }
      } catch (error) {
        if (!cancelled) {
          setHealth(null);
          setStatus(null);
          setTelemetry(null);
          setHealthError(toLocalHostError(error));
        }
      } finally {
        if (!cancelled) {
          setBusy(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [active, refreshToken]);

  const refresh = useCallback(() => {
    setRefreshToken((token) => token + 1);
  }, []);

  return {
    health,
    healthError,
    status,
    statusError,
    telemetry,
    telemetryError,
    busy,
    refresh,
  };
}

function toLocalHostError(error: unknown): LocalHostError {
  if (error instanceof LocalHostError) {
    return error;
  }
  return new LocalHostError(
    "local_host_unavailable",
    error instanceof Error ? error.message : String(error),
    LOCAL_HOST_UNAVAILABLE_HINT,
    null,
    [],
  );
}
