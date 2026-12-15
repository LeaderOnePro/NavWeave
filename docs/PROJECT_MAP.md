# NavWeave Project Map

One-page overview of where the POC stands and where it is going.

```text
User + Map UI (browser)
  → NavWeave planning state (offline canvas default / optional OSM tiles)
    → Mission JSON v1
      → same-origin /api/* (Vite dev proxy)
        → Local Host (loopback 127.0.0.1:43173, dry-run only)
          → MavctlClient (Mock default / local dry-run opt-in)
            → mavctl CLI + daemon
              → ArduPilot
```

## Done (Map Planning POC v1)

- Mission JSON v1 library: parse / validate / serialize / planner-state
  transforms, mirroring mavctl's rules (takeoff-first, terminal rtl/land,
  strict fields, finite ranges, ≤ 100 items);
- offline-first coordinate map canvas: local ENU-like grid, home / current
  vehicle / waypoint markers, route preview, click-to-add, select, drag,
  delete, reorder, zoom/fit controls, deterministic coordinate conversion;
- optional Leaflet/OpenStreetMap tile adapter: explicit opt-in only, no API
  keys, no prefetching/bulk caching, automatic fallback to the offline canvas
  on tile failure;
- reference origin priority: Local Host mavctl home → Mock Canberra SITL home
  → labelled fixed mock origin (no geolocation request);
- UI-only planning area annotation polygon (not a survey planner, not
  serialized into Mission JSON, not uploaded);
- global altitude propagation + per-waypoint lat/lon/altitude/hold /
  acceptance-radius editing; UI edits guarded so the planner stays Mission
  JSON v1 valid;
- JSON preview, validation error panel, warnings (`Mission has no waypoint
  items.`), import/export `mission.json`;
- vehicle/health info panel with honest freshness (`fresh` / `stale` /
  `never observed`), Mock state toggles, Local Host status + telemetry
  reading, manual refresh;
- mavctl bridge abstraction: `MockMavctlClient` (default) +
  `LocalMavctlClient` (opt-in, dry-run only, temp file deleted);
- Local Host bridge v0.1 (`src/host/`): loopback-only
  `127.0.0.1:43173`, four `/api` routes, unified error envelope,
  browser-safe fetch client, Vite `/api` proxy, Local Dry-Run Mode UI;
- safety banner, dry-run review panel (validation errors first, checks,
  reason/message/hint/exit code), exact Local Dry-Run warning;
- docs: architecture, mavctl contract, local host bridge, safety, roadmap.

## Not in the POC

- real upload/start UI or any flight command;
- survey planner / polygon coverage routes / lawnmower paths;
- map search / satellite imagery / full online map product;
- map API keys/tokens, tile prefetching or bulk caching;
- agent chat / LLM / RL orchestration;
- multi-vehicle, accounts, database, deployment;
- public/remote Local Host exposure or broad CORS;
- real-aircraft support.

## Next candidates

| Step | Depends on |
| --- | --- |
| SITL planning dry-run loop (mavctl against a local SITL, user-driven) | mavctl + SITL installed by the user |
| `mission download` display + diff vs current plan | read-only bridge extension |
| Land item editing | Mission JSON planner extension |
| Operation display (`mavctl operation get`) for executed missions | mavctl execution flows (out of NavWeave's hands) |
