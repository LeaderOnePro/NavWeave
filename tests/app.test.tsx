import { StrictMode } from "react";
import {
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

function okRoutes(
  overrides: Record<string, RouteHandler> = {},
): Record<string, RouteHandler> {
  return {
    "/api/health": () => jsonResponse(HEALTH_OK),
    "/api/mavctl/status": () =>
      jsonResponse({ ok: true, status: STATUS_OK }),
    "/api/mavctl/telemetry": () =>
      jsonResponse({ ok: true, telemetry: { position: null } }),
    "/api/mavctl/mission/dry-run": () =>
      jsonResponse({ ok: true, result: DRY_RUN_OK }),
    ...overrides,
  };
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
});
