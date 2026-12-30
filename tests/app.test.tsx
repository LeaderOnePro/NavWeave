import { StrictMode } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/app/App";

describe("App shell", () => {
  it("renders the planning header and mock-mode safety banner", () => {
    const { getByRole, getByText } = render(<StrictMode><App /></StrictMode>);
    expect(getByRole("heading", { name: /navweave — mission planning/i })).toBeTruthy();
    expect(getByText(/mavctl executes them safely/i)).toBeTruthy();
    expect(getByText(/mock \/ sitl planning only/i)).toBeTruthy();
  });
});

describe("planner interactions", () => {
  it("adds a waypoint on canvas click and shows the derived mission", () => {
    render(<App />);
    const canvas = document.querySelector('[data-testid="mission-map-canvas"]');
    if (!(canvas instanceof SVGSVGElement)) throw new Error("canvas missing");
    fireEvent.click(canvas);
    expect(
      document.querySelectorAll('[data-testid^="waypoint-row-"]').length,
    ).toBe(1);
    expect(
      document.querySelector('[data-testid="auto-row-takeoff"]')?.textContent,
    ).toContain("takeoff");
    expect(
      document.querySelector('[data-testid="auto-row-rtl"]')?.textContent,
    ).toContain("rtl");
  });

  it("updates the JSON preview and keeps it valid after edits", () => {
    render(<App />);
    const canvas = document.querySelector('[data-testid="mission-map-canvas"]');
    if (!(canvas instanceof SVGSVGElement)) throw new Error("canvas missing");
    fireEvent.click(canvas);
    const preview = document.querySelector('[data-testid="json-preview"]');
    expect(preview?.textContent).toContain('"type": "takeoff"');
    expect(preview?.textContent).toContain('"type": "waypoint"');
    // no validation errors for a well-formed plan
    expect(document.querySelector('[data-testid="validation-errors"]')).toBeNull();
  });

  it("shows the mock mode banner and vehicle panel", () => {
    render(<App />);
    expect(document.querySelector('[data-testid="bridge-mode"]')?.textContent).toBe(
      "Mock",
    );
    expect(document.querySelector('[data-testid="status-gps"]')?.textContent).toContain(
      "rtk_fixed",
    );
  });
});

// -- delete / reorder / altitude / import coverage -------------------------------


function clickCanvasAdd(times: number): void {
  const canvas = document.querySelector('[data-testid="mission-map-canvas"]');
  if (!(canvas instanceof SVGSVGElement)) throw new Error("canvas missing");
  // Click different grid positions so waypoints have distinct coordinates.
  for (let i = 0; i < times; i += 1) {
    fireEvent.click(canvas, { clientX: 100 + i * 60, clientY: 120 + i * 40 });
  }
}

function waypointAltitudeInput(row: number): HTMLInputElement {
  const input = document.querySelector(
    `[aria-label="waypoint ${row} altitude"]`,
  );
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`altitude input for waypoint ${row} missing`);
  }
  return input;
}

function deleteButton(row: number): HTMLButtonElement {
  const button = document.querySelector(`[aria-label="delete waypoint ${row}"]`);
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`delete button for waypoint ${row} missing`);
  }
  return button;
}

