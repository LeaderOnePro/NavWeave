/** NavWeave planning app: map planning workspace + waypoint editor +
 * preview + export + mavctl dry-run review (Mock default, local opt-in).
 *
 * v1 scope: spatial mission planning, validation, preview, export/import.
 * The local bridge is dry-run-only; see src/bridge/ and
 * docs/MAVCTL_CONTRACT.md. This UI never executes flight commands.
 */
import { useMemo, useRef, useState } from "react";

import { DryRunPanel } from "../components/DryRunPanel";
import { SafetyBanner } from "../components/SafetyBanner";
import { MissionPreview } from "../components/MissionPreview";
import { VehicleStatusPanel } from "../components/VehicleStatusPanel";
import { WaypointList } from "../components/WaypointList";
import { LocalHostMavctlClient } from "../bridge/LocalHostMavctlClient";
import { MockMavctlClient } from "../bridge/MockMavctlClient";
import type { BridgeMode, DryRunResult, MockScenario } from "../bridge/types";
import { PlanningMap } from "../map/PlanningMap";
import { toGeoPoint } from "../map/geo";
import { resolveReferenceOrigin } from "../map/viewport";
import {
  createMissionFromPlannerState,
  createPlannerStateFromMission,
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
  const warnings = useMemo(
    () =>
      planner.planner.waypoints.length === 0
        ? ["Mission has no waypoint items."]
        : [],
    [planner.planner.waypoints.length],
  );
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

  const referenceOrigin = useMemo(
    () =>
      resolveReferenceOrigin({
        mode: bridgeMode,
        homePosition: toGeoPoint(vehicleStatus.home_position),
      }),
    [bridgeMode, vehicleStatus.home_position],
  );
  const vehiclePosition = useMemo(
    () => toGeoPoint(vehicleStatus.position),
    [vehicleStatus.position],
  );

  const vehicleNote =
    bridgeMode === "mock"
      ? null
      : localHost.busy
        ? "loading status from the local host…"
        : localHost.statusError !== null
          ? `status unavailable: reason=${localHost.statusError.reason}`
          : localHost.status === null
            ? "status unavailable: reason=local_host_unavailable"
            : localHost.telemetryError !== null
              ? `telemetry unavailable: reason=${localHost.telemetryError.reason}`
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
    const restored = createPlannerStateFromMission(parsed, referenceOrigin.point);
    planner.setHome(referenceOrigin.point);
    planner.setGlobalAltitude(restored.globalAltitudeM);
    planner.replaceWaypoints(restored.waypoints);
  };

  const runDryRun = async () => {
    // Invalid missions never reach the bridge; validation errors take
    // priority in the UI and the button is disabled.
    if (issues.length > 0) {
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
        <PlanningMap
          home={referenceOrigin.point}
          referenceOriginLabel={referenceOrigin.label}
          vehiclePosition={vehiclePosition}
          waypoints={planner.planner.waypoints}
          selectedWaypointId={planner.selectedWaypointId}
          planningArea={planner.planner.planningArea ?? []}
          onAddWaypoint={planner.addWaypointAt}
          onSelectWaypoint={planner.selectWaypoint}
          onDeleteWaypoint={planner.deleteWaypoint}
          onMoveWaypoint={(id, latDeg, lonDeg) =>
            planner.updateWaypoint(id, { latDeg, lonDeg })
          }
          onAddAreaPoint={planner.addAreaPoint}
          onClearArea={planner.clearArea}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", flex: 1 }}>
          <VehicleStatusPanel
            mode={bridgeMode}
            status={vehicleStatus}
            note={vehicleNote}
            onRefresh={bridgeMode === "local" ? localHost.refresh : undefined}
            refreshing={localHost.busy}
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
                  value={
                    !planner.mockToggles.healthObserved
                      ? "unknown"
                      : planner.mockToggles.healthStale === true
                        ? "stale"
                        : "observed"
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    planner.setMockToggles({
                      ...planner.mockToggles,
                      healthObserved: value !== "unknown",
                      healthStale: value === "stale",
                    });
                  }}
                >
                  <option value="observed">observed</option>
                  <option value="stale">stale</option>
                  <option value="unknown">unknown</option>
                </select>
              </label>
            </div>
          )}
          <WaypointList
            waypoints={planner.planner.waypoints}
            globalAltitudeM={planner.planner.globalAltitudeM}
            selectedWaypointId={planner.selectedWaypointId}
            onSelect={planner.selectWaypoint}
            onGlobalAltitudeChange={planner.setGlobalAltitude}
            onLatLonChange={(id, latDeg, lonDeg) =>
              planner.updateWaypoint(id, { latDeg, lonDeg })
            }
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
            validationIssues={issues}
            warnings={warnings}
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
          <MissionPreview json={json} issues={issues} warnings={warnings} />
        </div>
      </main>
    </div>
  );
}
