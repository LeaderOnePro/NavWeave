import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/app/App";
import { VehicleStatusPanel } from "../src/components/VehicleStatusPanel";
import type { VehicleStatus } from "../src/vehicle/types";
import { UNKNOWN_VEHICLE_STATUS } from "../src/vehicle/unknown";

const FULL_STATUS: VehicleStatus = {
  connected: true,
  armed: false,
  flight_mode: "GUIDED",
  gps: { fix_type: 6, fix_label: "rtk_fixed" },
  home_position: { lat_deg: -35.363262, lon_deg: 149.165237 },
  position: { lat_deg: -35.3625, lon_deg: 149.1665 },
  relative_altitude_m: 12.5,
  battery: { remaining_pct: 87, voltage_v: 12.4 },
  prearm: { status: "not_run", message: "mock prearm diagnostics" },
  mission: { current: 1, total: 3, state: "active" },
  health: { estimator: { status: "observed", age_s: 0.4 } },
};

function textOf(testId: string): string {
  return document.querySelector(`[data-testid="${testId}"]`)?.textContent ?? "";
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("VehicleStatusPanel", () => {
  it("renders the full vehicle and health information surface", () => {
    render(<VehicleStatusPanel mode="mock" status={FULL_STATUS} />);
    expect(textOf("status-connected")).toContain("connected");
    expect(textOf("status-armed")).toContain("disarmed");
    expect(textOf("status-mode")).toContain("GUIDED");
    expect(textOf("status-gps")).toContain("rtk_fixed");
    expect(textOf("status-home")).toContain("-35.363262, 149.165237");
    expect(textOf("status-position")).toContain("-35.362500, 149.166500");
    expect(textOf("status-relative-altitude")).toContain("12.5 m");
    expect(textOf("status-battery")).toContain("87%");
    expect(textOf("status-battery")).toContain("12.40 V");
    expect(textOf("status-health")).toContain("estimator=observed");
    expect(textOf("status-health-freshness")).toContain("fresh");
    expect(textOf("status-health-freshness")).toContain("0.4s");
    expect(textOf("status-prearm")).toContain("not_run");
    expect(textOf("status-prearm")).toContain("mock prearm diagnostics");
    expect(textOf("status-mission")).toContain("current=1 total=3 state=active");

    // Freshness is descriptive only — no healthy/ready conclusion.
    expect(textOf("vehicle-status-panel")).not.toMatch(/\bhealthy\b/i);
    expect(textOf("vehicle-status-panel")).not.toMatch(/\bready\b/i);
  });

  it("visualizes stale and never-observed freshness without judging health", () => {
    const stale: VehicleStatus = {
      ...FULL_STATUS,
      health: { estimator: { status: "observed", age_s: 12.5 } },
    };
    const { unmount } = render(
      <VehicleStatusPanel mode="mock" status={stale} />,
    );
    expect(textOf("status-health-freshness")).toContain("stale");
    unmount();

    const unknown: VehicleStatus = {
      ...FULL_STATUS,
      health: { estimator: { status: "unknown", age_s: null } },
    };
    render(<VehicleStatusPanel mode="mock" status={unknown} />);
    expect(textOf("status-health-freshness")).toContain("never observed");
  });

  it("shows honest unknown local state with the unavailable note and manual refresh", () => {
    const onRefresh = vi.fn();
    render(
      <VehicleStatusPanel
        mode="local"
        status={UNKNOWN_VEHICLE_STATUS}
        note="status unavailable: reason=local_host_unavailable"
        onRefresh={onRefresh}
        refreshing={false}
      />,
    );
    expect(textOf("status-connected")).toContain("disconnected");
    expect(textOf("status-home")).toContain("n/a");
    expect(textOf("status-position")).toContain("n/a");
    expect(textOf("status-battery")).toContain("n/a");
    expect(textOf("vehicle-status-note")).toContain(
      "reason=local_host_unavailable",
    );
    expect(textOf("status-health-freshness")).toContain("never observed");
    fireEvent.click(
      document.querySelector(
        '[data-testid="refresh-vehicle-status-button"]',
      ) as HTMLButtonElement,
    );
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("switches mock health freshness states through the development toggles", () => {
    render(<App />);
    const healthSelect = screen.getByLabelText("mock health toggle");
    fireEvent.change(healthSelect, { target: { value: "stale" } });
    expect(textOf("status-health-freshness")).toContain("stale");
    fireEvent.change(healthSelect, { target: { value: "unknown" } });
    expect(textOf("status-health-freshness")).toContain("never observed");

    fireEvent.change(screen.getByLabelText("mock connected toggle"), {
      target: { value: "no" },
    });
    expect(textOf("status-connected")).toContain("disconnected");
    expect(textOf("status-battery")).toContain("n/a");
  });
});

describe("Local Dry-Run vehicle status via status + telemetry", () => {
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
    home_position: { lat_deg: 47.397742, lon_deg: 8.545594 },
    position: null,
    relative_altitude_m: 3.2,
    battery: { remaining_pct: 64, voltage_v: 11.9 },
    health: { estimator: { status: "observed", age_s: 0.4 } },
    prearm: { status: "not_run" },
    mission: { current: 0, total: 2, state: "idle" },
  };

  function jsonResponse(body: unknown, status = 200): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => JSON.stringify(body),
    } as unknown as Response;
  }

  it("reads /api/mavctl/status and /api/mavctl/telemetry and refreshes manually", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL) => {
        const raw =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const pathname = new URL(raw, "http://localhost").pathname;
        if (pathname === "/api/health") {
          return jsonResponse(HEALTH_OK);
        }
        if (pathname === "/api/mavctl/status") {
          return jsonResponse({ ok: true, status: STATUS_OK });
        }
        if (pathname === "/api/mavctl/telemetry") {
          return jsonResponse({
            ok: true,
            telemetry: {
              position: { lat_deg: 47.398, lon_deg: 8.546 },
            },
          });
        }
        return jsonResponse({ ok: false, error: { reason: "not_found", message: "no route", hint: "" } }, 404);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    fireEvent.change(screen.getByLabelText("bridge mode"), {
      target: { value: "local" },
    });

    await waitFor(() => {
      expect(textOf("status-home")).toContain("47.397742, 8.545594");
    });
    expect(textOf("status-position")).toContain("47.398000, 8.546000");
    expect(textOf("status-relative-altitude")).toContain("3.2 m");
    expect(textOf("status-battery")).toContain("64%");
    expect(textOf("status-mission")).toContain("current=0 total=2 state=idle");
    expect(textOf("reference-origin-label")).toContain("mavctl home");

    const paths = fetchMock.mock.calls.map((call) => {
      const input = call[0] as RequestInfo | URL;
      const raw =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      return new URL(raw, "http://localhost").pathname;
    });
    expect(paths).toContain("/api/mavctl/status");
    expect(paths).toContain("/api/mavctl/telemetry");

    // No aggressive polling: requests happen only for the explicit probe.
    const callsAfterLoad = fetchMock.mock.calls.length;
    fireEvent.click(
      document.querySelector(
        '[data-testid="refresh-vehicle-status-button"]',
      ) as HTMLButtonElement,
    );
    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThan(callsAfterLoad);
    });
  });
});
