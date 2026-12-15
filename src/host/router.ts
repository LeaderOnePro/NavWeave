/**
 * Local Host HTTP surface. Exactly four routes are served:
 *
 *   GET  /api/health
 *   GET  /api/mavctl/status
 *   GET  /api/mavctl/telemetry
 *   POST /api/mavctl/mission/dry-run
 *
 * Everything else is 404/405. No CORS headers are ever emitted; requests
 * carrying a non-loopback browser Origin are rejected.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import { normalizeMission } from "../mission/validation";
import {
  isLoopbackHostname,
  MAX_REQUEST_BODY_BYTES,
} from "./config";
import { errorResponse, hostError } from "./errors";
import type { MavctlRunner } from "./mavctlRunner";
import {
  LOCAL_HOST_MODE,
  type HostDryRunResponse,
  type HostErrorDetail,
  type HostHealth,
  type HostStatusResponse,
  type HostTelemetryResponse,
} from "./protocol";

export interface HostRouterContext {
  readonly host: string;
  readonly runner: MavctlRunner;
}

interface HostRoute {
  readonly method: "GET" | "POST";
  handle(
    context: HostRouterContext,
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void>;
}

const ROUTES: ReadonlyMap<string, HostRoute> = new Map([
  ["/api/health", { method: "GET", handle: handleHealth }],
  ["/api/mavctl/status", { method: "GET", handle: handleStatus }],
  ["/api/mavctl/telemetry", { method: "GET", handle: handleTelemetry }],
  ["/api/mavctl/mission/dry-run", { method: "POST", handle: handleDryRun }],
]);

export function createRequestHandler(
  context: HostRouterContext,
): (request: IncomingMessage, response: ServerResponse) => void {
  return (request, response) => {
    void handleRequest(context, request, response).catch((error: unknown) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      sendError(
        response,
        500,
        hostError(
          "mavctl_failed",
          `local host request failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
          "check the local host logs",
        ),
      );
    });
  };
}

async function handleRequest(
  context: HostRouterContext,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = parseRequestUrl(request);
  if (url === null) {
    sendError(
      response,
      400,
      hostError(
        "invalid_mission",
        "malformed request URL",
        "use one of the documented /api routes",
      ),
    );
    return;
  }

  if (!isAllowedOrigin(request.headers.origin)) {
    sendError(
      response,
      403,
      hostError(
        "forbidden_origin",
        "cross-origin requests are not allowed",
        "use the Vite dev proxy or a loopback origin",
      ),
    );
    return;
  }

  const route = ROUTES.get(url.pathname);
  if (route === undefined) {
    sendError(
      response,
      404,
      hostError(
        "not_found",
        `no route for ${url.pathname}`,
        "Local Host serves only /api/health, /api/mavctl/status, /api/mavctl/telemetry and /api/mavctl/mission/dry-run",
      ),
    );
    return;
  }

  if (request.method !== route.method) {
    response.setHeader("allow", route.method);
    sendError(
      response,
      405,
      hostError(
        "method_not_allowed",
        `${request.method ?? "unknown"} is not allowed for ${url.pathname}`,
        `use ${route.method}`,
      ),
    );
    return;
  }

  await route.handle(context, request, response);
}

async function handleHealth(
  context: HostRouterContext,
  _request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const mavctlAvailable = await context.runner.isAvailable();
  const body: HostHealth = {
    mode: LOCAL_HOST_MODE,
    host: context.host,
    dryRunOnly: true,
    mavctlAvailable,
    mavctlPath: null,
  };
  sendJson(response, 200, body);
}

async function handleStatus(
  context: HostRouterContext,
  _request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const result = await context.runner.getStatus();
  if (!result.ok) {
    sendError(response, statusForError(result.error), result.error);
    return;
  }
  const body: HostStatusResponse = { ok: true, status: result.value };
  sendJson(response, 200, body);
}

async function handleTelemetry(
  context: HostRouterContext,
  _request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const result = await context.runner.getTelemetry();
  if (!result.ok) {
    sendError(response, statusForError(result.error), result.error);
    return;
  }
  const body: HostTelemetryResponse = { ok: true, telemetry: result.value };
  sendJson(response, 200, body);
}

async function handleDryRun(
  context: HostRouterContext,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const contentType = (request.headers["content-type"] ?? "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    sendError(
      response,
      415,
      hostError(
        "invalid_mission",
        "Content-Type must be application/json",
        'POST {"mission": <Mission JSON v1>}',
      ),
    );
    return;
  }

  let text: string;
  try {
    text = await readRequestBody(request, MAX_REQUEST_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      sendError(
        response,
        413,
        hostError(
          "invalid_mission",
          "request body exceeds the 1 MiB limit",
          "send a Mission JSON v1 document under 1 MiB",
        ),
      );
      return;
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    sendError(
      response,
      400,
      hostError(
        "invalid_mission",
        `invalid JSON: ${
          error instanceof Error ? error.message : String(error)
        }`,
        'send {"mission": <Mission JSON v1>}',
      ),
    );
    return;
  }

  if (!isRecord(parsed)) {
    sendError(
      response,
      400,
      hostError(
        "invalid_mission",
        "request body must be a JSON object",
        'send {"mission": <Mission JSON v1>}',
      ),
    );
    return;
  }
  const keys = Object.keys(parsed);
  if (keys.length !== 1 || keys[0] !== "mission") {
    sendError(
      response,
      400,
      hostError(
        "invalid_mission",
        'request body must contain exactly one key: "mission"',
        'send {"mission": <Mission JSON v1>}',
      ),
    );
    return;
  }

  const { issues, mission } = normalizeMission(parsed["mission"]);
  if (issues.length > 0 || mission === null) {
    const first = issues[0];
    sendError(
      response,
      400,
      hostError(
        "invalid_mission",
        `mission JSON rejected: ${issues.length} validation issue(s)`,
        first === undefined
          ? "fix the Mission JSON v1 document"
          : `${first.path} ${first.message}`,
        { issues },
      ),
    );
    return;
  }

  const result = await context.runner.validateMissionDryRun(mission);
  if (!result.ok) {
    sendError(response, statusForError(result.error), result.error);
    return;
  }
  const body: HostDryRunResponse = { ok: true, result: result.value };
  sendJson(response, 200, body);
}

function parseRequestUrl(request: IncomingMessage): URL | null {
  try {
    return new URL(request.url ?? "/", "http://127.0.0.1");
  } catch {
    return null;
  }
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (origin === undefined) {
    return true;
  }
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return false;
    }
    return isLoopbackHostname(url.hostname);
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class RequestBodyTooLargeError extends Error {
  constructor() {
    super("request body exceeds the local host limit");
    this.name = "RequestBodyTooLargeError";
  }
}

function readRequestBody(
  request: IncomingMessage,
  limit: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => {
      if (tooLarge) {
        return;
      }
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (tooLarge) {
        reject(new RequestBodyTooLargeError());
        return;
      }
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", reject);
  });
}

function statusForError(error: HostErrorDetail): number {
  switch (error.reason) {
    case "mavctl_unavailable":
    case "local_host_unavailable":
      return 503;
    case "invalid_mission":
      return 400;
    case "not_found":
      return 404;
    case "method_not_allowed":
      return 405;
    case "forbidden_origin":
      return 403;
    case "mavctl_failed":
      return 502;
  }
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
): void {
  if (response.headersSent) {
    return;
  }
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(payload);
}

function sendError(
  response: ServerResponse,
  status: number,
  error: HostErrorDetail,
): void {
  sendJson(response, status, errorResponse(error));
}
