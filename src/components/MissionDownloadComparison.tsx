/**
 * Client-only read-only review of a saved `mavctl mission download --json`
 * response.
 *
 * Reads a local JSON file chosen by the user, parses it with the pure download
 * contract, shows the canonical snapshot (including read-only `land` items),
 * and compares it with the current planner Mission JSON v1. It never invokes
 * mavctl, the Local Host, `fetch`, or a subprocess, and never imports, applies,
 * uploads or replaces the current planner plan.
 */
import { useMemo, useRef, useState, type ChangeEvent } from "react";

import {
  parseMissionDownloadJson,
  type MissionDownloadResult,
  type MissionDownloadSnapshot,
} from "../mission/downloadContract";
import {
  compareMissionSnapshots,
  type MissionComparison,
} from "../mission/compare";
import type { MissionItem, MissionV1 } from "../mission/types";

export interface MissionDownloadComparisonProps {
  currentMission: MissionV1;
  /** True when the current planner plan has zero normal waypoints. */
  currentIsDraft?: boolean;
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("could not read file"));
    reader.onabort = () => reject(new Error("file read was aborted"));
    reader.readAsText(file);
  });
}

function itemDetails(item: MissionItem): string {
  switch (item.type) {
    case "takeoff":
      return `altitude_m=${item.altitude_m} m`;
    case "waypoint":
      return `lat_deg=${item.lat_deg}, lon_deg=${item.lon_deg}, altitude_m=${item.altitude_m} m, hold_s=${item.hold_s ?? 0}, accept_radius_m=${item.accept_radius_m ?? 0}`;
    case "land":
      return `lat_deg=${item.lat_deg}, lon_deg=${item.lon_deg}, altitude_m=${item.altitude_m} m, abort_alt_m=${item.abort_alt_m ?? 0} m`;
    case "rtl":
      return "terminal return-to-launch";
  }
}

