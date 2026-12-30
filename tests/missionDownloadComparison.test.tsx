import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MissionDownloadComparison } from "../src/components/MissionDownloadComparison";
import type { MissionV1 } from "../src/mission/types";

const CURRENT_MISSION: MissionV1 = {
  version: 1,
  items: [
    { type: "takeoff", altitude_m: 10 },
    {
      type: "waypoint",
      lat_deg: -35.363262,
      lon_deg: 149.165237,
      altitude_m: 10,
      hold_s: 0,
      accept_radius_m: 0,
    },
    { type: "rtl" },
  ],
};

const DRAFT_MISSION: MissionV1 = {
  version: 1,
  items: [
    { type: "takeoff", altitude_m: 10 },
    { type: "rtl" },
  ],
};

function selectDownloadFile(
  json: string,
  options: {
    readonly name?: string;
    readonly readError?: string;
    readonly readText?: () => Promise<string>;
  } = {},
): void {
  const input = screen.getByLabelText("review downloaded mission json file");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("review downloaded mission file input missing");
  }
  const file = new File([json], options.name ?? "downloaded-mission.json", {
    type: "application/json",
  });
  const readError = options.readError;
  if (readError !== undefined) {
    Object.defineProperty(file, "text", {
      configurable: true,
      value: () => Promise.reject(new Error(readError)),
    });
  }
  const readText = options.readText;
  if (readText !== undefined) {
    Object.defineProperty(file, "text", {
      configurable: true,
      value: readText,
    });
  }
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [file],
  });
  fireEvent.change(input);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("MissionDownloadComparison — client-only read-only review", () => {
  it("shows the canonical snapshot and equal comparison without fetch or planner actions", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MissionDownloadComparison currentMission={CURRENT_MISSION} />,
    );
    selectDownloadFile(JSON.stringify(CURRENT_MISSION));

    await waitFor(() => {
      expect(screen.getByTestId("download-snapshot")).toBeInTheDocument();
    });
    expect(
      screen.getByTestId("download-snapshot-summary").textContent,
    ).toContain("version 1");
    expect(
      screen.getByTestId("download-snapshot-summary").textContent,
    ).toContain("3 item(s)");
    expect(
      screen.getByTestId("download-snapshot-summary").textContent,
    ).toContain("takeoff → waypoint → rtl");
    expect(
      screen.getByTestId("download-comparison-status").textContent,
    ).toContain("equal");
    expect(screen.queryByTestId("download-comparison-differences")).toBeNull();
    expect(
      screen.getByTestId("download-review-readonly-note").textContent,
    ).toContain("never imported");
    expect(
      screen.getByTestId("mission-download-review").querySelectorAll("button"),
    ).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("clears the previous snapshot while a new file is still being read", async () => {
    render(
      <MissionDownloadComparison currentMission={CURRENT_MISSION} />,
    );
    selectDownloadFile(JSON.stringify(CURRENT_MISSION));

    await waitFor(() => {
      expect(screen.getByTestId("download-snapshot")).toBeInTheDocument();
    });
    expect(screen.getByTestId("download-comparison")).toBeInTheDocument();

    let resolveRead!: (text: string) => void;
    const pendingRead = new Promise<string>((resolve) => {
      resolveRead = resolve;
    });
    const nextMission: MissionV1 = {
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 20 },
        {
          type: "waypoint",
          lat_deg: -35.4,
          lon_deg: 149.2,
          altitude_m: 20,
          hold_s: 0,
          accept_radius_m: 0,
        },
        { type: "rtl" },
      ],
    };

    selectDownloadFile(JSON.stringify(nextMission), {
      readText: () => pendingRead,
    });

    expect(screen.queryByTestId("download-snapshot")).toBeNull();
    expect(screen.queryByTestId("download-comparison")).toBeNull();

    resolveRead(JSON.stringify(nextMission));
    await waitFor(() => {
      expect(
        screen.getByTestId("download-snapshot-summary").textContent,
      ).toContain("takeoff → waypoint → rtl");
    });
    expect(screen.getByTestId("download-item-0").textContent).toContain(
      "altitude_m=20 m",
    );
  });

  it("displays canonical defaults for omitted optional fields", async () => {
    render(
      <MissionDownloadComparison currentMission={CURRENT_MISSION} />,
    );
    selectDownloadFile(
      JSON.stringify({
        version: 1,
        items: [
          { type: "takeoff", altitude_m: 10 },
          {
            type: "waypoint",
            lat_deg: -35.363262,
            lon_deg: 149.165237,
            altitude_m: 10,
          },
          { type: "rtl" },
        ],
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("download-item-1")).toBeInTheDocument();
    });
    const waypointText = screen.getByTestId("download-item-1").textContent ?? "";
    expect(waypointText).toContain("hold_s=0");
    expect(waypointText).toContain("accept_radius_m=0");
  });

  it("shows readable field differences against the current planner mission", async () => {
    render(
      <MissionDownloadComparison currentMission={CURRENT_MISSION} />,
    );
    selectDownloadFile(
      JSON.stringify({
        version: 1,
        items: [
          { type: "takeoff", altitude_m: 10 },
          {
            type: "waypoint",
            lat_deg: -35.4,
            lon_deg: 149.2,
            altitude_m: 25,
            hold_s: 5,
            accept_radius_m: 2,
          },
          { type: "rtl" },
        ],
      }),
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("download-comparison-status").textContent,
      ).toContain("different");
    });
    const diffText =
      screen.getByTestId("download-comparison-differences").textContent ?? "";
    expect(diffText).toContain("$.items[1].lat_deg");
    expect(diffText).toContain("$.items[1].altitude_m");
    expect(diffText).toContain("$.items[1].hold_s");
  });

  it("shows downloaded land items as read-only and never converts them to waypoints", async () => {
    render(
      <MissionDownloadComparison currentMission={CURRENT_MISSION} />,
    );
    selectDownloadFile(
      JSON.stringify({
        version: 1,
        items: [
          { type: "takeoff", altitude_m: 10 },
          {
            type: "waypoint",
            lat_deg: -35.363262,
            lon_deg: 149.165237,
            altitude_m: 10,
          },
          {
            type: "land",
            lat_deg: -35.3,
            lon_deg: 149.1,
            altitude_m: 2,
            abort_alt_m: 15,
          },
        ],
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("download-snapshot")).toBeInTheDocument();
    });
    const snapshotText = screen.getByTestId("download-snapshot").textContent ?? "";
    expect(snapshotText).toContain("land");
    expect(snapshotText).toContain("read-only");
    expect(snapshotText).toContain("cannot be applied");
    expect(screen.getByTestId("download-item-2").textContent).toContain("land");
    expect(screen.getByTestId("download-item-2").textContent).not.toContain(
      "waypoint",
    );
    const diffText =
      screen.getByTestId("download-comparison-differences").textContent ?? "";
    expect(diffText).toContain("land");
    expect(diffText).toContain("read-only");
  });

  it("shows an empty remote mission separately from the current zero-waypoint draft", async () => {
    render(
      <MissionDownloadComparison
        currentMission={DRAFT_MISSION}
        currentIsDraft
      />,
    );
    expect(
      screen.getByTestId("download-review-current-draft").textContent,
    ).toContain(
      "Current plan is an unfinished draft with no normal waypoints",
    );

    selectDownloadFile(JSON.stringify({ version: 1, items: [] }));

    await waitFor(() => {
      expect(screen.getByTestId("download-review-empty")).toBeInTheDocument();
    });
    expect(
      screen.getByTestId("download-review-empty").textContent,
    ).toContain("Remote mission is empty (0 items)");
    expect(
      screen.getByTestId("download-comparison-status").textContent,
    ).toContain("different");
    expect(
      screen.getByTestId("download-comparison-status").textContent,
    ).toContain("unfinished draft");
    expect(
      screen.getByTestId("download-comparison-differences").textContent,
    ).toContain("item count differs");
    expect(screen.queryByTestId("download-snapshot")).toBeNull();
    expect(screen.queryByTestId("download-review-invalid")).toBeNull();
  });

  it("shows structured mavctl error code/reason/message/hint without a snapshot", async () => {
    render(
      <MissionDownloadComparison currentMission={CURRENT_MISSION} />,
    );
    selectDownloadFile(
      JSON.stringify({
        error: {
          code: 4,
          message: "vehicle not connected",
          detail: {
            reason: "not_connected",
            hint: "connect to the vehicle or SITL first",
          },
        },
      }),
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("download-review-mavctl-error"),
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId("download-error-code").textContent).toContain("4");
    expect(screen.getByTestId("download-error-message").textContent).toContain(
      "vehicle not connected",
    );
    expect(screen.getByTestId("download-error-reason").textContent).toContain(
      "not_connected",
    );
    expect(screen.getByTestId("download-error-hint").textContent).toContain(
      "connect to the vehicle or SITL first",
    );
    expect(screen.queryByTestId("download-snapshot")).toBeNull();
    expect(screen.queryByTestId("download-comparison")).toBeNull();
  });

  it("shows controlled invalid issues for malformed JSON and malformed error envelopes", async () => {
    render(
      <MissionDownloadComparison currentMission={CURRENT_MISSION} />,
    );
    selectDownloadFile("{not json");
    await waitFor(() => {
      expect(screen.getByTestId("download-review-invalid")).toBeInTheDocument();
    });
    expect(
      screen.getByTestId("download-review-issues").textContent,
    ).toContain("invalid JSON");
    expect(screen.queryByTestId("download-snapshot")).toBeNull();

    selectDownloadFile(JSON.stringify({ error: { code: 5 } }));
    await waitFor(() => {
      expect(
        screen.getByTestId("download-review-issues").textContent,
      ).toContain("malformed error envelope");
    });
    expect(screen.queryByTestId("download-snapshot")).toBeNull();
    expect(screen.queryByTestId("download-comparison")).toBeNull();
  });

  it("shows a controlled error when the selected file cannot be read", async () => {
    render(
      <MissionDownloadComparison currentMission={CURRENT_MISSION} />,
    );
    selectDownloadFile("{}", { readError: "permission denied" });

    await waitFor(() => {
      expect(
        screen.getByTestId("download-review-file-error"),
      ).toBeInTheDocument();
    });
    const errorText =
      screen.getByTestId("download-review-file-error").textContent ?? "";
    expect(errorText).toContain("Could not read file: permission denied");
    expect(errorText).toContain("current plan unchanged");
    expect(screen.queryByTestId("download-snapshot")).toBeNull();
  });
});