describe("planner edit interactions", () => {
  it("deletes a waypoint and reduces the mission rows", () => {
    render(<App />);
    clickCanvasAdd(2);
    expect(
      document.querySelectorAll('[data-testid^="waypoint-row-"]').length,
    ).toBe(2);
    fireEvent.click(deleteButton(2));
    expect(
      document.querySelectorAll('[data-testid^="waypoint-row-"]').length,
    ).toBe(1);
  });

  it("reorders waypoints with the up/down buttons", () => {
    render(<App />);
    clickCanvasAdd(2);
    // Make the two waypoints distinguishable.
    fireEvent.change(waypointAltitudeInput(2), { target: { value: "20" } });
    expect(waypointAltitudeInput(2).value).toBe("20");

    // Move waypoint 3 up: the 20 m waypoint lands in row 3.
    const upButton = document.querySelector('[aria-label="move waypoint 3 up"]');
    if (!(upButton instanceof HTMLButtonElement)) throw new Error("up missing");
    fireEvent.click(upButton);
    expect(waypointAltitudeInput(3).value).toBe("20");

    // Move it back: with two waypoints the 20 m one is now last, so the
    // row-2 item moves down to restore the original order.
    const downButton = document.querySelector('[aria-label="move waypoint 2 down"]');
    if (!(downButton instanceof HTMLButtonElement)) throw new Error("down missing");
    fireEvent.click(downButton);
    expect(waypointAltitudeInput(2).value).toBe("20");
    expect(waypointAltitudeInput(3).value).toBe("10");
  });

  it("reflects altitude edits in the mission JSON preview", () => {
    render(<App />);
    clickCanvasAdd(1);
    fireEvent.change(waypointAltitudeInput(2), { target: { value: "20" } });

    const preview = document.querySelector('[data-testid="json-preview"]');
    const previewText = preview?.textContent ?? "";
    if (previewText === "") {
      throw new Error("preview empty");
    }
    const parsed = JSON.parse(previewText) as {
      items: Array<{ type: string; altitude_m: number }>;
    };
    expect(parsed.items[1]?.altitude_m).toBe(20);
  });

  it("rejects an invalid imported mission and shows the error", async () => {
    render(<App />);
    clickCanvasAdd(1);
    const input = document.querySelector('[aria-label="import mission json file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error("import input missing");
    const file = new File(
      [JSON.stringify({ version: 1, items: [] })],
      "mission.json",
      { type: "application/json" },
    );
    Object.defineProperty(input, "files", { value: [file] });
    fireEvent.change(input);

    await waitFor(() => {
      const error = document.querySelector('[data-testid="import-error"]');
      expect(error?.textContent).toContain("rejected:");
      expect(error?.textContent).toContain("upload missions must not be empty");
    });
  });

  it("imports a valid mission and replaces the planner", async () => {
    render(<App />);
    clickCanvasAdd(1);
    const input = document.querySelector('[aria-label="import mission json file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error("import input missing");
    const file = new File(
      [
        JSON.stringify({
          version: 1,
          items: [
            { type: "takeoff", altitude_m: 7 },
            { type: "waypoint", lat_deg: -35.3, lon_deg: 149.1, altitude_m: 7 },
            { type: "rtl" },
          ],
        }),
      ],
      "mission.json",
      { type: "application/json" },
    );
    Object.defineProperty(input, "files", { value: [file] });
    fireEvent.change(input);

    await waitFor(() => {
      expect(waypointAltitudeInput(2).value).toBe("7");
    });
  });
});

describe("Review downloaded mission (client-only)", () => {
  it("shows the draft warning and never changes the planner or calls fetch for any review result", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    const panel = screen.getByTestId("mission-download-review");
    expect(panel.textContent).toContain(
      "Current plan is an unfinished draft with no normal waypoints",
    );

    clickCanvasAdd(1);
    const previewBefore = screen.getByTestId("json-preview").textContent;
    const rowsBefore = document.querySelectorAll(
      '[data-testid^="waypoint-row-"]',
    ).length;
    const input = screen.getByLabelText("review downloaded mission json file");
    if (!(input instanceof HTMLInputElement)) {
      throw new Error("review input missing");
    }

    const payloads = [
      {
        json: JSON.stringify({
          version: 1,
          items: [
            { type: "takeoff", altitude_m: 10 },
            {
              type: "waypoint",
              lat_deg: -35.3,
              lon_deg: 149.1,
              altitude_m: 10,
              hold_s: 0,
              accept_radius_m: 0,
            },
            { type: "rtl" },
          ],
        }),
        expectedTestId: "download-snapshot",
      },
      {
        json: JSON.stringify({ version: 1, items: [] }),
        expectedTestId: "download-review-empty",
      },
      {
        json: JSON.stringify({
          error: {
            code: 4,
            message: "not connected",
            detail: { reason: "not_connected", hint: "retry" },
          },
        }),
        expectedTestId: "download-review-mavctl-error",
      },
      {
        json: "{not json",
        expectedTestId: "download-review-invalid",
      },
    ];

    for (let index = 0; index < payloads.length; index += 1) {
      const payload = payloads[index];
      if (payload === undefined) {
        continue;
      }
      const file = new File([payload.json], `download-${index}.json`, {
        type: "application/json",
      });
      Object.defineProperty(input, "files", {
        value: [file],
        configurable: true,
      });
      fireEvent.change(input);
      await waitFor(() => {
        expect(screen.getByTestId(payload.expectedTestId)).toBeInTheDocument();
      });
      expect(screen.getByTestId("json-preview").textContent).toBe(previewBefore);
      expect(
        document.querySelectorAll('[data-testid^="waypoint-row-"]').length,
      ).toBe(rowsBefore);
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(panel.querySelectorAll("button")).toHaveLength(0);
  });
});

// -- Local Dry-Run Mode (fetch mocked; no child_process) ------------------------

const EXACT_LOCAL_WARNING =
  "Local Dry-Run Mode: Only mavctl mission upload --confirm --dry-run --json is permitted. No mission is uploaded. No vehicle state is changed.";

const HEALTH_OK = {
  mode: "local-host-dry-run",
  host: "127.0.0.1",
  dryRunOnly: true,
  mavctlAvailable: true,
  mavctlPath: null,
};

const STATUS_OK = {
  connected: true,
  armed: false,
  flight_mode: "GUIDED",
  gps: { fix_type: 6, fix_label: "rtk_fixed" },
  home_position: null,
  position: null,
  health: { estimator: { status: "observed", age_s: 0.4 } },
};

const FULL_STATUS_OK = {
  connected: true,
  connection_string: "udp:127.0.0.1:14550",
  system_id: 1,
  component_id: 1,
  heartbeat_age_s: 0.2,
  flight_mode: "GUIDED",
  armed: false,
  system_status: "standby",
  landed_state: null,
  relative_alt_m: -0.01,
  battery: { voltage_v: 12.6, current_a: 0.0, remaining_pct: 100 },
  gps: { fix_type: 6, fix_label: "rtk_fixed", satellites_visible: 10 },
  home_position: { lat_deg: -35.36, lon_deg: 149.16, alt_msl_m: 584.09 },
  telemetry_age_s: 0.2,
  mission: {
    current_seq: 1,
    total: 4,
    state: "active",
    mode: "mission",
    age_s: 0.5,
  },
  health: {
    estimator: {
      status: "observed",
      last_status: "observed",
      flags: ["EKF_ATTITUDE"],
      flags_mask: 831,
      age_s: 0.4,
    },
    sensors: { present: 1, enabled: 1, health: 1, age_s: 0.3 },
    prearm: {
      last_message: "PreArm: Compass not calibrated",
      severity: 2,
      age_s: 1.2,
    },
  },
};

const TELEMETRY_OK = {
  timestamp: 1234.5,
  position: {
    lat_deg: -35.3632,
    lon_deg: 149.1652,
    alt_msl_m: 584.09,
    relative_alt_m: 10.5,
  },
  attitude: { roll_deg: null, pitch_deg: null, yaw_deg: null },
  velocity: {
    vx_ms: null,
    vy_ms: null,
    vz_ms: null,
    groundspeed_ms: null,
    heading_deg: null,
  },
};

const DRY_RUN_OK = {
  ok: true,
  exit_code: 0,
  reason: null,
  message: "dry-run passed",
  hint: null,
  checks: [],
};

type RouteHandler = (init?: RequestInit) => Response | Promise<Response>;

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

interface DeferredResponse {
  promise: Promise<Response>;
  resolve(): void;
}

function deferredJsonResponse(body: unknown, status = 200): DeferredResponse {
  let resolvePromise!: (value: Response) => void;
  const promise = new Promise<Response>((resolve) => {
    resolvePromise = resolve;
  });
  return {
    promise,
    resolve: () => resolvePromise(jsonResponse(body, status)),
  };
}

async function settleAsyncWork(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

function okRoutes(
  overrides: Record<string, RouteHandler> = {},
): Record<string, RouteHandler> {
  return {
    "/api/health": () => jsonResponse(HEALTH_OK),
    "/api/mavctl/status": () =>
      jsonResponse({ ok: true, status: STATUS_OK }),
    "/api/mavctl/telemetry": () =>
      jsonResponse({ ok: true, telemetry: TELEMETRY_OK }),
    "/api/mavctl/mission/dry-run": () =>
      jsonResponse({ ok: true, result: DRY_RUN_OK }),
    ...overrides,
  };
}

function requestedPaths(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return fetchMock.mock.calls.map((call) => {
    const input = call[0] as RequestInfo | URL;
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    return new URL(raw, "http://localhost").pathname;
  });
}

function installFetch(
  routes: Record<string, RouteHandler>,
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const path = new URL(raw, "http://localhost").pathname;
      const handler = routes[path];
      if (handler === undefined) {
        return jsonResponse(
          {
            ok: false,
            error: { reason: "not_found", message: "no route", hint: "" },
          },
          404,
        );
      }
      return handler(init);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Local Dry-Run Mode", () => {
  it("keeps Mock as default and shows the exact warning after switching", async () => {
    installFetch(okRoutes());
    render(<App />);

    expect(document.querySelector('[data-testid="bridge-mode"]')?.textContent).toBe(
      "Mock",
    );
    expect(
      document.querySelector('[data-testid="mock-toggles-panel"]'),
    ).not.toBeNull();

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="local-host-health"]')
          ?.textContent,
      ).toContain("mavctlAvailable=true");
    });

    expect(document.querySelector('[data-testid="bridge-mode"]')?.textContent).toBe(
      "Local dry-run",
    );
    expect(
      document.querySelector('[data-testid="mock-toggles-panel"]'),
    ).toBeNull();
    expect(
      document.querySelector('[data-testid="safety-banner"]')?.textContent,
    ).toContain(EXACT_LOCAL_WARNING);
    expect(
      document.querySelector('[data-testid="local-dry-run-warning"]')
        ?.textContent,
    ).toContain(EXACT_LOCAL_WARNING);
  });

  it("runs a local dry-run through /api and shows PASS", async () => {
    const fetchMock = installFetch(okRoutes());
    render(<App />);
    // Zero-waypoint plans are unfinished drafts and cannot run dry-run.
    clickCanvasAdd(1);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="local-host-health"]'),
      ).not.toBeNull();
    });

    fireEvent.click(screen.getByTestId("run-dry-run-button"));

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="dry-run-result"]')?.textContent,
      ).toContain("PASS");
    });

    const dryRunCall = fetchMock.mock.calls.find((call) => {
      const input = call[0] as RequestInfo | URL;
      const raw =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      return (
        new URL(raw, "http://localhost").pathname ===
        "/api/mavctl/mission/dry-run"
      );
    });
    expect(dryRunCall).toBeDefined();
    expect(dryRunCall?.[1]).toMatchObject({ method: "POST" });
  });

  it("shows reason=local_host_unavailable when the host is down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    render(<App />);
    clickCanvasAdd(1);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="local-host-error"]')
          ?.textContent,
      ).toContain("reason=local_host_unavailable");
    });
    expect(
      document.querySelector('[data-testid="vehicle-status-note"]')
        ?.textContent,
    ).toContain("reason=local_host_unavailable");

    fireEvent.click(screen.getByTestId("run-dry-run-button"));
    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="dry-run-result"]')?.textContent,
      ).toContain("reason=local_host_unavailable");
    });
  });

  it("shows reason=mavctl_unavailable when mavctl is missing", async () => {
    installFetch(
      okRoutes({
        "/api/health": () =>
          jsonResponse({ ...HEALTH_OK, mavctlAvailable: false }),
        "/api/mavctl/status": () =>
          jsonResponse(
            {
              ok: false,
              error: {
                reason: "mavctl_unavailable",
                message: "could not run mavctl",
                hint: "install mavctl or switch to Mock Mode",
              },
            },
            503,
          ),
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });

    await waitFor(() => {
      expect(
        document.querySelector(
          '[data-testid="local-host-mavctl-unavailable"]',
        ),
      ).not.toBeNull();
    });
  });

  it("does not call fetch in the default Mock mode", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="bridge-mode"]')?.textContent).toBe(
      "Mock",
    );
  });

  it("renders full planning context from local status and telemetry", async () => {
    installFetch(
      okRoutes({
        "/api/mavctl/status": () =>
          jsonResponse({ ok: true, status: FULL_STATUS_OK }),
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="status-position"]')?.textContent,
      ).toContain("-35.363200, 149.165200");
    });
    expect(
      document.querySelector('[data-testid="status-relative-altitude"]')
        ?.textContent,
    ).toContain("10.5 m");
    expect(
      document.querySelector('[data-testid="status-home"]')?.textContent,
    ).toContain("-35.360000, 149.160000");
    expect(
      document.querySelector('[data-testid="status-battery"]')?.textContent,
    ).toContain("12.60 V / 0.00 A / 100%");
    expect(
      document.querySelector('[data-testid="status-health"]')?.textContent,
    ).toContain("estimator=observed");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-prearm"]')?.textContent,
    ).toContain("PreArm: Compass not calibrated");
    expect(
      document.querySelector('[data-testid="status-mission"]')?.textContent,
    ).toContain("current=1");
    expect(
      document.querySelector('[data-testid="status-mission"]')?.textContent,
    ).toContain("total=4");
    expect(
      document.querySelector('[data-testid="status-mission"]')?.textContent,
    ).toContain("state=active");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).toContain("fresh (0.2s)");

    const panelText =
      document.querySelector('[data-testid="vehicle-status-panel"]')
        ?.textContent ?? "";
    expect(panelText).not.toMatch(/healthy|ready|safe|realtime/i);
  });

  it("rejects malformed local status as invalid_mavctl_status without mock fallback", async () => {
    const fetchMock = installFetch(
      okRoutes({
        "/api/mavctl/status": () =>
          jsonResponse({
            ok: true,
            status: {
              connected: true,
              armed: false,
              flight_mode: "GUIDED",
              gps: { fix_type: "SECRET_RAW_VALUE" },
              health: { estimator: { status: "observed", age_s: 0.4 } },
            },
          }),
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="vehicle-status-note"]')
          ?.textContent,
      ).toContain("reason=invalid_mavctl_status");
    });

    expect(document.querySelector('[data-testid="bridge-mode"]')?.textContent).toBe(
      "Local dry-run",
    );
    const panelText =
      document.querySelector('[data-testid="vehicle-status-panel"]')
        ?.textContent ?? "";
    expect(panelText).not.toContain("SECRET_RAW_VALUE");
    // No silent fallback to the Mock vehicle (Mock default is GUIDED/rtk_fixed).
    expect(panelText).not.toContain("GUIDED");
    expect(panelText).not.toContain("rtk_fixed");
    expect(
      document.querySelector('[data-testid="status-connected"]')?.textContent,
    ).toContain("no (disconnected)");
    expect(
      document.querySelector('[data-testid="status-gps"]')?.textContent,
    ).toContain("n/a");
    expect(
      document.querySelector('[data-testid="local-status-error"]')?.textContent,
    ).toContain("invalid_mavctl_status");
    expect(requestedPaths(fetchMock)).not.toContain("/api/mavctl/telemetry");
  });

  it("shows a controlled telemetry error without hiding valid status", async () => {
    installFetch(
      okRoutes({
        "/api/mavctl/telemetry": () =>
          jsonResponse({
            ok: true,
            telemetry: {
              position: {
                lat_deg: "SECRET_TELEMETRY_VALUE",
                lon_deg: 149.1652,
              },
            },
          }),
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="vehicle-status-note"]')
          ?.textContent,
      ).toContain("telemetry unavailable: reason=invalid_mavctl_telemetry");
    });

    expect(
      document.querySelector('[data-testid="status-gps"]')?.textContent,
    ).toContain("rtk_fixed");
    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("n/a");
    expect(
      document.querySelector('[data-testid="status-relative-altitude"]')
        ?.textContent,
    ).toContain("n/a");
    const panelText =
      document.querySelector('[data-testid="vehicle-status-panel"]')
        ?.textContent ?? "";
    expect(panelText).not.toContain("SECRET_TELEMETRY_VALUE");
  });

  it("ages local status freshness to stale without polling", async () => {
    vi.useFakeTimers();
    const fetchMock = installFetch(
      okRoutes({
        "/api/mavctl/status": () =>
          jsonResponse({ ok: true, status: FULL_STATUS_OK }),
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    await settleAsyncWork();

    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).toContain("fresh (0.2s)");

    const callsBefore = fetchMock.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(5200);
    });

    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("stale cached");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).not.toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).toContain("stale (5.4s)");
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it("does not rebase old freshness on refresh and hides old telemetry until new data arrives", async () => {
    vi.useFakeTimers();
    let statusCalls = 0;
    let telemetryCalls = 0;
    const pendingStatus: DeferredResponse[] = [];
    const pendingTelemetry: DeferredResponse[] = [];
    const UPDATED_STATUS = {
      ...FULL_STATUS_OK,
      telemetry_age_s: 0.1,
      health: {
        ...FULL_STATUS_OK.health,
        estimator: {
          ...FULL_STATUS_OK.health.estimator,
          age_s: 0.3,
        },
      },
    };
    const UPDATED_TELEMETRY = {
      ...TELEMETRY_OK,
      position: {
        ...TELEMETRY_OK.position,
        lat_deg: -35.4,
        lon_deg: 149.2,
        relative_alt_m: 22.5,
      },
    };
    installFetch(
      okRoutes({
        "/api/mavctl/status": () => {
          statusCalls += 1;
          if (statusCalls === 1) {
            return jsonResponse({ ok: true, status: FULL_STATUS_OK });
          }
          const deferred = deferredJsonResponse({
            ok: true,
            status: UPDATED_STATUS,
          });
          pendingStatus.push(deferred);
          return deferred.promise;
        },
        "/api/mavctl/telemetry": () => {
          telemetryCalls += 1;
          if (telemetryCalls === 1) {
            return jsonResponse({ ok: true, telemetry: TELEMETRY_OK });
          }
          const deferred = deferredJsonResponse({
            ok: true,
            telemetry: UPDATED_TELEMETRY,
          });
          pendingTelemetry.push(deferred);
          return deferred.promise;
        },
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    await settleAsyncWork();
    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("-35.363200, 149.165200");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).toContain("fresh (0.2s)");

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("age 4.4s");

    fireEvent.click(screen.getByTestId("refresh-host-button"));
    await settleAsyncWork();

    // Refresh must not rebase the old snapshot, and old telemetry is hidden.
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("age 4.4s");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).not.toContain("fresh (");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).toContain("no telemetry");
    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("n/a");

    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("stale cached");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).not.toContain("fresh observation");

    const statusDeferred = pendingStatus[0];
    if (statusDeferred === undefined) throw new Error("status response missing");
    await act(async () => {
      statusDeferred.resolve();
    });
    await settleAsyncWork();

    // New status snapshot resets the baseline, but old telemetry stays hidden.
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("age 0.3s");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).not.toContain("fresh (");
    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("n/a");

    const telemetryDeferred = pendingTelemetry[pendingTelemetry.length - 1];
    if (telemetryDeferred === undefined) {
      throw new Error("telemetry response missing");
    }
    await act(async () => {
      telemetryDeferred.resolve();
    });
    await settleAsyncWork();

    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("-35.400000, 149.200000");
    expect(
      document.querySelector('[data-testid="status-relative-altitude"]')
        ?.textContent,
    ).toContain("22.5 m");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).toContain("fresh (0.1s)");
  });

  it("does not bind telemetry that returns before a pending status refresh", async () => {
    vi.useFakeTimers();
    let statusCalls = 0;
    let telemetryCalls = 0;
    const pendingStatus: DeferredResponse[] = [];
    const pendingTelemetry: DeferredResponse[] = [];
    const UPDATED_STATUS = {
      ...FULL_STATUS_OK,
      flight_mode: "AUTO",
      telemetry_age_s: 0.1,
      health: {
        ...FULL_STATUS_OK.health,
        estimator: {
          ...FULL_STATUS_OK.health.estimator,
          age_s: 0.3,
        },
      },
    };
    const UPDATED_TELEMETRY = {
      ...TELEMETRY_OK,
      position: {
        ...TELEMETRY_OK.position,
        lat_deg: -35.4,
        lon_deg: 149.2,
        relative_alt_m: 22.5,
      },
    };
    installFetch(
      okRoutes({
        "/api/mavctl/status": () => {
          statusCalls += 1;
          if (statusCalls === 1) {
            return jsonResponse({ ok: true, status: FULL_STATUS_OK });
          }
          const deferred = deferredJsonResponse({
            ok: true,
            status: UPDATED_STATUS,
          });
          pendingStatus.push(deferred);
          return deferred.promise;
        },
        "/api/mavctl/telemetry": () => {
          telemetryCalls += 1;
          const deferred = deferredJsonResponse({
            ok: true,
            telemetry: telemetryCalls === 1 ? TELEMETRY_OK : UPDATED_TELEMETRY,
          });
          pendingTelemetry.push(deferred);
          return deferred.promise;
        },
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    await settleAsyncWork();

    // Initial status is visible while its telemetry request is still pending.
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");
    expect(pendingTelemetry).toHaveLength(1);

    fireEvent.click(screen.getByTestId("refresh-host-button"));
    await settleAsyncWork();
    expect(pendingStatus).toHaveLength(1);

    // Telemetry returns before the refreshed status. Neither the old
    // pre-refresh response nor an eagerly issued request may bind to the old
    // status or render as fresh.
    for (const telemetryDeferred of [...pendingTelemetry]) {
      await act(async () => {
        telemetryDeferred.resolve();
      });
    }
    await settleAsyncWork();
    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("n/a");
    expect(
      document.querySelector('[data-testid="status-relative-altitude"]')
        ?.textContent,
    ).toContain("n/a");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).not.toContain("fresh (");
    // No new telemetry request was issued while status refresh was pending.
    expect(telemetryCalls).toBe(1);

    const statusDeferred = pendingStatus[0];
    if (statusDeferred === undefined) throw new Error("status response missing");
    await act(async () => {
      statusDeferred.resolve();
    });
    await settleAsyncWork();

    // Only after the refreshed status arrives is new telemetry requested; it
    // stays hidden until that response arrives.
    expect(telemetryCalls).toBe(2);
    expect(pendingTelemetry).toHaveLength(2);
    expect(
      document.querySelector('[data-testid="status-mode"]')?.textContent,
    ).toContain("AUTO");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("age 0.3s");
    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("n/a");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).not.toContain("fresh (");

    const updatedTelemetryDeferred = pendingTelemetry[1];
    if (updatedTelemetryDeferred === undefined) {
      throw new Error("updated telemetry response missing");
    }
    await act(async () => {
      updatedTelemetryDeferred.resolve();
    });
    await settleAsyncWork();

    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("-35.400000, 149.200000");
    expect(
      document.querySelector('[data-testid="status-relative-altitude"]')
        ?.textContent,
    ).toContain("22.5 m");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).toContain("fresh (0.1s)");
  });

  it("does not keep an old snapshot fresh when a status refresh fails", async () => {
    vi.useFakeTimers();
    let statusCalls = 0;
    installFetch(
      okRoutes({
        "/api/mavctl/status": () => {
          statusCalls += 1;
          if (statusCalls === 1) {
            return jsonResponse({ ok: true, status: FULL_STATUS_OK });
          }
          return jsonResponse(
            {
              ok: false,
              error: {
                reason: "mavctl_unavailable",
                message: "could not run mavctl",
                hint: "install mavctl or switch to Mock Mode",
              },
            },
            503,
          );
        },
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    await settleAsyncWork();
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");

    fireEvent.click(screen.getByTestId("refresh-host-button"));
    await settleAsyncWork();

    expect(
      document.querySelector('[data-testid="vehicle-status-note"]')?.textContent,
    ).toContain("reason=mavctl_unavailable");
    expect(
      document.querySelector('[data-testid="status-connected"]')?.textContent,
    ).toContain("no (disconnected)");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("never observed");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).not.toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).not.toContain("fresh (");
  });

  it("does not show the previous mode snapshot as fresh after switching modes", async () => {
    vi.useFakeTimers();
    let statusCalls = 0;
    const pendingStatus: DeferredResponse[] = [];
    installFetch(
      okRoutes({
        "/api/mavctl/status": () => {
          statusCalls += 1;
          if (statusCalls === 1) {
            return jsonResponse({ ok: true, status: FULL_STATUS_OK });
          }
          const deferred = deferredJsonResponse({
            ok: true,
            status: FULL_STATUS_OK,
          });
          pendingStatus.push(deferred);
          return deferred.promise;
        },
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    await settleAsyncWork();
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "mock" },
    });
    expect(
      document.querySelector('[data-testid="bridge-mode"]')?.textContent,
    ).toBe("Mock");

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    await settleAsyncWork();
    expect(
      document.querySelector('[data-testid="bridge-mode"]')?.textContent,
    ).toBe("Local dry-run");
    expect(
      document.querySelector('[data-testid="status-connected"]')?.textContent,
    ).toContain("no (disconnected)");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("never observed");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).not.toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).not.toContain("fresh (");
  });

  it("does not show fresh telemetry when the local telemetry request fails", async () => {
    vi.useFakeTimers();
    installFetch(
      okRoutes({
        "/api/mavctl/status": () =>
          jsonResponse({ ok: true, status: FULL_STATUS_OK }),
        "/api/mavctl/telemetry": () =>
          jsonResponse(
            {
              ok: false,
              error: {
                reason: "mavctl_unavailable",
                message: "could not run mavctl",
                hint: "install mavctl or switch to Mock Mode",
              },
            },
            503,
          ),
      }),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    await settleAsyncWork();

    expect(
      document.querySelector('[data-testid="vehicle-status-note"]')?.textContent,
    ).toContain("telemetry unavailable: reason=mavctl_unavailable");
    expect(
      document.querySelector('[data-testid="status-health-freshness"]')
        ?.textContent,
    ).toContain("fresh observation");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).not.toContain("fresh (");
    expect(
      document.querySelector('[data-testid="status-telemetry-freshness"]')
        ?.textContent,
    ).toContain("age n/a");
    expect(
      document.querySelector('[data-testid="status-position"]')?.textContent,
    ).toContain("n/a");
  });
});
