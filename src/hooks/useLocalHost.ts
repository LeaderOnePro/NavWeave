/**
 * Local Host health/status probe for the browser Local Dry-Run Mode.
 * Requests are same-origin `/api/*` (Vite dev proxy) and never spawn a
 * process from the browser.
 */
import { useCallback, useEffect, useState } from "react";

import {
  LOCAL_HOST_UNAVAILABLE_HINT,
  LocalHostError,
  LocalHostMavctlClient,
} from "../bridge/LocalHostMavctlClient";
import type { HostHealth } from "../host/protocol";
import type { VehicleStatus } from "../vehicle/types";

export interface UseLocalHostResult {
  health: HostHealth | null;
  healthError: LocalHostError | null;
  status: VehicleStatus | null;
  statusError: LocalHostError | null;
  busy: boolean;
  refresh(): void;
}

export function useLocalHost(active: boolean): UseLocalHostResult {
  const [refreshToken, setRefreshToken] = useState(0);
  const [health, setHealth] = useState<HostHealth | null>(null);
  const [healthError, setHealthError] = useState<LocalHostError | null>(null);
  const [status, setStatus] = useState<VehicleStatus | null>(null);
  const [statusError, setStatusError] = useState<LocalHostError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active) {
      setHealth(null);
      setHealthError(null);
      setStatus(null);
      setStatusError(null);
      setBusy(false);
      return;
    }

    let cancelled = false;
    const client = new LocalHostMavctlClient();
    setBusy(true);
    setHealthError(null);
    setStatusError(null);

    void (async () => {
      try {
        const nextHealth = await client.health();
        if (cancelled) {
          return;
        }
        setHealth(nextHealth);
        try {
          const nextStatus = await client.getStatus();
          if (!cancelled) {
            setStatus(nextStatus);
          }
        } catch (error) {
          if (!cancelled) {
            setStatus(null);
            setStatusError(toLocalHostError(error));
          }
        }
      } catch (error) {
        if (!cancelled) {
          setHealth(null);
          setStatus(null);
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

  return { health, healthError, status, statusError, busy, refresh };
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
