import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/app/App";

function getCanvas(): SVGSVGElement {
  const el = screen.getByTestId("mission-map-canvas");
  if (!(el instanceof SVGSVGElement)) throw new Error("canvas svg missing");
  return el;
}

function clickCanvas(times: number, offset = 0): void {
  const canvas = getCanvas();
  for (let i = 0; i < times; i += 1) {
    fireEvent.click(canvas, {
      clientX: 20 + ((i + offset) % 20) * 22,
      clientY: 20 + (Math.floor((i + offset) / 20) % 20) * 22,
    });
  }
}

function previewMission(): {
  version: number;
  items: Array<Record<string, unknown>>;
} {
  const text = screen.getByTestId("json-preview").textContent ?? "";
  return JSON.parse(text) as {
    version: number;
    items: Array<Record<string, unknown>>;
  };
}

async function importJson(body: unknown): Promise<void> {
  const input = screen.getByLabelText("import mission json file");
  if (!(input instanceof HTMLInputElement)) throw new Error("import input missing");
  const file = new File([JSON.stringify(body)], "mission.json", {
    type: "application/json",
  });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("offline planner route & RTL canvas policy", () => {
  it("draws no route for 0 waypoints (no home→home segment)", () => {
    render(<App />);
    expect(screen.queryByTestId("route-outbound")).toBeNull();
    expect(screen.queryByTestId("route-rtl-return")).toBeNull();
    expect(getCanvas().querySelectorAll("polyline")).toHaveLength(0);
  });

  it("draws home → waypoints solid and last waypoint → home dashed for 1 waypoint", () => {
    render(<App />);
    clickCanvas(1, 5);
    const outbound = screen.getByTestId("route-outbound");
    const rtl = screen.getByTestId("route-rtl-return");
    expect(outbound.getAttribute("stroke-dasharray")).toBeNull();
    expect(rtl.getAttribute("stroke-dasharray")).not.toBeNull();

    const home = screen.getByTestId("home-marker");
    const homePoints = (home.getAttribute("points") ?? "").split(" ")[0];
    if (!homePoints) throw new Error("home points missing");
    const [hx, hy] = homePoints.split(",");
    const tipY = Number(hy) + 8;
    const returnEndX = Number(rtl.getAttribute("x2"));
    const returnEndY = Number(rtl.getAttribute("y2"));
    expect(returnEndX).toBeCloseTo(Number(hx), 3);
    expect(returnEndY).toBeCloseTo(tipY, 3);
  });

  it("connects multiple waypoints in order and returns to home with a dashed leg", () => {
    render(<App />);
    clickCanvas(3, 2);
    const outbound = screen.getByTestId("route-outbound");
    const points = (outbound.getAttribute("points") ?? "").split(" ");
    expect(points).toHaveLength(4); // home + 3 waypoints
    const rtl = screen.getByTestId("route-rtl-return");
    expect(rtl.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(rtl.getAttribute("x1")).toBe(points[3]?.split(",")[0] ?? "");
    expect(rtl.getAttribute("y1")).toBe(points[3]?.split(",")[1] ?? "");
  });

  it("supports center and fit controls without adding waypoints", () => {
    render(<App />);
    fireEvent.click(screen.getByTestId("map-fit-button"));
    expect(screen.queryByTestId("route-outbound")).toBeNull();
    clickCanvas(1, 1);
    const beforePoints = screen.getByTestId("route-outbound").getAttribute("points");
    fireEvent.click(screen.getByTestId("map-fit-button"));
    fireEvent.click(screen.getByTestId("map-center-button"));
    expect(previewMission().items).toHaveLength(3);
    // Center restores home-centered window where home is at canvas center.
    const home = screen.getByTestId("home-marker").getAttribute("points") ?? "";
    expect(home.startsWith("240,232")).toBe(true);
    expect(beforePoints).not.toBeNull();
  });

  it("shows cursor and selected waypoint coordinate readouts", () => {
    render(<App />);
    fireEvent.mouseMove(getCanvas(), { clientX: 100, clientY: 150 });
    expect(screen.getByTestId("map-coordinates").textContent).toMatch(/-?\d+\.\d{6}, -?\d+\.\d{6}/);
    clickCanvas(1, 3);
    fireEvent.click(screen.getByTestId("waypoint-marker-1"));
    expect(screen.getByTestId("selected-waypoint-coordinates").textContent).toContain("selected:");
  });
});

describe("waypoint limit 98 / 99", () => {
  it("allows 98 normal waypoints (100 items) and explicitly rejects the 99th", () => {
    render(<App />);
    clickCanvas(98);
    expect(previewMission().items).toHaveLength(100);
    expect(screen.getByTestId("waypoint-count").textContent).toContain("98 / 98");

    clickCanvas(1, 50);
    expect(previewMission().items).toHaveLength(100);
    expect(screen.getByTestId("planner-error").textContent).toContain("99");
    expect(screen.getByTestId("planner-error").textContent).toContain("98");
  });

  it("rejects importing a mission with 99 normal waypoints and keeps the current plan", async () => {
    render(<App />);
    clickCanvas(1, 1);
    const before = previewMission();
    const items = [
      { type: "takeoff", altitude_m: 15 },
      ...Array.from({ length: 99 }, (_, i) => ({
        type: "waypoint",
        lat_deg: -35.36 + i * 0.0001,
        lon_deg: 149.16 + i * 0.0001,
        altitude_m: 15,
      })),
      { type: "rtl" },
    ];
    // 101 items also fails schema max-100; test with 99 waypoints plus only
    // takeoff (100 items, no terminal rtl) to isolate the waypoint cap path.
    await importJson({ version: 1, items: items.slice(0, 100) });
    await waitFor(() => {
      expect(screen.getByTestId("import-error").textContent).toContain("rejected:");
    });
    expect(previewMission()).toEqual(before);
  });
});

describe("zero-waypoint draft dry-run / export policy", () => {
  it("disables dry-run with an explanation for 0 waypoints in mock and local modes", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (raw.includes("/api/health")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ mode: "local-host-dry-run", host: "127.0.0.1", dryRunOnly: true, mavctlAvailable: true, mavctlPath: null }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          status: {
            connected: true,
            armed: false,
            flight_mode: "GUIDED",
            gps: { fix_type: 6, fix_label: "rtk_fixed" },
            home_position: null,
            position: null,
            health: { estimator: { status: "observed", age_s: 0.4 } },
          },
          telemetry: { position: null },
          result: { ok: true, exit_code: 0, reason: null, message: "pass", hint: null, checks: [] },
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    const button = screen.getByTestId("run-dry-run-button") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByTestId("dry-run-disabled-reason").textContent).toContain("zero-waypoint");
    fireEvent.click(button);
    expect(screen.queryByTestId("dry-run-result")).toBeNull();

    fireEvent.change(screen.getByLabelText("bridge mode"), { target: { value: "local" } });
    await waitFor(() => {
      expect(screen.getByTestId("local-host-health")).not.toBeNull();
    });
    expect(button.disabled).toBe(true);
    const dryRunCalls = fetchMock.mock.calls.filter((c) =>
      String(c[0]).includes("/api/mavctl/mission/dry-run"),
    );
    expect(dryRunCalls).toHaveLength(0);

    // Adding a waypoint enables dry-run again.
    clickCanvas(1, 2);
    expect(button.disabled).toBe(false);
    expect(screen.queryByTestId("dry-run-disabled-reason")).toBeNull();

    // Deleting all waypoints returns to disabled draft state.
    fireEvent.click(document.querySelector('[aria-label="delete waypoint 2"]') as HTMLButtonElement);
    expect(button.disabled).toBe(true);
  });

  it("allows exporting a zero-waypoint JSON draft and explains why", () => {
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const createUrl = vi.fn(() => "blob:mock-url");
    const revokeUrl = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL: createUrl, revokeObjectURL: revokeUrl });

    render(<App />);
    const exportButton = screen.getByTestId("export-button") as HTMLButtonElement;
    expect(exportButton.disabled).toBe(false);
    expect(screen.getByTestId("export-draft-note").textContent).toContain("0 normal waypoints");
    expect(previewMission().items.map((i) => i.type)).toEqual(["takeoff", "rtl"]);

    fireEvent.click(exportButton);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(createUrl).toHaveBeenCalledTimes(1);
  });
});

