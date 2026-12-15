# NavWeave

**NavWeave is a map-first mission planning harness for MAVLink workflows.**

```text
NavWeave plans and reviews missions.
mavctl executes them safely.
```

NavWeave is a standalone companion to [mavctl](https://github.com/LeaderOnePro/mavctl)
— a headless, agent-first ArduPilot ground-control CLI. NavWeave owns the
planning side: a map-style canvas for composing missions, Mission JSON v1
validation, preview, and export. mavctl owns the execution side: MAVLink,
guards, mission wire protocol, and vehicle safety.

```text
┌──────────────────────────────┐
│  NavWeave (this repository)  │
│  plan · validate · preview · │
│  export · dry-run review     │
└──────────────┬───────────────┘
               │  Mission JSON v1 file / mavctl dry-run (opt-in)
               ▼
┌──────────────────────────────┐
│  mavctl CLI + daemon         │
│  guards · MAVLink · ACK      │
└──────────────┬───────────────┘
               ▼
┌──────────────────────────────┐
│  ArduPilot vehicle           │
└──────────────────────────────┘
```

## Status: POC (v1), map planning + Mock/SITL dry-run only

| Implemented | Not implemented |
| --- | --- |
| Offline-first coordinate planning map (local ENU grid, home/vehicle/waypoint markers, route preview, zoom/fit) | Real upload/start UI, mission clear, or any flight command |
| Click-to-add, select, drag, delete, reorder waypoints; global altitude + per-waypoint hold / acceptance-radius editing | Survey planner / polygon coverage routes / lawnmower paths |
| UI-only planning area annotation (never serialized or uploaded) | Map search / full online map product |
| Optional OpenStreetMap tile layer (explicit opt-in; offline canvas is the default and fallback) | Commercial map SDKs, map API keys, tile prefetching/caching |
| Mission JSON v1 validation mirroring mavctl rules | MAVLink wire encoding (never — mavctl owns the wire) |
| JSON preview + import/export (`mission.json`) | Health-based gating, agent chat / LLM / RL integration |
| mavctl dry-run validation bridge (Mock default; Local Dry-Run Mode via loopback Local Host) | Public/remote Local Host exposure, broad CORS |
| Loopback-only Local Host (`pnpm host`): `/api/health`, status, telemetry, dry-run; 404/405 elsewhere | Multi-user, login, database, cloud deployment |
| Vehicle/health info panel (freshness shown as fresh / stale / never observed; Mock toggles) | Real-aircraft support of any kind |
| Safety banner on every screen, including the exact Local Dry-Run warning | — |

## Safety statement

- **NavWeave does not directly talk MAVLink** and does not import pymavlink.
- **NavWeave does not control a real aircraft.** The POC targets mock data and
  SITL planning workflows only.
- **NavWeave v1 does not execute upload/start.** It exports Mission JSON v1
  and can perform **dry-run validation only** through an explicit opt-in local
  bridge. mavctl remains required for execution.
- **The map is a planning UI, not an execution UI.** Clicking, dragging, and
  annotating only read/write planner state. Planning area annotations are
  UI-only: they are not a survey planner, are not serialized into Mission JSON,
  and are not uploaded.
- **The Local Host is loopback-only and dry-run-only.** It binds
  `127.0.0.1:43173` (or `::1`), serves exactly four `/api` routes, emits no
  CORS headers, and rejects non-loopback browser origins. Never expose it on a
  public interface.
- mavctl's guards, ACK handling, and mission protocol are the safety
  authority; NavWeave deliberately does not reimplement any of them.

## Map Planning POC v1

- **Offline-first by default.** The primary planning surface is an offline
  coordinate canvas (local ENU-like grid) with home, current vehicle, waypoint,
  route preview, planning area annotation, and zoom/fit controls. It has no
  network dependency and no browser geolocation permission request.
- **Optional online tiles.** The UI can explicitly opt into public
  OpenStreetMap tiles (`Online tiles are optional and may require network
  access.`). There are no map API keys or tokens, no tile prefetching or bulk
  caching, and tile failures automatically fall back to the offline canvas.
- **Reference origin.** Local Dry-Run Mode uses the Local Host `mavctl` home
  when available; Mock Mode uses the Canberra SITL home; with no home the map
  uses a clearly labelled fixed mock origin.
- **Mission JSON v1 remains authoritative.** The planner cannot enter a
  Mission JSON v1 invalid state through UI edits; deleting the last waypoint
  keeps `takeoff` + `rtl` and displays `Mission has no waypoint items.` (mavctl
  remains the validation authority on dry-run).

## UI (ASCII sketch)

```text
┌ NavWeave — Mission Planning ──────────────────────────────────────┐
│ ⚠ Mock / SITL planning only. NavWeave does not execute flight …   │
│                          │  Vehicle: Mode Mock · connected ·      │
│   ┌──────────────────┐   │  GUIDED · rtk_fixed                    │
│   │ coordinate grid  │   │  Home: -35.3632, 149.1652              │
│   │  ▲ home          │   │                                        │
│   │   o──o waypoint  │   │  Waypoints                             │
│   │   \  │           │   │   1 takeoff  alt 10 m        [↑][↓][×] │
│   │    o o waypoints │   │   2 waypoint alt 10 m hold 0 [↑][↓][×] │
│   │   ╲│  polyline   │   │   3 rtl                                │
│   └──────────────────┘   │  [Export mission.json] [Dry-run ▶]     │
│  click grid = add wp     │  ┌ Mission JSON preview / errors ┐     │
└──────────────────────────┴──┴───────────────────────────────┴─────┘
```

## Mission JSON v1 example

NavWeave produces exactly what mavctl consumes:

```json
{
  "version": 1,
  "items": [
    { "type": "takeoff", "altitude_m": 10 },
    {
      "type": "waypoint",
      "lat_deg": -35.3632,
      "lon_deg": 149.1652,
      "altitude_m": 10,
      "hold_s": 0,
      "accept_radius_m": 0
    },
    { "type": "rtl" }
  ]
}
```

Validation rules mirror mavctl's Mission JSON v1 (takeoff-first, terminal
`land`/`rtl`, max 100 items, strict field sets, finite numeric ranges).

