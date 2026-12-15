/** Dry-run review panel: bridge mode selection, the Local Dry-Run warning,
 * Local Host health, validation errors/warnings, and the normalized mavctl
 * result (checks, reason, message, hint, exit code). */
import type { LocalHostError } from "../bridge/LocalHostMavctlClient";
import type { BridgeMode, DryRunResult, MockScenario } from "../bridge/types";
import type { HostHealth } from "../host/protocol";
import type { MissionIssue } from "../mission/types";

export interface DryRunPanelProps {
  mode: BridgeMode;
  scenario: MockScenario;
  isValidMission: boolean;
  busy: boolean;
  hostBusy: boolean;
  hostHealth: HostHealth | null;
  hostError: LocalHostError | null;
  statusError: LocalHostError | null;
  result: DryRunResult | null;
  /** Validation issues are shown before any result. */
  validationIssues?: readonly MissionIssue[];
  /** Non-blocking planner warnings (e.g. no waypoint items). */
  warnings?: readonly string[];
  onModeChange(mode: BridgeMode): void;
  onScenarioChange(scenario: MockScenario): void;
  onRefreshHost(): void;
  onRunDryRun(): void;
}

const SCENARIOS: readonly MockScenario[] = [
  "pass",
  "mission_requires_disarmed",
  "ground_state_stale",
  "not_connected",
  "invalid_mission",
];

export function DryRunPanel({
  mode,
  scenario,
  isValidMission,
  busy,
  hostBusy,
  hostHealth,
  hostError,
  statusError,
  result,
  validationIssues = [],
  warnings = [],
  onModeChange,
  onScenarioChange,
  onRefreshHost,
  onRunDryRun,
}: DryRunPanelProps) {
  return (
    <div className="panel" data-testid="dry-run-panel">
      <h2>mavctl dry-run</h2>
      <label style={{ marginRight: "0.75rem" }}>
        bridge
        <select
          aria-label="bridge mode"
          value={mode}
          onChange={(event) => onModeChange(event.target.value as BridgeMode)}
        >
          <option value="mock">Mock (default)</option>
          <option value="local">Local Dry-Run Mode</option>
        </select>
      </label>

      {mode === "local" ? (
        <>
          <p
            className="safety-banner"
            style={{ margin: "0.4rem 0" }}
            data-testid="local-dry-run-warning"
          >
            <strong>Local Dry-Run Mode:</strong> Only{" "}
            <code>mavctl mission upload --confirm --dry-run --json</code> is
            permitted. No mission is uploaded. No vehicle state is changed.
          </p>
          <p
            style={{ margin: "0.2rem 0", fontSize: "0.8rem", color: "#9aa4b2" }}
            data-testid="local-dry-run-assurance"
          >
            No mission will be uploaded. No vehicle state will change.
          </p>

          <div data-testid="local-host-status" style={{ margin: "0.4rem 0" }}>
            {hostBusy && (
              <p
                style={{ margin: "0.2rem 0", fontSize: "0.85rem", color: "#9aa4b2" }}
                data-testid="local-host-checking"
              >
                checking local host…
              </p>
            )}
            {!hostBusy && hostError !== null && (
              <p
                className="validation-list"
                style={{ margin: "0.2rem 0" }}
                data-testid="local-host-error"
              >
                reason={hostError.reason}: {hostError.message}
                <span style={{ color: "#9aa4b2" }}> hint: {hostError.hint}</span>
              </p>
            )}
            {!hostBusy && hostHealth !== null && (
              <p
                style={{ margin: "0.2rem 0", fontSize: "0.85rem" }}
                data-testid="local-host-health"
              >
                local host <code>{hostHealth.host}</code> · dryRunOnly=
                {String(hostHealth.dryRunOnly)} · mavctlAvailable=
                {String(hostHealth.mavctlAvailable)}
              </p>
            )}
            {!hostBusy && hostHealth !== null && !hostHealth.mavctlAvailable && (
              <p
                style={{ margin: "0.2rem 0", fontSize: "0.85rem", color: "#e5c07b" }}
                data-testid="local-host-mavctl-unavailable"
              >
                reason=mavctl_unavailable · install mavctl or switch to Mock
                Mode
              </p>
            )}
            {!hostBusy &&
              statusError !== null &&
              hostHealth?.mavctlAvailable !== false && (
                <p
                  className="validation-list"
                  style={{ margin: "0.2rem 0" }}
                  data-testid="local-status-error"
                >
                  status unavailable: reason={statusError.reason}:{" "}
                  {statusError.message}
                </p>
              )}
            <button
              type="button"
              data-testid="refresh-host-button"
              disabled={hostBusy}
              onClick={onRefreshHost}
            >
              Re-check local host
            </button>
          </div>

          <p style={{ margin: "0.2rem 0", fontSize: "0.8rem", color: "#9aa4b2" }}>
            The mavctl binary is configured on the host process (
            <code>NAVWEAVE_MAVCTL_BIN</code>), not by the browser.
          </p>
        </>
      ) : (
        <label>
          mock scenario
          <select
            aria-label="mock scenario"
            value={scenario}
            onChange={(event) => onScenarioChange(event.target.value as MockScenario)}
          >
            {SCENARIOS.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}

      {validationIssues.length > 0 && (
        <div
          className="validation-block"
          data-testid="dry-run-validation-errors"
        >
          <strong>Mission validation errors:</strong>
          <ul className="validation-list">
            {validationIssues.map((issue) => (
              <li key={`${issue.path}:${issue.message}`}>
                {issue.path}: {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <ul className="warning-list" data-testid="dry-run-warnings">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      <div style={{ marginTop: "0.5rem" }}>
        <button
          type="button"
          data-testid="run-dry-run-button"
          disabled={!isValidMission || busy || (mode === "local" && hostBusy)}
          onClick={onRunDryRun}
        >
          Run dry-run validation
        </button>
        {!isValidMission && (
          <span style={{ color: "#e06c75", marginLeft: "0.5rem", fontSize: "0.85rem" }}>
            fix validation issues to enable
          </span>
        )}
      </div>

      {result !== null && (
        <div data-testid="dry-run-result" style={{ marginTop: "0.5rem" }}>
          <p style={{ margin: "0.2rem 0", fontSize: "0.85rem" }}>
            <strong>{result.ok ? "PASS" : "REJECTED"}</strong> exit={result.exit_code}
            {result.reason !== null && <span> reason={result.reason}</span>}
          </p>
          <p style={{ margin: "0.2rem 0", fontSize: "0.85rem" }}>{result.message}</p>
          {result.hint !== null && (
            <p style={{ margin: "0.2rem 0", fontSize: "0.85rem", color: "#9aa4b2" }}>
              hint: {result.hint}
            </p>
          )}
          {result.checks.length > 0 && (
            <ul className="waypoint-list" style={{ fontSize: "0.85rem" }}>
              {result.checks.map((check) => (
                <li key={check.name}>
                  {check.passed ? "✓" : "✗"} {check.name}: {check.detail}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
