/** Unified Local Host error envelope (see docs/LOCAL_HOST_BRIDGE.md). */
import type {
  HostErrorDetail,
  HostErrorReason,
  HostErrorResponse,
} from "./protocol";

export function hostError(
  reason: HostErrorReason,
  message: string,
  hint: string,
  extra: Omit<Partial<HostErrorDetail>, "reason" | "message" | "hint"> = {},
): HostErrorDetail {
  return { reason, message, hint, ...extra };
}

export function errorResponse(error: HostErrorDetail): HostErrorResponse {
  return { ok: false, error };
}