## Local development

Requires Node 20+ and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm host        # Local Host (dry-run only) on 127.0.0.1:43173
pnpm dev         # offline planning UI at http://localhost:5173 (Mock Mode)
pnpm test        # Vitest unit/component tests
pnpm lint        # ESLint (flat config)
pnpm typecheck   # tsc --noEmit (strict)
pnpm build       # typecheck + production build
```

Default bridge mode is **Mock** — no mavctl binary is invoked and no host
is needed. The map defaults to the offline coordinate canvas; online
OpenStreetMap tiles are an explicit opt-in in the map toolbar and fall back
to the offline canvas if tile loading fails. To review a mission against your
local mavctl (dry-run only), start the Local Host in another terminal
(`pnpm host`), then switch the bridge panel to **Local Dry-Run Mode**. The
browser calls same-origin `/api/*`; Vite proxies those requests to the
loopback host. The host runs only
`mavctl mission upload <temp-file> --confirm --dry-run --json` against a
temporary `mission.json` (mode `0600`, deleted afterwards). Nothing is ever
uploaded. If the host is down the UI shows
`reason=local_host_unavailable`.

See [docs/LOCAL_HOST_BRIDGE.md](docs/LOCAL_HOST_BRIDGE.md) for the route,
error and binding contract.

## Local Host bridge

The Local Host is a small Node process that exposes the existing
dry-run-only `LocalMavctlClient` to the browser:

```text
GET  /api/health
GET  /api/mavctl/status
GET  /api/mavctl/telemetry
POST /api/mavctl/mission/dry-run      body: {"mission": <Mission JSON v1>}
```

Every other route is 404/405. The host binds only `127.0.0.1` / `::1`
(default `127.0.0.1:43173`), never emits CORS headers, and rejects
non-loopback browser origins. The browser bundle never imports
`node:child_process` or any other Node built-in; only the host process
imports `LocalMavctlClient`.

**Codespaces / port forwarding:** Codespaces is a development environment,
not a real flight-control environment. The Vite UI port (usually `5173`)
may only be forwarded as **Private**; never make it Public. The Local Host
port `43173` must never be forwarded. The Local Host always binds only
`127.0.0.1` / `::1`; do not run `vite --host 0.0.0.0` (or
`pnpm dev --host`).

## Development workflow

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for commands, layout and the
bridge-mode matrix.

## Relation to mavctl

- mavctl is the execution layer and the schema authority
  (see [MAVCTL_CONTRACT.md](docs/MAVCTL_CONTRACT.md)).
- NavWeave consumes the mavctl CLI as an external process — it never links
  mavctl code, never opens a MAVLink connection, and never imports pymavlink.
- The Local Host is the only process that invokes mavctl; the browser only
  uses same-origin `fetch` through the Vite `/api` proxy.
- If mavctl is absent, NavWeave keeps working in Mock Mode with local
  validation only.

## License

MIT — see [LICENSE](LICENSE).

[中文说明](README_ZH.md)。
