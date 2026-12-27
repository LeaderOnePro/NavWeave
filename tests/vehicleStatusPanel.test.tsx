import { Suspense, startTransition, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeVehicleStatus } from "../src/bridge/normalize";
import type { TelemetryDetail } from "../src/bridge/types";
import { VehicleStatusPanel } from "../src/components/VehicleStatusPanel";
import type { Telemetry, VehicleStatus } from "../src/vehicle/types";

const FULL_STATUS = normalizeVehicleStatus({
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
});

const FULL_TELEMETRY: TelemetryDetail = {
  position: {
    lat_deg: -35.3632,
    lon_deg: 149.1652,
    alt_msl_m: 584.09,
    relative_alt_m: 10.5,
  },
  timestamp: 1234.5,
  attitude: { roll_deg: 0.1, pitch_deg: 0.2, yaw_deg: 90 },
  velocity: {
    vx_ms: 0.1,
    vy_ms: 0.2,
    vz_ms: 0.3,
    groundspeed_ms: 0.4,
    heading_deg: 90,
  },
};

const OTHER_STATUS = normalizeVehicleStatus({
  connected: true,
  flight_mode: "AUTO",
  telemetry_age_s: 0.2,
  health: { estimator: { status: "observed", age_s: 0.4 } },
});

function SuspendedChild(): never {
  throw new Promise<void>(() => {
    // Never resolves: keeps the transition render suspended and abandoned.
  });
}

function ConcurrentPanelHarness() {
  const [showOther, setShowOther] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          startTransition(() => {
            setShowOther(true);
          });
        }}
      >
        stage other status
      </button>
      <Suspense fallback={<div data-testid="suspense-fallback">loading</div>}>
        <VehicleStatusPanel
          mode="local"
          status={showOther ? OTHER_STATUS : FULL_STATUS}
          telemetry={FULL_TELEMETRY}
        />
        {showOther && <SuspendedChild />}
      </Suspense>
    </>
  );
}

function textOf(testId: string): string {
  const element = document.querySelector(`[data-testid="${testId}"]`);
  return element?.textContent ?? "";
}