function DownloadSnapshotView({
  snapshot,
}: {
  readonly snapshot: MissionDownloadSnapshot;
}) {
  const typeSequence =
    snapshot.items.length === 0
      ? "(none)"
      : snapshot.items.map((item) => item.type).join(" → ");
  return (
    <div data-testid="download-snapshot">
      <p
        data-testid="download-snapshot-summary"
        style={{ margin: "0.4rem 0", fontSize: "0.85rem" }}
      >
        Downloaded mission snapshot: version {snapshot.version} ·{" "}
        {snapshot.items.length} item(s) · types: {typeSequence}
      </p>
      <ol className="waypoint-list" data-testid="download-snapshot-items">
        {snapshot.items.map((item, index) => (
          <li
            key={`${index}-${item.type}`}
            data-testid={`download-item-${index}`}
            style={{ flexWrap: "wrap" }}
          >
            <span className="waypoint-index">{index + 1}</span>
            <span>{item.type}</span>
            <span style={{ color: "#9aa4b2", fontSize: "0.8rem" }}>
              {itemDetails(item)}
            </span>
            {item.type === "land" && (
              <span
                data-testid={`download-land-readonly-${index}`}
                style={{ color: "#e5c07b", fontSize: "0.8rem" }}
              >
                Land item — read-only in NavWeave POC; cannot be applied to the
                current planner yet.
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function ComparisonView({
  comparison,
  currentIsDraft,
}: {
  readonly comparison: MissionComparison;
  readonly currentIsDraft: boolean;
}) {
  return (
    <div data-testid="download-comparison" style={{ marginTop: "0.5rem" }}>
      <p
        data-testid="download-comparison-status"
        style={{ margin: "0.2rem 0", fontSize: "0.85rem" }}
      >
        Comparison:{" "}
        <strong>{comparison.equal ? "equal" : "different"}</strong>
        {currentIsDraft ? " (current planner plan is an unfinished draft)" : ""}
      </p>
      {comparison.equal ? (
        <p
          data-testid="download-comparison-equal"
          style={{ margin: "0.2rem 0", fontSize: "0.8rem", color: "#98c379" }}
        >
          No differences between the downloaded snapshot and the current
          planner Mission JSON v1.
        </p>
      ) : (
        <ul
          className="validation-list"
          data-testid="download-comparison-differences"
        >
          {comparison.differences.map((difference, index) => (
            <li key={`${difference.path}:${difference.kind}:${index}`}>
              <strong>{difference.kind}</strong> {difference.path}:{" "}
              {difference.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MissionDownloadComparison({
  currentMission,
  currentIsDraft = false,
}: MissionDownloadComparisonProps) {
  const [result, setResult] = useState<MissionDownloadResult | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const readIdRef = useRef(0);

  const handleFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) {
      return;
    }
    const readId = readIdRef.current + 1;
    readIdRef.current = readId;
    setFileError(null);
    setResult(null);

    let text: string;
    try {
      text = await readFileText(file);
    } catch (error) {
      if (readId !== readIdRef.current) {
        return;
      }
      setResult(null);
      setFileError(
        `Could not read file: ${error instanceof Error ? error.message : String(error)} — current plan unchanged.`,
      );
      return;
    }
    if (readId !== readIdRef.current) {
      return;
    }
    setResult(parseMissionDownloadJson(text));
  };

  const comparison = useMemo<MissionComparison | null>(() => {
    if (result === null || !result.ok) {
      return null;
    }
    return compareMissionSnapshots(currentMission, result.snapshot);
  }, [currentMission, result]);

  const normalWaypointCount = currentMission.items.filter(
    (item) => item.type === "waypoint",
  ).length;

  return (
    <div className="panel" data-testid="mission-download-review">
      <h2>Review downloaded mission / 审阅已下载任务</h2>
      <p style={{ margin: "0 0 0.3rem", fontSize: "0.8rem", color: "#9aa4b2" }}>
        Read a saved <code>mavctl mission download --json</code> response
        without replacing the current plan.
      </p>
      <p style={{ margin: "0 0 0.4rem", fontSize: "0.8rem", color: "#9aa4b2" }}>
        读取保存的 <code>mavctl mission download --json</code> 输出，不会替换当前规划。
      </p>
      <p
        data-testid="download-review-readonly-note"
        style={{ margin: "0 0 0.4rem", fontSize: "0.8rem", color: "#e5c07b" }}
      >
        Read-only review: the downloaded mission is never imported, applied,
        uploaded or sent to the Local Host.
      </p>
      <label style={{ display: "block", margin: "0.4rem 0" }}>
        Choose downloaded mission JSON file
        <input
          type="file"
          accept="application/json,.json"
          aria-label="review downloaded mission json file"
          data-testid="download-review-file-input"
          onChange={(event) => void handleFileChange(event)}
        />
      </label>
      <p
        data-testid="download-review-current-plan"
        style={{ margin: "0.2rem 0", fontSize: "0.8rem", color: "#9aa4b2" }}
      >
        Current planner plan: {currentMission.items.length} item(s) (
        {normalWaypointCount} normal waypoint(s)).
      </p>
      {currentIsDraft && (
        <p
          className="validation-list"
          data-testid="download-review-current-draft"
          style={{ color: "#e5c07b", margin: "0.2rem 0" }}
        >
          Current plan is an unfinished draft with no normal waypoints (takeoff
          + rtl only). This is not an empty remote mission.
        </p>
      )}
      {fileError !== null && (
        <p
          className="validation-list"
          data-testid="download-review-file-error"
          style={{ margin: "0.3rem 0" }}
        >
          {fileError}
        </p>
      )}

      {result !== null && result.ok && result.kind === "mission" && (
        <>
          <DownloadSnapshotView snapshot={result.snapshot} />
          {comparison !== null && (
            <ComparisonView
              comparison={comparison}
              currentIsDraft={currentIsDraft}
            />
          )}
        </>
      )}

      {result !== null && result.ok && result.kind === "empty" && (
        <>
          <p
            data-testid="download-review-empty"
            style={{ margin: "0.4rem 0", fontSize: "0.85rem", color: "#e5c07b" }}
          >
            Remote mission is empty (0 items). This is a successful empty
            download, not an error.
          </p>
          {comparison !== null && (
            <ComparisonView
              comparison={comparison}
              currentIsDraft={currentIsDraft}
            />
          )}
        </>
      )}

      {result !== null && !result.ok && result.kind === "mavctl_error" && (
        <div
          data-testid="download-review-mavctl-error"
          style={{ marginTop: "0.4rem" }}
        >
          <p style={{ margin: "0.2rem 0", fontSize: "0.85rem" }}>
            <strong>mavctl error</strong>
          </p>
          <p
            data-testid="download-error-code"
            style={{ margin: "0.2rem 0", fontSize: "0.85rem" }}
          >
            code: {String(result.error.code)}
          </p>
          <p
            data-testid="download-error-message"
            style={{ margin: "0.2rem 0", fontSize: "0.85rem" }}
          >
            message: {result.error.message}
          </p>
          <p
            data-testid="download-error-reason"
            style={{ margin: "0.2rem 0", fontSize: "0.85rem" }}
          >
            reason: {result.error.reason ?? "n/a"}
          </p>
          <p
            data-testid="download-error-hint"
            style={{ margin: "0.2rem 0", fontSize: "0.85rem", color: "#9aa4b2" }}
          >
            hint: {result.error.hint ?? "n/a"}
          </p>
          <p style={{ margin: "0.2rem 0", fontSize: "0.8rem", color: "#9aa4b2" }}>
            Current planner plan was not changed.
          </p>
        </div>
      )}

      {result !== null && !result.ok && result.kind === "invalid" && (
        <div
          data-testid="download-review-invalid"
          style={{ marginTop: "0.4rem" }}
        >
          <p
            className="validation-list"
            style={{ margin: "0.2rem 0" }}
          >
            Invalid downloaded mission / error payload — current plan unchanged.
          </p>
          <ul
            className="validation-list"
            data-testid="download-review-issues"
          >
            {result.issues.map((issue, index) => (
              <li key={`${issue.path}:${issue.message}:${index}`}>
                {issue.path}: {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
