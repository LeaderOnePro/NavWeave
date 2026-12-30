# NavWeave Architecture

## Layering

```text
User + Map UI (browser)
  → NavWeave planning state (React app state, pure transforms)
    → Mission JSON v1 (validated document)
      → same-origin /api/* (Vite dev proxy)
        → Local Host (loopback 127.0.0.1:43173, dry-run only)
          → MavctlClient abstraction (Mock default / local opt-in)
            → mavctl CLI (external process, opt-in, dry-run only)
              → mavctl daemon
                → ArduPilot
```

NavWeave terminates at the MavctlClient boundary. Everything below that line
belongs to mavctl.

## Ownership split

NavWeave only owns:

- **planning** — planner state (home, waypoints, altitudes) and the
  transforms between planner state and Mission JSON v1;
- **visualization** — the offline SVG canvas (grid, markers, polyline);
- **preview** — the live JSON preview and the validation error panel;
- **download review** — client-only read-only review of saved
  `mavctl mission download --json` files (canonical snapshot + pure
  comparison against the current plan; never applied to the planner);
- **confirmation UX** — export flow, dry-run review panel, safety banners;
- **Local Host** — the loopback-only HTTP bridge (`src/host/`) that exposes
  the dry-run/read-only mavctl surface to the browser through four routes;
- **future agent orchestration** — the reason a dedicated harness exists.

mavctl owns:

- **MAVLink** — connections, streams, and the wire protocol;
- **mission wire protocol** — home-slot conventions, upload/download/clear
  transactions, relay-residue handling;
- **guards** — confirm gating, fresh ground evidence, link freshness, mode
  checks, altitude ceilings;
- **command ACK** — transaction semantics, retries, NACK/timeout mapping;
- **operations** — long-running command observation, supersession;
- **vehicle state contract** — status/telemetry/health JSON shapes.

## Module map

```text
src/
├── mission/      pure TypeScript Mission JSON v1 library
│   ├── types.ts        document + item types
│   ├── schema.ts       structural parsing (unknown JSON → MissionV1)
│   ├── validation.ts   mavctl-mirroring semantic rules
│   ├── serialize.ts    stable export formatting
│   ├── transforms.ts   planner state ⇄ mission document
│   ├── downloadContract.ts  read-only download JSON parser
│   └── compare.ts      pure canonical snapshot comparison
├── vehicle/      vehicle status types + mock/unknown vehicle state
├── bridge/       MavctlClient abstraction (Mock default, local opt-in)
│   ├── LocalMavctlClient.ts      Node-only spawn bridge (host side)
│   └── LocalHostMavctlClient.ts  browser-safe fetch client
├── host/         loopback-only Local Host (Node-only)
│   ├── main.ts        `pnpm host` entry point
│   ├── server.ts      create/start, loopback bind policy
│   ├── router.ts      the four routes, 404/405, origin policy
│   ├── mavctlRunner.ts  status/telemetry/dry-run + error mapping
│   ├── protocol.ts    browser-safe wire types
│   └── config.ts      defaults + loopback helpers
├── components/   React presentation components
├── app/          page composition + planner state hooks
└── main.tsx      entry point
```

## Key invariants

1. `src/mission/` and `src/vehicle/` never import React or the bridge — they
   are pure libraries, testable without a DOM.
2. Only `src/bridge/LocalMavctlClient.ts` may touch `child_process`, and only
   for the allow-listed dry-run/status commands (see
   [MAVCTL_CONTRACT.md](MAVCTL_CONTRACT.md)). At runtime only the Local Host
   imports it; browser modules use `fetch` and never import Node built-ins.
3. Only `src/bridge/MockMavctlClient.ts` is wired into the UI by default;
   switching to Local Dry-Run Mode requires an explicit user action.
4. Status and telemetry JSON from mavctl are strictly validated in
   `src/bridge/normalize.ts` before reaching the UI; malformed documents
   surface controlled errors (browser normalizer reasons
   `invalid_mavctl_status` / `invalid_mavctl_telemetry`; the host runner's
   existing envelope uses `mavctl_failed`) and never fall back to Mock Mode.
   Health observations are observe-only and stale after 5 seconds.
5. Validation in NavWeave is a **pre-check for UX** — mavctl re-validates
   everything server-side. NavWeave never claims a mission is "approved".
6. The Local Host is loopback-only (`127.0.0.1` / `::1`, default
   `127.0.0.1:43173`), serves exactly four routes, emits no CORS headers,
   and rejects non-loopback browser origins. See
   [LOCAL_HOST_BRIDGE.md](LOCAL_HOST_BRIDGE.md).
7. **Review downloaded mission** is client-only: it reads a local JSON file
   chosen by the user, never invokes mavctl/the Local Host/`fetch`/a
   subprocess, and never imports or applies the snapshot to the planner.
   Downloaded `land` items are shown read-only.