describe("VehicleStatusPanel planning context", () => {
  it("renders the complete planning context without command buttons", () => {
    const { container } = render(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );

    expect(textOf("bridge-mode")).toBe("Local dry-run");
    expect(textOf("status-connected")).toContain("yes");
    expect(textOf("status-armed")).toContain("disarmed");
    expect(textOf("status-mode")).toContain("GUIDED");
    expect(textOf("status-gps")).toContain("rtk_fixed");
    expect(textOf("status-gps")).toContain("fix 6");
    expect(textOf("status-gps")).toContain("sats 10");
    expect(textOf("status-home")).toContain("-35.360000, 149.160000");
    expect(textOf("status-home")).toContain("alt 584.1 m");
    expect(textOf("status-position")).toContain("-35.363200, 149.165200");
    expect(textOf("status-relative-altitude")).toContain("10.5 m");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (0.2s)");
    expect(textOf("status-battery")).toContain("12.60 V / 0.00 A / 100%");
    expect(textOf("status-health")).toContain("estimator=observed");
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-health-freshness")).toContain("age 0.4s");
    expect(textOf("status-prearm")).toContain("PreArm: Compass not calibrated");
    expect(textOf("status-prearm")).toContain("severity=2");
    expect(textOf("status-prearm")).toContain("age 1.2s");
    expect(textOf("status-mission")).toContain("current=1");
    expect(textOf("status-mission")).toContain("total=4");
    expect(textOf("status-mission")).toContain("state=active");
    expect(textOf("status-mission")).toContain("mode=mission");
    expect(textOf("status-mission")).toContain("age=0.5s");

    const panelText = container.textContent ?? "";
    expect(panelText).not.toMatch(/healthy|ready|safe|realtime/i);
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("renders n/a and unknown for missing nullable fields without crashing", () => {
    const status = normalizeVehicleStatus({ connected: true });
    const telemetry: TelemetryDetail = {
      position: {
        lat_deg: null,
        lon_deg: null,
        alt_msl_m: null,
        relative_alt_m: null,
      },
      timestamp: null,
      attitude: null,
      velocity: null,
    };
    const { container } = render(
      <VehicleStatusPanel mode="mock" status={status} telemetry={telemetry} />,
    );

    expect(textOf("bridge-mode")).toBe("Mock");
    expect(textOf("status-gps")).toContain("n/a");
    expect(textOf("status-home")).toContain("n/a");
    expect(textOf("status-position")).toContain("n/a");
    expect(textOf("status-relative-altitude")).toContain("n/a");
    expect(textOf("status-battery")).toContain("n/a");
    expect(textOf("status-prearm")).toContain("n/a");
    expect(textOf("status-mission")).toContain("n/a");
    expect(textOf("status-health")).toContain("estimator=unknown");
    expect(textOf("status-health-freshness")).toContain("never observed");
    expect(textOf("status-telemetry-freshness")).toContain("age n/a");

    const panelText = container.textContent ?? "";
    expect(panelText).not.toContain("NaN");
    expect(panelText).not.toContain("undefined");
    expect(panelText).not.toContain("Infinity");
    expect(panelText).not.toMatch(/healthy|ready|safe|realtime/i);
  });

  it("renders partial nullable values as n/a/unknown", () => {
    const status = normalizeVehicleStatus({
      connected: true,
      armed: null,
      flight_mode: null,
      gps: { fix_type: null, fix_label: "no_gps", satellites_visible: null },
      home_position: { lat_deg: null, lon_deg: 149.16, alt_msl_m: null },
      battery: { voltage_v: 12.6, current_a: null, remaining_pct: null },
      mission: { current_seq: null, total: 4, state: null, mode: null, age_s: null },
    });
    render(
      <VehicleStatusPanel
        mode="local"
        status={status}
        telemetry={{
          position: {
            lat_deg: -35.36,
            lon_deg: null,
            alt_msl_m: null,
            relative_alt_m: null,
          },
          timestamp: null,
          attitude: null,
          velocity: null,
        }}
      />,
    );

    expect(textOf("status-armed")).toContain("unknown");
    expect(textOf("status-mode")).toContain("n/a");
    expect(textOf("status-gps")).toContain("no_gps");
    expect(textOf("status-gps")).toContain("fix n/a");
    expect(textOf("status-gps")).toContain("sats n/a");
    expect(textOf("status-home")).toContain("n/a");
    expect(textOf("status-position")).toContain("n/a");
    expect(textOf("status-relative-altitude")).toContain("n/a");
    expect(textOf("status-battery")).toContain("12.60 V");
    expect(textOf("status-mission")).toContain("current=n/a");
    expect(textOf("status-mission")).toContain("total=4");
    expect(textOf("status-mission")).toContain("state=unknown");
  });

  it("shows stale cached health and stale telemetry without healthy/realtime labels", () => {
    const staleStatus = normalizeVehicleStatus({
      connected: true,
      flight_mode: "GUIDED",
      telemetry_age_s: 30,
      health: {
        estimator: { status: "observed", age_s: 12 },
      },
    });
    const { container } = render(
      <VehicleStatusPanel
        mode="local"
        status={staleStatus}
        telemetry={FULL_TELEMETRY}
      />,
    );
    expect(textOf("status-health")).toContain("estimator=observed");
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).toContain("age 12.0s");
    expect(textOf("status-health-freshness")).not.toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).toContain("stale (30.0s)");
    expect(container.textContent ?? "").not.toMatch(/healthy|ready|safe|realtime/i);
  });

  it("distinguishes unknown-with-age (stale cache) from never observed", () => {
    const staleCache = normalizeVehicleStatus({
      connected: true,
      health: { estimator: { status: "unknown", age_s: 30 } },
    });
    const neverObserved = normalizeVehicleStatus({
      connected: true,
      health: { estimator: { status: "unknown", age_s: null } },
    });

    const first = render(<VehicleStatusPanel mode="local" status={staleCache} />);
    expect(textOf("status-health-freshness")).toContain("stale cached");
    first.unmount();

    render(<VehicleStatusPanel mode="local" status={neverObserved} />);
    expect(textOf("status-health-freshness")).toContain("never observed");
  });

  it("treats disconnected observations as cached history, not fresh/realtime", () => {
    const disconnected = normalizeVehicleStatus({
      connected: false,
      flight_mode: null,
      armed: null,
      telemetry_age_s: 0.1,
      health: { estimator: { status: "observed", age_s: 0.4 } },
    });
    const { container } = render(
      <VehicleStatusPanel
        mode="local"
        status={disconnected}
        telemetry={FULL_TELEMETRY}
      />,
    );
    expect(textOf("status-connected")).toContain("no (disconnected)");
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).toContain("link down");
    expect(textOf("status-telemetry-freshness")).toContain("cached (link down)");
    expect(container.textContent ?? "").not.toMatch(/healthy|ready|safe|realtime/i);
  });

  it("fails closed to controlled unknown state for malformed status/telemetry", () => {
    const malformedStatus = {
      connected: true,
      gps: { fix_type: "SECRET_RAW_VALUE" },
    } as unknown as VehicleStatus;
    const malformedTelemetry = {
      position: { relative_alt_m: "SECRET_TELEMETRY_VALUE" },
    } as unknown as Telemetry;
    const { container } = render(
      <VehicleStatusPanel
        mode="local"
        status={malformedStatus}
        telemetry={malformedTelemetry}
        note="status unavailable: reason=invalid_mavctl_status"
      />,
    );

    expect(textOf("bridge-mode")).toBe("Local dry-run");
    expect(textOf("vehicle-status-note")).toContain(
      "status unavailable: reason=invalid_mavctl_status",
    );
    expect(textOf("status-connected")).toContain("no (disconnected)");
    expect(textOf("status-gps")).toContain("n/a");
    expect(textOf("status-position")).toContain("n/a");
    expect(textOf("status-relative-altitude")).toContain("n/a");
    expect(textOf("status-health-freshness")).toContain("never observed");
    expect(container.textContent ?? "").not.toContain("SECRET_RAW_VALUE");
    expect(container.textContent ?? "").not.toContain("SECRET_TELEMETRY_VALUE");
  });
});

