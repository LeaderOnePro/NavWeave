# NavWeave Project Map

One-page overview of where the POC stands and where it is going.

```text
User + Map UI (browser)
  → NavWeave planning state
    → Mission JSON v1
      → same-origin /api/* (Vite dev proxy)
        → Local Host (loopback 127.0.0.1:43173, dry-run only)
          → MavctlClient (Mock default / local dry-run opt-in)
            → mavctl CLI + daemon
              → ArduPilot
```

## Done (POC v0)

- Mission JSON v1 library: parse / validate / serialize / planner-state
  transforms, mirroring mavctl's rules (takeoff-first, terminal rtl/land,
  strict fields, finite ranges, ≤ 100 items);
- offline SVG planning canvas: grid, home/vehicle markers, waypoints,
  closed route (home → waypoints solid, last waypoint → home dashed return;
  no home→home segment for 0 waypoints), click-to-add, select / delete /
  reorder buttons, coordinate readout, center/fit controls;
- global altitude (syncs takeoff + all normal waypoints, never rtl) +
  per-waypoint lat/lon / hold / acceptance-radius editing; input guards
  reject non-finite values, out-of-range lat/lon, altitude ≤ 0 and negative
  hold/radius;
- up to 98 normal waypoints (takeoff + 98 waypoints + rtl = 100 items); the
  99th waypoint is explicitly rejected;
- zero-waypoint plans are unfinished drafts: JSON draft export stays allowed
  (with explanation) while dry-run is disabled until ≥ 1 waypoint is added;
- JSON preview, validation error panel, import/export `mission.json`;
  imports are lossless-only (`takeoff` + ≤ 98 `waypoint` + terminal `rtl`) —
  unrepresentable items such as `land` are rejected with an error while
  keeping the current plan;
- vehicle status panel with **Mode: Mock** and dev toggles
  (connected / GPS / health-observed);
- mavctl bridge abstraction: `MockMavctlClient` (default) +
  `LocalMavctlClient` (opt-in, dry-run only, temp file deleted);
- Local Host bridge v0.1 (`src/host/`): loopback-only
  `127.0.0.1:43173`, four `/api` routes, unified error envelope,
  browser-safe fetch client, Vite `/api` proxy, Local Dry-Run Mode UI;
- safety banner, dry-run review panel, guard reason/hint display;
- docs: architecture, mavctl contract, local host bridge, safety, roadmap.

## Not in the POC

- online map tiles / satellite / search;
- drag-sort, area survey, polygon coverage;
- non-dry-run execution of any kind;
- agent chat / LLM orchestration;
- multi-vehicle, accounts, database, deployment;
- public/remote Local Host exposure or broad CORS;
- real-aircraft support.

## Next candidates

| Step | Depends on |
| --- | --- |
| SITL planning dry-run loop (mavctl against a local SITL, user-driven) | mavctl + SITL installed by the user |
| `mission download` display + diff vs current plan | read-only bridge extension |
| MapLibre adapter behind the MissionMapCanvas abstraction | offline-capable tile strategy decision |
| Operation display (`mavctl operation get`) for executed missions | mavctl execution flows (out of NavWeave's hands) |
