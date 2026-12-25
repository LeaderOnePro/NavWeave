# AGENTS.md — NavWeave

Guidance for coding agents working in this repository.

## What NavWeave is

NavWeave is a map-first mission planning harness for MAVLink workflows.

```text
NavWeave plans and reviews missions.
mavctl executes them safely.
```

## Hard rules

- **No direct MAVLink.** NavWeave never opens a MAVLink connection, never
  encodes or decodes MAVLink wire frames, and never imports pymavlink.
- **No flight command execution.** Do not add code paths that run
  `mavctl arm / disarm / takeoff / land / rtl / mode`,
  non-dry-run `mission upload`, `mission clear`, or `mission start`.
- **Dry-run only bridge.** The only mavctl invocation NavWeave may perform is
  `mavctl mission upload <temp-file> --confirm --dry-run --json` (plus the
  read-only `status --json` / `telemetry --json`). It is performed by the
  loopback-only Local Host (`src/host/`) through `LocalMavctlClient`, and is
  always an explicit opt-in (Local Dry-Run Mode); the default is Mock Mode.
  The browser reaches the host only through same-origin `/api/*` (Vite dev
  proxy) and must never import Node built-ins.
- **Never expose Local Host on public interface.** The Local Host binds only
  literal loopback addresses (`127.0.0.1` or `::1`, default
  `127.0.0.1:43173`). Never bind `0.0.0.0`, `::`, or a non-loopback address,
  never add broad CORS, and never put the host behind a public proxy.
- **Never widen mavctl command allowlist without explicit owner review.**
  The allowlist is exactly `status --json`, `telemetry --json`, and
  `mission upload <file> --confirm --dry-run --json`. Any other verb or flag
  — especially a non-dry-run upload or a flight command — requires explicit
  owner review and an update to `docs/MAVCTL_CONTRACT.md`.
- **Mock-first.** The POC must be fully demonstrable without mavctl
  installed, without a daemon, and without SITL.
- **Map is planning UI only.** Map clicks, waypoint drags, and planning area
  annotations only read/write planner state; they never invoke mavctl or
  execute commands. Planning area annotations are UI-only (not a survey
  planner, not serialized into Mission JSON, not uploaded). The offline
  coordinate canvas is the default and must work without network access.
  Leaflet stays behind `src/map/`; `src/mission/` and `src/bridge/` must never
  import Leaflet, and the browser must never request geolocation.
- **Do not reimplement mavctl safety/protocol logic.** Guards, ACK handling,
  heartbeat tracking, mission wire protocol, and the operation registry
  belong to mavctl. NavWeave validates the JSON document *before* handing it
  to mavctl, and trusts mavctl for everything on the vehicle side.
- **No secrets.** No map API keys, no tokens, no `.env` files in the repo.
  The offline canvas must stay offline. The optional OpenStreetMap tile layer
  is explicit opt-in only: no API key, no prefetching, no bulk tile caching,
  and no commercial map SDK tokens.
- **PRs use GitHub "Create a merge commit"** (Conventional Commits preserved).
  Do not squash by default and do not delete feature branches automatically.
- Version numbers, tags, and releases for mavctl are out of scope here;
  NavWeave does not create npm/PyPI packages in this POC.

## Validation gates

Run before every commit:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

All four must pass. TypeScript `strict` is on; `any` and `ts-ignore` are
rejected by lint.
