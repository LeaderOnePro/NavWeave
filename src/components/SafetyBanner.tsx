/**
 * Always-visible safety banner. NavWeave v0 is a planning POC: it never
 * executes flight commands. In Local Dry-Run Mode the banner states the
 * exact allowlist and that nothing is uploaded.
 */
import type { BridgeMode } from "../bridge/types";

export interface SafetyBannerProps {
  mode: BridgeMode;
}

export function SafetyBanner({ mode }: SafetyBannerProps) {
  if (mode === "local") {
    return (
      <div className="safety-banner" role="note" data-testid="safety-banner">
        <strong>Local Dry-Run Mode:</strong> Only{" "}
        <code>mavctl mission upload --confirm --dry-run --json</code> is
        permitted. No mission is uploaded. No vehicle state is changed.
      </div>
    );
  }

  return (
    <div className="safety-banner" role="note" data-testid="safety-banner">
      <strong>Mock / SITL planning only.</strong> NavWeave does not execute
      flight commands. It plans missions, exports Mission JSON v1, and can run
      mavctl dry-run validation. Execution always belongs to mavctl.
    </div>
  );
}
