/** NavWeave planning app: canvas + waypoint editor + preview + export +
 * mavctl dry-run review (Mock default, local opt-in).
 *
 * v0 scope: planning, validation, preview, export/import. The local bridge
 * is dry-run-only; see src/bridge/ and docs/MAVCTL_CONTRACT.md.
 */
import { useMemo, useRef, useState } from "react";

import { DryRunPanel } from "../components/DryRunPanel";
import { SafetyBanner } from "../components/SafetyBanner";
import { MissionMapCanvas } from "../components/MissionMapCanvas";
import { MissionPreview } from "../components/MissionPreview";
import { VehicleStatusPanel } from "../components/VehicleStatusPanel";
import { WaypointList } from "../components/WaypointList";
import { LocalHostMavctlClient } from "../bridge/LocalHostMavctlClient";
import { MockMavctlClient } from "../bridge/MockMavctlClient";
import type { BridgeMode, DryRunResult, MockScenario } from "../bridge/types";
import {
  createMissionFromPlannerState,
  createPlannerStateFromMission,
  initialPlannerState,
} from "../mission/transforms";
import { isMissionV1, validateMission } from "../mission/validation";
import { serializeMission } from "../mission/serialize";
import { UNKNOWN_VEHICLE_STATUS } from "../vehicle/unknown";
import { useLocalHost } from "../hooks/useLocalHost";
import { usePlanner } from "../hooks/usePlanner";

export function App() {
  const planner = usePlanner();
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Bridge state: Mock by default; Local dry-run is an explicit opt-in.
  const [bridgeMode, setBridgeMode] = useState<BridgeMode>("mock");
  const [mockScenario, setMockScenario] = useState<MockScenario>("pass");
  const [dryRunResult, setDryRunResult] = useState<DryRunResult | null>(null);
  const [dryRunBusy, setDryRunBusy] = useState(false);
  const localHost = useLocalHost(bridgeMode === "local");

  const mission = useMemo(
    () => createMissionFromPlannerState(planner.planner),
    [planner.planner],
  );
  const issues = useMemo(() => validateMission(mission), [mission]);
  const json = useMemo(() => serializeMission(mission), [mission]);
  const vehicleStatus = useMemo(() => {
    if (bridgeMode === "mock") {
      // Sync accessor: the mock client's status honors the scenario
      // (not_connected renders disconnected) without an async useMemo.
      return new MockMavctlClient(mockScenario, planner.mockToggles).getStatusSync();
    }
    // Local mode never fabricates mock vehicle data: it shows the host's
    // `mavctl status --json` result or an honest unknown state.
    return localHost.status ?? UNKNOWN_VEHICLE_STATUS;
  }, [bridgeMode, mockScenario, planner.mockToggles, localHost.status]);

  const vehicleNote =
    bridgeMode === "mock"
      ? null
      : localHost.busy
        ? "loading status from the local host…"
        : localHost.statusError !== null
          ? `status unavailable: reason=${localHost.statusError.reason}`
          : localHost.status === null
            ? "status unavailable: reason=local_host_unavailable"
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
    // jsdom's File lacks Blob.text(); real browsers have it. Read with
    // FileReader when text() is unavailable.
    const text =
      typeof file.text === "function"
        ? await file.text()
        : await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("could not read file"));
            reader.readAsText(file);
          });
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch (error) {
      setImportError(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const found = validateMission(parsed);
    if (found.length > 0 || !isMissionV1(parsed)) {
      setImportError(
        `rejected: ${found.length} validation issue(s), first: ${found[0]?.path} ${found[0]?.message}`,
      );
      return;
    }
    setImportError(null);
    const home = initialPlannerState().home;
    planner.setHome(home);
    const restored = createPlannerStateFromMission(parsed, home);
    planner.setGlobalAltitude(restored.globalAltitudeM);
    planner.replaceWaypoints(restored.waypoints);
  };

  const runDryRun = async () => {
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
            onGlobalAltitudeChange={planner.setGlobalAltitude}
            onAltitudeChange={(id, altitudeM) => planner.updateWaypoint(id, { altitudeM })}
            onHoldChange={(id, holdS) => planner.updateWaypoint(id, { holdS })}
            onAcceptRadiusChange={(id, acceptRadiusM) =>
              planner.updateWaypoint(id, { acceptRadiusM })
            }
            onMove={planner.moveWaypoint}
            onDelete={planner.deleteWaypoint}
          />
          <DryRunPanel
            mode={bridgeMode}
            scenario={mockScenario}
            isValidMission={issues.length === 0}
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
            onRefreshHost={localHost.refresh}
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
            {importError !== null && (
              <p className="validation-list" data-testid="import-error" style={{ marginTop: "0.4rem" }}>
                {importError}
              </p>
            )}
          </div>
          <MissionPreview json={json} issues={issues} />
        </div>
      </main>
    </div>
  );
}