describe("field editing, global altitude sync, and input guards", () => {
  it("syncs global altitude to takeoff and all waypoints without changing rtl", () => {
    render(<App />);
    clickCanvas(2, 1);
    fireEvent.change(screen.getByLabelText("waypoint 2 altitude"), { target: { value: "18" } });
    fireEvent.change(screen.getByLabelText("waypoint 3 altitude"), { target: { value: "21" } });
    fireEvent.change(screen.getByLabelText("global altitude"), { target: { value: "25" } });
    const mission = previewMission();
    expect(mission.items.map((i) => i.type)).toEqual(["takeoff", "waypoint", "waypoint", "rtl"]);
    expect(mission.items[0]?.["altitude_m"]).toBe(25);
    expect(mission.items[1]?.["altitude_m"]).toBe(25);
    expect(mission.items[2]?.["altitude_m"]).toBe(25);
    expect(mission.items[3]).toEqual({ type: "rtl" });
    expect(document.querySelector('[data-testid="auto-row-takeoff"]')?.textContent).toContain("25 m");
  });

  it("keeps invalid waypoint alt edit rejected immediately and shows planner error", () => {
    render(<App />);
    clickCanvas(1, 4);
    const altInput = screen.getByLabelText("waypoint 2 altitude") as HTMLInputElement;

    fireEvent.change(altInput, { target: { value: "0" } });
    expect(altInput.value).toBe("10");
    expect(screen.getByTestId("planner-error").textContent).toContain("altitude");

    fireEvent.change(altInput, { target: { value: "-5" } });
    expect(altInput.value).toBe("10");

    fireEvent.change(altInput, { target: { value: "18" } });
    expect(previewMission().items[1]?.["altitude_m"]).toBe(18);
  });

  it("allows per-character draft editing for lat/lon/hold/radius without coercing empty or intermediate text to 0", () => {
    render(<App />);
    clickCanvas(1, 4);

    const holdInput = screen.getByLabelText("waypoint 2 hold seconds") as HTMLInputElement;
    const radiusInput = screen.getByLabelText("waypoint 2 acceptance radius") as HTMLInputElement;
    const latInput = screen.getByLabelText("waypoint 2 latitude") as HTMLInputElement;
    const lonInput = screen.getByLabelText("waypoint 2 longitude") as HTMLInputElement;

    // Seed non-zero hold / radius first so "not coerced to 0" is observable.
    fireEvent.change(holdInput, { target: { value: "5" } });
    fireEvent.change(radiusInput, { target: { value: "2.5" } });
    expect(previewMission().items[1]?.["hold_s"]).toBe(5);
    expect(previewMission().items[1]?.["accept_radius_m"]).toBe(2.5);

    // Clearing hold/radius keeps the draft empty on screen and does NOT write 0.
    fireEvent.change(holdInput, { target: { value: "" } });
    expect(holdInput.value).toBe("");
    expect(previewMission().items[1]?.["hold_s"]).toBe(5);

    fireEvent.change(radiusInput, { target: { value: "" } });
    expect(radiusInput.value).toBe("");
    expect(previewMission().items[1]?.["accept_radius_m"]).toBe(2.5);

    // Intermediate fragments that cannot be complete numbers do not commit either.
    for (const fragment of [".", "-", "+", "1e", "1e-"]) {
      fireEvent.change(holdInput, { target: { value: fragment } });
      expect(holdInput.value).toBe(fragment);
      expect(previewMission().items[1]?.["hold_s"]).toBe(5);
    }
    fireEvent.change(radiusInput, { target: { value: "-" } });
    expect(radiusInput.value).toBe("-");
    expect(previewMission().items[1]?.["accept_radius_m"]).toBe(2.5);

    // Blur discards uncommitted drafts and restores the last valid values.
    fireEvent.blur(holdInput);
    fireEvent.blur(radiusInput);
    expect(holdInput.value).toBe("5");
    expect(radiusInput.value).toBe("2.5");

    // Negative coordinates can be typed character by character from "".
    const originalLat = previewMission().items[1]?.["lat_deg"];
    const originalLon = previewMission().items[1]?.["lon_deg"];
    if (originalLat === undefined || originalLon === undefined) {
      throw new Error("waypoint coordinates missing");
    }
    const latSequence = ["", "-", "-3", "-35", "-35.", "-35.3", "-35.36", "-35.363262"];
    for (const fragment of latSequence) {
      fireEvent.change(latInput, { target: { value: fragment } });
      expect(latInput.value).toBe(fragment);
      if (fragment === "" || fragment === "-") {
        expect(previewMission().items[1]?.["lat_deg"]).toBe(originalLat);
        expect(previewMission().items[1]?.["lat_deg"]).not.toBe(0);
      }
    }
    // Once complete, the final negative latitude is committed into JSON.
    expect(previewMission().items[1]?.["lat_deg"]).toBeCloseTo(-35.363262, 9);
    expect(previewMission().items[1]?.["lat_deg"]).not.toBe(originalLat);

    const lonSequence = ["", "-", "-7", "-70", "-70.", "-70.1", "-70.123456"];
    for (const fragment of lonSequence) {
      fireEvent.change(lonInput, { target: { value: fragment } });
      expect(lonInput.value).toBe(fragment);
      if (fragment === "" || fragment === "-") {
        expect(previewMission().items[1]?.["lon_deg"]).toBe(originalLon);
        expect(previewMission().items[1]?.["lon_deg"]).not.toBe(0);
      }
    }
    expect(previewMission().items[1]?.["lon_deg"]).toBeCloseTo(-70.123456, 9);

    // Finish the interrupted hold / radius drafts with complete valid values.
    fireEvent.change(holdInput, { target: { value: "2.5" } });
    fireEvent.change(radiusInput, { target: { value: "1.25" } });
    expect(previewMission().items[1]?.["hold_s"]).toBe(2.5);
    expect(previewMission().items[1]?.["accept_radius_m"]).toBe(1.25);
  });

  it("still rejects final invalid lat/lon/hold/radius values via guards and restores last valid value on blur", () => {
    render(<App />);
    clickCanvas(1, 4);

    const latInput = screen.getByLabelText("waypoint 2 latitude") as HTMLInputElement;
    const lonInput = screen.getByLabelText("waypoint 2 longitude") as HTMLInputElement;
    const holdInput = screen.getByLabelText("waypoint 2 hold seconds") as HTMLInputElement;
    const radiusInput = screen.getByLabelText("waypoint 2 acceptance radius") as HTMLInputElement;

    fireEvent.change(holdInput, { target: { value: "4" } });
    fireEvent.change(radiusInput, { target: { value: "3" } });
    const before = previewMission().items[1];
    if (!before) throw new Error("waypoint missing");

    // Out-of-range latitude: draft stays editable while typing, planner value
    // unchanged, guard surfaces error, blur restores last valid latitude.
    fireEvent.change(latInput, { target: { value: "95" } });
    expect(latInput.value).toBe("95");
    expect(previewMission().items[1]?.["lat_deg"]).toBe(before["lat_deg"]);
    expect(screen.getByTestId("planner-error").textContent).toContain("latitude");
    fireEvent.blur(latInput);
    expect(latInput.value).toBe(String(before["lat_deg"]));

    // Out-of-range longitude.
    fireEvent.change(lonInput, { target: { value: "-181" } });
    expect(lonInput.value).toBe("-181");
    expect(previewMission().items[1]?.["lon_deg"]).toBe(before["lon_deg"]);
    fireEvent.blur(lonInput);
    expect(lonInput.value).toBe(String(before["lon_deg"]));

    // Negative hold rejected by guard; negative draft never committed.
    fireEvent.change(holdInput, { target: { value: "-2" } });
    expect(holdInput.value).toBe("-2");
    expect(previewMission().items[1]?.["hold_s"]).toBe(4);
    expect(screen.getByTestId("planner-error").textContent).toContain("hold seconds");
    fireEvent.blur(holdInput);
    expect(holdInput.value).toBe("4");

    // Negative radius rejected by guard.
    fireEvent.change(radiusInput, { target: { value: "-1" } });
    expect(radiusInput.value).toBe("-1");
    expect(previewMission().items[1]?.["accept_radius_m"]).toBe(3);
    expect(screen.getByTestId("planner-error").textContent).toContain("acceptance radius");
    fireEvent.blur(radiusInput);
    expect(radiusInput.value).toBe("3");

    // Non-finite / garbage text is never committed and recovers on blur.
    fireEvent.change(holdInput, { target: { value: "abc" } });
    expect(holdInput.value).toBe("abc");
    expect(previewMission().items[1]?.["hold_s"]).toBe(4);
    fireEvent.blur(holdInput);
    expect(holdInput.value).toBe("4");

    fireEvent.change(radiusInput, { target: { value: "" } });
    expect(radiusInput.value).toBe("");
    expect(previewMission().items[1]?.["accept_radius_m"]).toBe(3);
    fireEvent.blur(radiusInput);
    expect(radiusInput.value).toBe("3");
  });

  it("imports valid takeoff → waypoints → rtl and reorders them", async () => {
    render(<App />);
    await importJson({
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 12 },
        { type: "waypoint", lat_deg: -35.35, lon_deg: 149.16, altitude_m: 12, hold_s: 2, accept_radius_m: 1 },
        { type: "waypoint", lat_deg: -35.34, lon_deg: 149.17, altitude_m: 12 },
        { type: "rtl" },
      ],
    });
    await waitFor(() => {
      expect(previewMission().items).toHaveLength(4);
    });
    expect((screen.getByLabelText("waypoint 2 hold seconds") as HTMLInputElement).value).toBe("2");
    const beforeFirstLon = previewMission().items[1]?.["lon_deg"];
    fireEvent.click(document.querySelector('[aria-label="move waypoint 3 up"]') as HTMLButtonElement);
    expect(previewMission().items[1]?.["lon_deg"]).not.toBe(beforeFirstLon);
  });

  it("rejects unrepresentable imports (`land`, missing rtl) with error and keeps current plan and home", async () => {
    render(<App />);
    clickCanvas(2, 7);
    const before = previewMission();

    await importJson({
      version: 1,
      items: [
        { type: "takeoff", altitude_m: 8 },
        { type: "waypoint", lat_deg: -35.3, lon_deg: 149.1, altitude_m: 8 },
        { type: "land", lat_deg: -35.31, lon_deg: 149.11, altitude_m: 2 },
      ],
    });
    await waitFor(() => {
      expect(screen.getByTestId("import-error").textContent).toContain("land");
    });
    expect(screen.getByTestId("import-error").textContent).toContain("current plan kept");
    expect(previewMission()).toEqual(before);

    // Invalid JSON and schema-invalid documents also leave the plan intact.
    const input = screen.getByLabelText("import mission json file") as HTMLInputElement;
    Object.defineProperty(input, "files", {
      value: [new File(["{broken"], "bad.json", { type: "application/json" })],
      configurable: true,
    });
    fireEvent.change(input);
    await waitFor(() => {
      expect(screen.getByTestId("import-error").textContent).toContain("invalid JSON");
      expect(screen.getByTestId("import-error").textContent).toContain("current plan kept");
    });
    expect(previewMission()).toEqual(before);
  });

  it("shows a controlled file-read error and keeps the current plan", async () => {
    render(<App />);
    clickCanvas(2, 6);
    const before = previewMission();
    const input = screen.getByLabelText("import mission json file") as HTMLInputElement;
    const unreadable = new File(["{}"], "unreadable.json", { type: "application/json" });
    Object.defineProperty(unreadable, "text", {
      value: () => Promise.reject(new Error("read failed")),
    });
    Object.defineProperty(input, "files", {
      value: [unreadable],
      configurable: true,
    });
    fireEvent.change(input);

    await waitFor(() => {
      expect(screen.getByTestId("import-error").textContent).toContain("could not read file");
      expect(screen.getByTestId("import-error").textContent).toContain("current plan kept");
    });
    expect(previewMission()).toEqual(before);
  });
});