describe("VehicleStatusPanel freshness aging", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("ages fresh health and telemetry observations to stale over time", () => {
    vi.useFakeTimers();
    render(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );

    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-health-freshness")).toContain("age 0.4s");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (0.2s)");

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-health-freshness")).toContain("age 4.4s");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (4.2s)");

    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).toContain("age 5.5s");
    expect(textOf("status-health-freshness")).not.toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).toContain("stale (5.3s)");
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");
  });

  it("keeps unknown ages unknown as time advances", () => {
    vi.useFakeTimers();
    const unknown = normalizeVehicleStatus({
      connected: true,
      telemetry_age_s: null,
      health: { estimator: { status: "unknown", age_s: null } },
    });
    render(
      <VehicleStatusPanel
        mode="local"
        status={unknown}
        telemetry={FULL_TELEMETRY}
      />,
    );

    expect(textOf("status-health-freshness")).toContain("never observed");
    expect(textOf("status-telemetry-freshness")).toContain("age n/a");

    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(textOf("status-health-freshness")).toContain("never observed");
    expect(textOf("status-health-freshness")).not.toContain("fresh");
    expect(textOf("status-telemetry-freshness")).toContain("age n/a");
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");
  });

  it("keeps disconnected observations cached as time advances", () => {
    vi.useFakeTimers();
    const disconnected = normalizeVehicleStatus({
      connected: false,
      telemetry_age_s: 0.1,
      health: { estimator: { status: "observed", age_s: 0.4 } },
    });
    render(
      <VehicleStatusPanel
        mode="local"
        status={disconnected}
        telemetry={FULL_TELEMETRY}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).toContain("link down");
    expect(textOf("status-health-freshness")).not.toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).toContain("cached (link down)");
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");
  });

  it("resets the freshness baseline only for a new status snapshot", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(textOf("status-health-freshness")).toContain("age 4.4s");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (4.2s)");

    const nextStatus = { ...FULL_STATUS };
    rerender(
      <VehicleStatusPanel
        mode="local"
        status={nextStatus}
        telemetry={FULL_TELEMETRY}
      />,
    );
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-health-freshness")).toContain("age 0.4s");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (0.2s)");

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-telemetry-freshness")).toContain("stale (5.2s)");
  });

  it("does not reset the baseline on unrelated rerenders", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(textOf("status-health-freshness")).toContain("age 3.4s");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (3.2s)");

    rerender(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
        note="unrelated update"
      />,
    );
    expect(textOf("status-health-freshness")).toContain("age 3.4s");
    expect(textOf("status-health-freshness")).not.toContain("age 0.4s");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (3.2s)");

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-telemetry-freshness")).toContain("stale (5.7s)");
  });

  it("does not show an old snapshot as fresh after a mode switch", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (0.2s)");

    rerender(
      <VehicleStatusPanel
        mode="mock"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).not.toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).not.toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");
  });

  it("does not let an abandoned render pollute the committed freshness baseline", () => {
    vi.useFakeTimers();
    render(<ConcurrentPanelHarness />);
    expect(textOf("status-mode")).toContain("GUIDED");
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-health-freshness")).toContain("age 0.4s");

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).toContain("age 6.4s");

    // Start a transition to a new status that suspends and is abandoned.
    fireEvent.click(screen.getByText("stage other status"));
    expect(textOf("status-mode")).toContain("GUIDED");
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).not.toContain(
      "fresh observation",
    );

    // An urgent rerender of the committed snapshot must not be rebased by the
    // abandoned render's candidate baseline.
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(textOf("status-mode")).toContain("GUIDED");
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).toContain("age 6.5s");
    expect(textOf("status-health-freshness")).not.toContain(
      "fresh observation",
    );
  });

  it("fails closed when the fallback wall clock moves backwards", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    vi.stubGlobal("performance", undefined);
    render(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (0.2s)");

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-health-freshness")).toContain("age 4.4s");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (4.2s)");

    const ageBeforeRollback = (() => {
      const match = /age ([0-9.]+)s/.exec(
        textOf("status-health-freshness"),
      );
      if (match === null) throw new Error("health age missing");
      return Number(match[1]);
    })();

    // Roll the wall clock back by an hour. Elapsed local time must neither
    // rewind nor freeze: the old observation fails closed to stale.
    vi.setSystemTime(new Date("2025-12-31T23:00:00Z"));
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).not.toContain(
      "fresh observation",
    );
    expect(textOf("status-telemetry-freshness")).toContain("stale (");
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");

    const ageAfterRollback = (() => {
      const match = /age ([0-9.]+)s/.exec(
        textOf("status-health-freshness"),
      );
      if (match === null) throw new Error("health age missing");
      return Number(match[1]);
    })();
    expect(ageAfterRollback).toBeGreaterThan(ageBeforeRollback);

    // The fallback clock keeps moving monotonically afterwards.
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).not.toContain(
      "fresh observation",
    );
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");
    const ageLater = (() => {
      const match = /age ([0-9.]+)s/.exec(
        textOf("status-health-freshness"),
      );
      if (match === null) throw new Error("health age missing");
      return Number(match[1]);
    })();
    expect(ageLater).toBeGreaterThan(ageAfterRollback);
  });

  it("does not show fresh telemetry when telemetry data is missing", () => {
    vi.useFakeTimers();
    const status = normalizeVehicleStatus({
      connected: true,
      telemetry_age_s: 0.2,
      health: { estimator: { status: "observed", age_s: 0.4 } },
    });
    const { rerender } = render(
      <VehicleStatusPanel mode="local" status={status} telemetry={null} />,
    );
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");
    expect(textOf("status-telemetry-freshness")).toContain("age n/a");
    expect(textOf("status-position")).toContain("n/a");

    rerender(
      <VehicleStatusPanel
        mode="local"
        status={status}
        telemetry={{
          position: null,
          timestamp: null,
          attitude: null,
          velocity: null,
        }}
      />,
    );
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");
    expect(textOf("status-telemetry-freshness")).toContain("age n/a");
  });

  it("clears its freshness timer on unmount", () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses a monotonic clock when the wall clock jumps", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    render(
      <VehicleStatusPanel
        mode="local"
        status={FULL_STATUS}
        telemetry={FULL_TELEMETRY}
      />,
    );
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (0.2s)");

    // A forward wall-clock jump must not age observations by itself.
    vi.setSystemTime(new Date("2026-01-01T01:00:00Z"));
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(textOf("status-health-freshness")).toContain("fresh observation");
    expect(textOf("status-health-freshness")).toContain("age 0.5s");
    expect(textOf("status-telemetry-freshness")).toContain("fresh (0.3s)");

    // A backward wall-clock jump must not make elapsed local time negative.
    vi.setSystemTime(new Date("2025-12-31T23:00:00Z"));
    act(() => {
      vi.advanceTimersByTime(5200);
    });
    expect(textOf("status-health-freshness")).toContain("stale cached");
    expect(textOf("status-health-freshness")).not.toContain("fresh observation");
    expect(textOf("status-telemetry-freshness")).toContain("stale (5.5s)");
    expect(textOf("status-telemetry-freshness")).not.toContain("fresh (");
  });
});
