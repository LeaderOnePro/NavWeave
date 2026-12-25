import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "../src/app/App";

interface PreviewItem {
  type: string;
  altitude_m?: number;
  lat_deg?: number;
  lon_deg?: number;
  hold_s?: number;
  accept_radius_m?: number;
}

interface PreviewMission {
  version: number;
  items: PreviewItem[];
}

function getSvg(): SVGSVGElement {
  const svg = document.querySelector('[data-testid="mission-map-canvas"]');
  if (!(svg instanceof SVGSVGElement)) {
    throw new Error("mission map canvas missing");
  }
  return svg;
}

function clickCanvasAdd(times: number): void {
  const svg = getSvg();
  for (let index = 0; index < times; index += 1) {
    fireEvent.click(svg, {
      clientX: 120 + index * 70,
      clientY: 140 + index * 50,
    });
  }
}

function previewText(): string {
  return (
    document.querySelector('[data-testid="json-preview"]')?.textContent ?? ""
  );
}

function parsePreview(): PreviewMission {
  return JSON.parse(previewText()) as PreviewMission;
}

function numberInput(label: string): HTMLInputElement {
  const input = document.querySelector(`[aria-label="${label}"]`);
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`input ${label} missing`);
  }
  return input;
}

async function importMissionFile(contents: string, name = "mission.json") {
  const input = document.querySelector('[aria-label="import mission json file"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("import input missing");
  }
  const file = new File([contents], name, { type: "application/json" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
  await waitFor(() => {
    expect(
      document.querySelector('[data-testid="import-error"]') ??
        document.querySelector('[data-testid="json-preview"]'),
    ).not.toBeNull();
  });
}

describe("spatial planner interactions", () => {
  it("adds a waypoint before rtl with takeoff scaffold and a stable UUID", () => {
    render(<App />);
    clickCanvasAdd(1);

    const mission = parsePreview();
    expect(mission.items.map((item) => item.type)).toEqual([
      "takeoff",
      "waypoint",
      "rtl",
    ]);
    const takeoff = mission.items[0];
    const waypoint = mission.items[1];
    expect(takeoff?.altitude_m).toBe(10);
    expect(waypoint?.altitude_m).toBe(10);
    expect(waypoint?.hold_s).toBe(0);
    expect(waypoint?.accept_radius_m).toBe(0);

    const marker = document.querySelector('[data-testid="waypoint-marker-1"]');
    const id = marker?.getAttribute("data-waypoint-id") ?? "";
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    // The same waypoint keeps its identity after selection/editing.
    fireEvent.click(marker as Element);
    fireEvent.change(numberInput("waypoint 2 altitude"), {
      target: { value: "18" },
    });
    expect(
      document
        .querySelector('[data-testid="waypoint-marker-1"]')
        ?.getAttribute("data-waypoint-id"),
    ).toBe(id);
  });

  it("selects a waypoint and exposes editable lat/lon/altitude/hold/radius", () => {
    render(<App />);
    clickCanvasAdd(1);
    fireEvent.click(
      document.querySelector('[data-testid="waypoint-marker-1"]') as Element,
    );

    const row = document.querySelector('[data-testid="waypoint-row-2"]');
    expect(row?.getAttribute("data-selected")).toBe("true");
    expect(numberInput("waypoint 2 latitude").value).not.toBe("");
    expect(numberInput("waypoint 2 longitude").value).not.toBe("");
    expect(numberInput("waypoint 2 altitude").value).toBe("10");
    expect(numberInput("waypoint 2 hold seconds").value).toBe("0");
    expect(numberInput("waypoint 2 acceptance radius").value).toBe("0");

    fireEvent.change(numberInput("waypoint 2 latitude"), {
      target: { value: "-35.36" },
    });
    fireEvent.change(numberInput("waypoint 2 longitude"), {
      target: { value: "149.17" },
    });
    const waypoint = parsePreview().items[1];
    expect(waypoint?.lat_deg).toBe(-35.36);
    expect(waypoint?.lon_deg).toBe(149.17);
  });

  it("updates coordinates when dragging a waypoint without changing takeoff/rtl semantics", () => {
    render(<App />);
    clickCanvasAdd(1);
    const before = parsePreview();
    const marker = document.querySelector('[data-testid="waypoint-marker-1"]');
    if (!(marker instanceof Element)) {
      throw new Error("waypoint marker missing");
    }
    const svg = getSvg();

    fireEvent.mouseDown(marker, { clientX: 120, clientY: 140 });
    fireEvent.mouseMove(svg, { clientX: 360, clientY: 220 });
    fireEvent.mouseUp(svg);

    const after = parsePreview();
    expect(after.items.map((item) => item.type)).toEqual([
      "takeoff",
      "waypoint",
      "rtl",
    ]);
    expect(after.items[0]).toEqual(before.items[0]);
    expect(after.items[2]).toEqual(before.items[2]);
    expect(after.items[1]?.lat_deg).not.toBe(before.items[1]?.lat_deg);
    expect(after.items[1]?.lon_deg).not.toBe(before.items[1]?.lon_deg);
  });

  it("deletes only ordinary waypoints and warns when no waypoint remains", () => {
    render(<App />);
    clickCanvasAdd(1);

    const takeoffRow = document.querySelector('[data-testid="auto-row-takeoff"]');
    const rtlRow = document.querySelector('[data-testid="auto-row-rtl"]');
    expect(takeoffRow?.querySelector("button")).toBeNull();
    expect(rtlRow?.querySelector("button")).toBeNull();

    fireEvent.click(
      document.querySelector('[data-testid="waypoint-marker-1"]') as Element,
    );
    fireEvent.click(
      document.querySelector(
        '[data-testid="delete-selected-waypoint-button"]',
      ) as HTMLButtonElement,
    );
    expect(parsePreview().items.map((item) => item.type)).toEqual([
      "takeoff",
      "rtl",
    ]);
    expect(document.querySelector('[data-testid="validation-errors"]')).toBeNull();
    expect(
      document.querySelector('[data-testid="mission-warnings"]')?.textContent,
    ).toContain("Mission has no waypoint items.");
    expect(
      document.querySelector('[data-testid="dry-run-warnings"]')?.textContent,
    ).toContain("Mission has no waypoint items.");

    // Deleting through the list row remains available too.
    clickCanvasAdd(1);
    fireEvent.click(
      document.querySelector('[aria-label="delete waypoint 2"]') as HTMLButtonElement,
    );
    expect(parsePreview().items.map((item) => item.type)).toEqual([
      "takeoff",
      "rtl",
    ]);
  });

  it("reorders ordinary waypoints only and keeps takeoff first / rtl last", () => {
    render(<App />);
    clickCanvasAdd(2);
    fireEvent.change(numberInput("waypoint 2 altitude"), {
      target: { value: "20" },
    });
    fireEvent.change(numberInput("waypoint 3 altitude"), {
      target: { value: "30" },
    });
    expect(parsePreview().items.map((item) => item.altitude_m)).toEqual([
      10,
      20,
      30,
      undefined,
    ]);

    const upRow3 = document.querySelector(
      '[aria-label="move waypoint 3 up"]',
    ) as HTMLButtonElement;
    fireEvent.click(upRow3);
    expect(parsePreview().items.map((item) => item.type)).toEqual([
      "takeoff",
      "waypoint",
      "waypoint",
      "rtl",
    ]);
    expect(parsePreview().items[1]?.altitude_m).toBe(30);
    expect(parsePreview().items[2]?.altitude_m).toBe(20);

    const downRow2 = document.querySelector(
      '[aria-label="move waypoint 2 down"]',
    ) as HTMLButtonElement;
    fireEvent.click(downRow2);
    expect(parsePreview().items[1]?.altitude_m).toBe(20);
    expect(parsePreview().items[2]?.altitude_m).toBe(30);

    expect(
      (document.querySelector('[aria-label="move waypoint 2 up"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (document.querySelector('[aria-label="move waypoint 3 down"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("propagates global altitude to takeoff and every waypoint", () => {
    render(<App />);
    clickCanvasAdd(2);
    fireEvent.change(numberInput("global altitude"), {
      target: { value: "25" },
    });

    const mission = parsePreview();
    expect(mission.items[0]?.altitude_m).toBe(25);
    expect(mission.items[1]?.altitude_m).toBe(25);
    expect(mission.items[2]?.altitude_m).toBe(25);
    expect(numberInput("waypoint 2 altitude").value).toBe("25");
    expect(numberInput("waypoint 3 altitude").value).toBe("25");
  });

  it("ignores invalid numeric edits so the planner cannot become invalid", () => {
    render(<App />);
    clickCanvasAdd(1);
    const before = parsePreview();

    fireEvent.change(numberInput("waypoint 2 altitude"), {
      target: { value: "0" },
    });
    fireEvent.change(numberInput("waypoint 2 latitude"), {
      target: { value: "91" },
    });
    fireEvent.change(numberInput("global altitude"), {
      target: { value: "0" },
    });

    expect(parsePreview()).toEqual(before);
    expect(document.querySelector('[data-testid="validation-errors"]')).toBeNull();
  });

  it("keeps the previous valid mission when importing invalid JSON", async () => {
    render(<App />);
    clickCanvasAdd(1);
    const before = previewText();

    await importMissionFile(JSON.stringify({ version: 1, items: [] }));
    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="import-error"]')?.textContent,
      ).toContain("rejected:");
    });
    expect(previewText()).toBe(before);

    await importMissionFile("{not json");
    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="import-error"]')?.textContent,
      ).toContain("invalid JSON");
    });
    expect(previewText()).toBe(before);
  });

  it("draws a UI-only planning area polygon without altering Mission JSON", () => {
    render(<App />);
    clickCanvasAdd(1);
    const before = previewText();

    fireEvent.click(
      document.querySelector('[data-testid="toggle-area-annotation"]') as HTMLButtonElement,
    );
    const svg = getSvg();
    fireEvent.click(svg, { clientX: 160, clientY: 160 });
    fireEvent.click(svg, { clientX: 260, clientY: 160 });
    fireEvent.click(svg, { clientX: 210, clientY: 260 });

    expect(
      document.querySelector('[data-testid="planning-area-polygon"]'),
    ).not.toBeNull();
    expect(
      document.querySelectorAll('[data-testid^="planning-area-point-"]').length,
    ).toBe(3);
    expect(previewText()).toBe(before);
    expect(
      document.querySelectorAll('[data-testid^="waypoint-row-"]').length,
    ).toBe(1);
    expect(
      document.querySelector('[data-testid="area-annotation-note"]')?.textContent,
    ).toBe("Area annotation is not a survey planner and is not uploaded.");

    fireEvent.click(
      document.querySelector('[data-testid="clear-area-button"]') as HTMLButtonElement,
    );
    expect(
      document.querySelector('[data-testid="planning-area-polygon"]'),
    ).toBeNull();
    expect(previewText()).toBe(before);
  });

  it("keeps the JSON preview canonical across edits", () => {
    render(<App />);
    clickCanvasAdd(1);
    fireEvent.change(numberInput("waypoint 2 altitude"), {
      target: { value: "14" },
    });
    const text = previewText();
    const parsed = JSON.parse(text) as PreviewMission;
    expect(parsed.version).toBe(1);
    expect(Object.keys(parsed)).toEqual(["version", "items"]);
    expect(Object.keys(parsed.items[0] ?? {})).toEqual(["type", "altitude_m"]);
    expect(Object.keys(parsed.items[1] ?? {})).toEqual([
      "type",
      "lat_deg",
      "lon_deg",
      "altitude_m",
      "hold_s",
      "accept_radius_m",
    ]);
    expect(Object.keys(parsed.items[2] ?? {})).toEqual(["type"]);
    expect(text.endsWith("\n")).toBe(false);
  });
});
