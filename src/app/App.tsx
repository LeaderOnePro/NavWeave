/** NavWeave planning app: canvas + waypoint editor + preview + export +
 * mavctl dry-run review (Mock default, local opt-in).
 *
 * v0 scope: planning, validation, preview, export/import. The local bridge
 * is dry-run-only; see src/bridge/ and docs/MAVCTL_CONTRACT.md.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { DryRunPanel } from "../components/DryRunPanel";
import { MissionDownloadComparison } from "../components/MissionDownloadComparison";
import { SafetyBanner } from "../components/SafetyBanner";
import { MissionMapCanvas } from "../components/MissionMapCanvas";
import { MissionPreview } from "../components/MissionPreview";
import { VehicleStatusPanel } from "../components/VehicleStatusPanel";
import { WaypointList } from "../components/WaypointList";
import {
  LOCAL_HOST_UNAVAILABLE_HINT,
  LocalHostError,
  LocalHostMavctlClient,
} from "../bridge/LocalHostMavctlClient";
import { MockMavctlClient } from "../bridge/MockMavctlClient";
import {
  toTelemetryDetail,
  toVehicleStatusDetail,
} from "../bridge/normalize";
import type {
  BridgeMode,
  DryRunResult,
  MockScenario,
  TelemetryDetail,
} from "../bridge/types";
import {
  createMissionFromPlannerState,
  createPlannerStateFromMission,
  MAX_PLANNER_WAYPOINTS,
} from "../mission/transforms";
import { isMissionV1, validateMission } from "../mission/validation";
import { serializeMission } from "../mission/serialize";
import { UNKNOWN_VEHICLE_STATUS } from "../vehicle/unknown";
import type { VehicleStatus } from "../vehicle/types";
import { useLocalHost } from "../hooks/useLocalHost";
import { usePlanner } from "../hooks/usePlanner";

interface TelemetrySnapshot {
  status: VehicleStatus;
  refreshToken: number;
  detail: TelemetryDetail;
}

export function App() {
  const planner = usePlanner();
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Bridge state: Mock by default; Local dry-run is an explicit opt-in.
  const [bridgeMode, setBridgeMode] = useState<BridgeMode>("mock");
  const [mockScenario, setMockScenario] = useState<MockScenario>("pass");
  const [dryRunResult, setDryRunResult] = useState<DryRunResult | null>(null);
  const [dryRunBusy, setDryRunBusy] = useState(false);
  const [telemetrySnapshot, setTelemetrySnapshot] =
    useState<TelemetrySnapshot | null>(null);
  const [telemetryError, setTelemetryError] = useState<LocalHostError | null>(null);
  const [telemetryBusy, setTelemetryBusy] = useState(false);
  const [telemetryRefreshToken, setTelemetryRefreshToken] = useState(0);
  const [pendingStatusRefresh, setPendingStatusRefresh] = useState(false);
  const statusRefreshBaselineRef = useRef<{
    status: VehicleStatus | null;
    statusError: LocalHostError | null;
  } | null>(null);
  const localHost = useLocalHost(bridgeMode === "local");

  // The hook keeps the previous status while a refresh is in flight and only
  // flips `busy` in an effect, so track the status snapshot at refresh start
  // as well. Telemetry must wait for the refreshed status/error before being
  // requested; otherwise a fast telemetry response could bind to old status.
  const statusRefreshBaseline = statusRefreshBaselineRef.current;
  const statusRefreshSettled =
    pendingStatusRefresh &&
    !localHost.busy &&
    statusRefreshBaseline !== null &&
    (localHost.status === null ||
      localHost.status !== statusRefreshBaseline.status ||
      localHost.statusError !== statusRefreshBaseline.statusError);
  const statusRequestPending =
    localHost.busy || (pendingStatusRefresh && !statusRefreshSettled);

  useEffect(() => {
    if (!statusRefreshSettled) {
      return;
    }
    statusRefreshBaselineRef.current = null;
    setPendingStatusRefresh(false);
  }, [statusRefreshSettled]);

  // Current position and relative_alt_m come from `mavctl telemetry --json`
  // (via the existing safe LocalHost client), never from status VehicleState.
  useEffect(() => {
    if (bridgeMode !== "local") {
      setTelemetrySnapshot(null);
      setTelemetryError(null);
      setTelemetryBusy(false);
      return;
    }
    if (statusRequestPending) {
      setTelemetrySnapshot(null);
      setTelemetryError(null);
      setTelemetryBusy(false);
      return;
    }
    const status = localHost.status;
    if (status === null || localHost.statusError !== null) {
      setTelemetrySnapshot(null);
      setTelemetryError(null);
      setTelemetryBusy(false);
      return;
    }
    let cancelled = false;
    const client = new LocalHostMavctlClient();
    const requestToken = telemetryRefreshToken;
    setTelemetryBusy(true);
    setTelemetryError(null);
    void (async () => {
      try {
        const next = await client.getTelemetry();
        if (!cancelled) {
          setTelemetrySnapshot({
            status,
            refreshToken: requestToken,
            detail: toTelemetryDetail(next),
          });
        }
      } catch (error) {
        if (!cancelled) {
          setTelemetrySnapshot(null);
          setTelemetryError(telemetryErrorFrom(error));
        }
      } finally {
        if (!cancelled) {
          setTelemetryBusy(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    bridgeMode,
    localHost.status,
    localHost.statusError,
    telemetryRefreshToken,
    statusRequestPending,
  ]);

  // Telemetry is only usable for the exact status snapshot and refresh
  // request it was fetched for; a new snapshot/refresh hides the old payload
  // immediately instead of presenting it as a fresh observation.
  const telemetry =
    bridgeMode === "local" &&
    !statusRequestPending &&
    localHost.status !== null &&
    localHost.statusError === null &&
    telemetrySnapshot !== null &&
    telemetrySnapshot.status === localHost.status &&
    telemetrySnapshot.refreshToken === telemetryRefreshToken
      ? telemetrySnapshot.detail
      : null;

  const mission = useMemo(
    () => createMissionFromPlannerState(planner.planner),
    [planner.planner],
  );
  const issues = useMemo(() => validateMission(mission), [mission]);
  const json = useMemo(() => serializeMission(mission), [mission]);
  const rawVehicleStatus = useMemo(() => {
    if (bridgeMode === "mock") {
      // Sync accessor: the mock client's status honors the scenario
      // (not_connected renders disconnected) without an async useMemo.
      return new MockMavctlClient(mockScenario, planner.mockToggles).getStatusSync();
    }
    // Local mode never fabricates mock vehicle data: it shows the host's
    // `mavctl status --json` result or an honest unknown state.
    return localHost.status ?? UNKNOWN_VEHICLE_STATUS;
  }, [bridgeMode, mockScenario, planner.mockToggles, localHost.status]);
  const vehicleStatus = useMemo(
    () => toVehicleStatusDetail(rawVehicleStatus),
    [rawVehicleStatus],
  );
  const telemetryDetail = useMemo<TelemetryDetail | null>(() => {
    if (bridgeMode === "mock") {
      // The mock client's telemetry is its status position; mock has no
      // relative altitude stream, so it stays honest n/a.
      const position = rawVehicleStatus.position;
      return {
        position:
          position === null
            ? null
            : {
                lat_deg: position.lat_deg,
                lon_deg: position.lon_deg,
                alt_msl_m: null,
                relative_alt_m: null,
              },
        timestamp: null,
        attitude: null,
        velocity: null,
      };
    }
    return telemetry;
  }, [bridgeMode, rawVehicleStatus.position, telemetry]);

  const vehicleNote =
    bridgeMode === "mock"
      ? null
      : localHost.busy
        ? "loading status from the local host…"
        : localHost.statusError !== null
          ? `status unavailable: reason=${localHost.statusError.reason}`
          : localHost.status === null
            ? "status unavailable: reason=local_host_unavailable"
            : telemetryBusy
              ? "loading telemetry from the local host…"
              : telemetryError !== null
                ? `telemetry unavailable: reason=${telemetryError.reason}`
                : telemetry === null
                  ? "loading telemetry from the local host…"
                  : null;

  const exportMission = () => {
    const blob = new Blob([`${json}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "mission.json";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importMission = async (file: File) => {
    setImportError(null);
    // jsdom's File lacks Blob.text(); real browsers have it. Read with
    // FileReader when text() is unavailable.
    let text: string;
    try {
      text =
        typeof file.text === "function"
          ? await file.text()
          : await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(new Error("could not read file"));
              reader.onabort = () => reject(new Error("file read was aborted"));
              reader.readAsText(file);
            });
    } catch (error) {
      setImportError(
        `could not read file: ${error instanceof Error ? error.message : String(error)} — current plan kept`,
      );
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch (error) {
      setImportError(
        `invalid JSON: ${error instanceof Error ? error.message : String(error)} — current plan kept`,
      );
      return;
    }
    const found = validateMission(parsed);
    if (found.length > 0 || !isMissionV1(parsed)) {
      setImportError(
        `rejected: ${found.length} validation issue(s), first: ${found[0]?.path} ${found[0]?.message} — current plan kept`,
      );
      return;
    }
    // Lossless-only import: reject `land` or any shape this planner cannot
    // round-trip as takeoff → (≤ 98) waypoints → rtl. Never mutate the
    // current plan on failure.
    const home = planner.planner.home;
    const restored = createPlannerStateFromMission(parsed, home);
    if (!restored.ok) {
      setImportError(`rejected: ${restored.errors.join("; ")} — current plan kept`);
      return;
    }
    if (!planner.applyImportedPlan(restored.state)) {
      setImportError("rejected: imported plan failed planner guards — current plan kept");
      return;
    }
    setImportError(null);
    setDryRunResult(null);
  };

  const isDraft = planner.planner.waypoints.length === 0;
  const draftReason = isDraft
    ? `zero-waypoint draft (0/${MAX_PLANNER_WAYPOINTS} normal waypoints): add at least one normal waypoint before running dry-run. The draft JSON can still be exported.`
    : null;
  const canRunDryRun = issues.length === 0 && !isDraft;

  useEffect(() => {
    if (isDraft) {
      setDryRunResult(null);
    }
  }, [isDraft]);

  const runDryRun = async () => {
    if (planner.planner.waypoints.length === 0 || issues.length > 0) {
      return;
    }
    setDryRunBusy(true);
    try {
      // Mock is the default. Local Dry-Run Mode goes through the loopback
      // Local Host via same-origin /api/* — the browser never spawns
      // processes and never imports Node built-ins.
      const client =
        bridgeMode === "mock"
          ? new MockMavctlClient(mockScenario, planner.mockToggles)
          : new LocalHostMavctlClient();
      const result = await client.validateMissionDryRun(mission);
      setDryRunResult(result);
    } catch (error) {
      setDryRunResult({
        ok: false,
        exit_code: -1,
        reason: "bridge_error",
        message: error instanceof Error ? error.message : String(error),
        hint: null,
        checks: [],
      });
    } finally {
      setDryRunBusy(false);
    }
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>NavWeave — Mission Planning</h1>
        <p className="app-tagline">
          NavWeave plans and reviews missions. mavctl executes them safely.
        </p>
      </header>
      <SafetyBanner mode={bridgeMode} />
      <main className="app-main">
        <MissionMapCanvas
          home={planner.planner.home}
          vehiclePosition={planner.planner.vehiclePosition}
          waypoints={planner.planner.waypoints}
          selectedWaypointId={planner.selectedWaypointId}
          pixelsPerMetre={1.2}
          onAddWaypoint={planner.addWaypointAt}
          onSelectWaypoint={planner.selectWaypoint}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", flex: 1 }}>
          <VehicleStatusPanel
            mode={bridgeMode}
            status={vehicleStatus}
            telemetry={telemetryDetail}
            note={vehicleNote}
          />
          {bridgeMode === "mock" && (
            <div className="panel" data-testid="mock-toggles-panel">
              <h2>Mock state (development)</h2>
              <label style={{ marginRight: "0.75rem" }}>
                connected
                <select
                  aria-label="mock connected toggle"
                  value={planner.mockToggles.connected ? "yes" : "no"}
                  onChange={(event) =>
                    planner.setMockToggles({
                      ...planner.mockToggles,
                      connected: event.target.value === "yes",
                    })
                  }
                >
                  <option value="yes">connected</option>
                  <option value="no">disconnected</option>
                </select>
              </label>
              <label style={{ marginRight: "0.75rem" }}>
                gps
                <select
                  aria-label="mock gps toggle"
                  value={planner.mockToggles.gpsReady ? "ready" : "unavailable"}
                  onChange={(event) =>
                    planner.setMockToggles({
                      ...planner.mockToggles,
                      gpsReady: event.target.value === "ready",
                    })
                  }
                >
                  <option value="ready">rtk_fixed</option>
                  <option value="unavailable">no_gps</option>
                </select>
              </label>
              <label>
                health
                <select
                  aria-label="mock health toggle"
                  value={planner.mockToggles.healthObserved ? "observed" : "unknown"}
                  onChange={(event) =>
                    planner.setMockToggles({
                      ...planner.mockToggles,
                      healthObserved: event.target.value === "observed",
                    })
                  }
                >
                  <option value="observed">observed</option>
                  <option value="unknown">unknown</option>
                </select>
              </label>
            </div>
          )}
          <WaypointList
            waypoints={planner.planner.waypoints}
            globalAltitudeM={planner.planner.globalAltitudeM}
            selectedWaypointId={planner.selectedWaypointId}
            plannerError={planner.plannerError}
            onGlobalAltitudeChange={planner.setGlobalAltitude}
            onAltitudeChange={(id, altitudeM) => planner.updateWaypoint(id, { altitudeM })}
            onHoldChange={(id, holdS) => planner.updateWaypoint(id, { holdS })}
            onAcceptRadiusChange={(id, acceptRadiusM) =>
              planner.updateWaypoint(id, { acceptRadiusM })
            }
            onLatChange={(id, latDeg) => planner.updateWaypoint(id, { latDeg })}
            onLonChange={(id, lonDeg) => planner.updateWaypoint(id, { lonDeg })}
            onMove={planner.moveWaypoint}
            onDelete={planner.deleteWaypoint}
          />
          <DryRunPanel
            mode={bridgeMode}
            scenario={mockScenario}
            isValidMission={canRunDryRun}
            disabledReason={draftReason}
            busy={dryRunBusy}
            hostBusy={localHost.busy}
            hostHealth={localHost.health}
            hostError={localHost.healthError}
            statusError={localHost.statusError}
            result={dryRunResult}
            onModeChange={(next) => {
              setBridgeMode(next);
              setDryRunResult(null);
            }}
            onScenarioChange={setMockScenario}
            onRefreshHost={() => {
              statusRefreshBaselineRef.current = {
                status: localHost.status,
                statusError: localHost.statusError,
              };
              setPendingStatusRefresh(true);
              localHost.refresh();
              setTelemetryRefreshToken((token) => token + 1);
            }}
            onRunDryRun={() => void runDryRun()}
          />
          <div className="panel" data-testid="export-import-panel">
            <h2>Export / Import</h2>
            <button type="button" onClick={exportMission} data-testid="export-button">
              Export mission.json
            </button>{" "}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-testid="import-button"
            >
              Import mission.json
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: "none" }}
              aria-label="import mission json file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) {
                  void importMission(file);
                }
              }}
            />
            <p style={{ margin: "0.4rem 0 0", fontSize: "0.8rem", color: isDraft ? "#e5c07b" : "#9aa4b2" }} data-testid="export-draft-note">
              {isDraft
                ? "Draft export allowed: this mission has 0 normal waypoints (unfinished draft: takeoff → rtl). JSON export is available for review, while dry-run is disabled until you add at least 1 waypoint."
                : `Route: home → ${planner.planner.waypoints.length} waypoint(s) → rtl (returns to home). Maximum ${MAX_PLANNER_WAYPOINTS} normal waypoints.`}
            </p>
            {importError !== null && (
              <p className="validation-list" data-testid="import-error" style={{ marginTop: "0.4rem" }}>
                {importError}
              </p>
            )}
          </div>
          <MissionPreview
            json={json}
            issues={issues}
            note={isDraft ? draftReason : null}
          />
          <MissionDownloadComparison
            currentMission={mission}
            currentIsDraft={isDraft}
          />
        </div>
      </main>
    </div>
  );
}

function telemetryErrorFrom(error: unknown): LocalHostError {
  if (error instanceof LocalHostError) {
    return error;
  }
  return new LocalHostError(
    "local_host_unavailable",
    "local host unavailable while requesting telemetry",
    LOCAL_HOST_UNAVAILABLE_HINT,
    null,
    [],
  );
}
