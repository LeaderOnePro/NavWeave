import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LocalHostError } from "../src/bridge/LocalHostMavctlClient";
import type { DryRunResult } from "../src/bridge/types";
import { DryRunPanel } from "../src/components/DryRunPanel";
import type { HostHealth } from "../src/host/protocol";

const BASE = {
  mode: "mock" as const,
  scenario: "pass" as const,
  isValidMission: true,
  busy: false,
  hostBusy: false,
  hostHealth: null,
  hostError: null,
  statusError: null,
  result: null,
  onModeChange: vi.fn(),
  onScenarioChange: vi.fn(),
  onRefreshHost: vi.fn(),
  onRunDryRun: vi.fn(),
};

const HEALTH: HostHealth = {
  mode: "local-host-dry-run",
  host: "127.0.0.1",
  dryRunOnly: true,
  mavctlAvailable: true,
  mavctlPath: null,
};

const EXACT_WARNING =
  "Local Dry-Run Mode: Only mavctl mission upload --confirm --dry-run --json is permitted. No mission is uploaded. No vehicle state is changed.";

describe("DryRunPanel", () => {
  it("shows the exact Local Dry-Run Mode warning", () => {
    const { getByTestId } = render(<DryRunPanel {...BASE} mode="local" />);
    expect(getByTestId("local-dry-run-warning").textContent).toContain(
      EXACT_WARNING,
    );
  });

  it("shows the mock scenario selector in mock mode", () => {
    const { getByLabelText } = render(<DryRunPanel {...BASE} mode="mock" />);
    expect(getByLabelText("mock scenario")).toBeTruthy();
  });

  it("disables the dry-run button when the mission is invalid", () => {
    const { getByTestId } = render(
      <DryRunPanel {...BASE} isValidMission={false} />,
    );
    const button = getByTestId("run-dry-run-button") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("keeps the dry-run button enabled in local mode when the host is healthy", () => {
    const { getByTestId } = render(
      <DryRunPanel {...BASE} mode="local" hostHealth={HEALTH} />,
    );
    const button = getByTestId("run-dry-run-button") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it("renders guard checks, reason and hint from the result", () => {
    const result: DryRunResult = {
      ok: false,
      exit_code: 5,
      reason: "mission_requires_disarmed",
      message: "refusing to mission_upload: the vehicle is armed",
      hint: "disarm the vehicle first",
      checks: [
        { name: "confirm", passed: true, detail: "confirmed" },
        { name: "armed", passed: false, detail: "armed=true" },
      ],
    };
    const { getByTestId, getByText } = render(
      <DryRunPanel {...BASE} result={result} />,
    );
    expect(getByTestId("dry-run-result").textContent).toContain("REJECTED");
    expect(getByTestId("dry-run-result").textContent).toContain(
      "mission_requires_disarmed",
    );
    expect(getByText(/disarm the vehicle first/)).toBeTruthy();
    expect(getByText(/✓ confirm/)).toBeTruthy();
    expect(getByText(/✗ armed/)).toBeTruthy();
  });

  it("disables the button while a run is busy", () => {
    const { getByTestId } = render(<DryRunPanel {...BASE} busy />);
    expect((getByTestId("run-dry-run-button") as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("reports mode changes to the parent", () => {
    const onModeChange = vi.fn();
    const { getByLabelText } = render(
      <DryRunPanel {...BASE} onModeChange={onModeChange} />,
    );
    fireEvent.change(getByLabelText("bridge mode"), {
      target: { value: "local" },
    });
    expect(onModeChange).toHaveBeenCalledWith("local");
  });

  it("shows Local Host health in local mode", () => {
    const { getByTestId } = render(
      <DryRunPanel {...BASE} mode="local" hostHealth={HEALTH} />,
    );
    expect(getByTestId("local-host-health").textContent).toContain(
      "mavctlAvailable=true",
    );
    expect(getByTestId("local-host-health").textContent).toContain(
      "dryRunOnly=true",
    );
  });

  it("shows reason=local_host_unavailable when the host is down", () => {
    const error = new LocalHostError(
      "local_host_unavailable",
      "local host unavailable while requesting health",
      "start the local host (pnpm host) and retry, or switch to Mock Mode",
      null,
      [],
    );
    const { getByTestId } = render(
      <DryRunPanel {...BASE} mode="local" hostError={error} />,
    );
    const text = getByTestId("local-host-error").textContent ?? "";
    expect(text).toContain("reason=local_host_unavailable");
    expect(text).toContain("pnpm host");
  });

  it("shows reason=mavctl_unavailable when the binary is missing", () => {
    const { getByTestId } = render(
      <DryRunPanel
        {...BASE}
        mode="local"
        hostHealth={{ ...HEALTH, mavctlAvailable: false }}
      />,
    );
    expect(
      getByTestId("local-host-mavctl-unavailable").textContent,
    ).toContain("reason=mavctl_unavailable");
  });

  it("shows a status error from the host", () => {
    const error = new LocalHostError(
      "mavctl_unavailable",
      "could not run mavctl",
      "install mavctl or switch to Mock Mode",
      null,
      [],
    );
    const { getByTestId } = render(
      <DryRunPanel
        {...BASE}
        mode="local"
        hostHealth={HEALTH}
        statusError={error}
      />,
    );
    expect(getByTestId("local-status-error").textContent).toContain(
      "reason=mavctl_unavailable",
    );
  });

  it("shows validation errors first, warnings, and disables dry-run for invalid missions", () => {
    const { getByTestId, getByText } = render(
      <DryRunPanel
        {...BASE}
        isValidMission={false}
        validationIssues={[
          { path: "items[0].type", message: "first mission item must be 'takeoff'" },
        ]}
        warnings={["Mission has no waypoint items."]}
      />,
    );
    const errors = getByTestId("dry-run-validation-errors");
    expect(errors.textContent).toContain("items[0].type");
    expect(errors.textContent).toContain("first mission item must be 'takeoff'");
    expect(getByTestId("dry-run-warnings").textContent).toContain(
      "Mission has no waypoint items.",
    );
    expect((getByTestId("run-dry-run-button") as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(getByText(/fix validation issues to enable/)).toBeTruthy();
  });

  it("shows reason/message/hint/checks/exit code in Local Dry-Run Mode too", () => {
    const result: DryRunResult = {
      ok: false,
      exit_code: 4,
      reason: "not_connected",
      message: "vehicle not connected (no recent heartbeat)",
      hint: "start mavctl against a vehicle/SITL endpoint or stay in Mock Mode",
      checks: [{ name: "connected", passed: false, detail: "no heartbeat" }],
    };
    const { getByTestId } = render(
      <DryRunPanel
        {...BASE}
        mode="local"
        hostHealth={HEALTH}
        result={result}
      />,
    );
    const panel = getByTestId("dry-run-result").textContent ?? "";
    expect(panel).toContain("REJECTED");
    expect(panel).toContain("exit=4");
    expect(panel).toContain("reason=not_connected");
    expect(panel).toContain("vehicle not connected");
    expect(panel).toContain("start mavctl against a vehicle/SITL endpoint");
    expect(panel).toContain("connected: no heartbeat");
    expect(getByTestId("local-dry-run-assurance").textContent).toContain(
      "No mission will be uploaded. No vehicle state will change.",
    );
  });
});
