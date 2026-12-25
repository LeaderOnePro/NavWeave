# NavWeave Safety

## Non-negotiables

1. **NavWeave never talks MAVLink.** No pymavlink import, no MAVLink framing,
   no serial/TCP/UDP vehicle endpoints.
2. **NavWeave never executes flight commands.** The only mavctl invocation in
   the POC is `mission upload --confirm --dry-run --json` against a temporary
   file (opt-in), plus read-only `status --json` / `telemetry --json`. The
   invocation is performed by the loopback-only Local Host through
   `LocalMavctlClient`; the browser never spawns processes.
3. **Mock Mode is the default.** The UI always shows the active bridge mode;
   the default is Mock, clearly labelled, and works with mavctl absent.
4. **mavctl is the safety authority.** Guards, ACK handling, and the mission
   wire protocol are mavctl's job; NavWeave's validation is a UX pre-check
   only and never claims "approved".
5. **Stale/unknown vehicle data is never treated as healthy.** The mock
   vehicle panel can be toggled to disconnected / no-GPS / health-unknown or
   stale so agents and users see honest states. Local Dry-Run Mode shows the
   host's `mavctl status --json` + `telemetry --json` result or an honest
   unknown state — never mock vehicle data. Freshness is labelled only as
   `fresh` / `stale` / `never observed`; the UI never outputs a "healthy" or
   "ready" conclusion.
6. **No secrets, no cloud.** No map tokens, no API keys, no telemetry upload,
   no accounts, no database.
7. **No real-aircraft claims.** The POC is validated against mock state and
   (eventually) SITL planning workflows only.
8. **The Local Host is loopback-only and dry-run-only.** It binds
   `127.0.0.1:43173` by default (only `127.0.0.1` / `::1` are accepted),
   serves exactly four routes, emits no CORS headers, rejects non-loopback
   browser origins, and has a fixed mavctl allowlist. Never expose it on a
   public interface.
9. **The map is a planning UI, not an execution UI.** Map clicks, waypoint
   drags, and planning area annotations only read/write planner state; they
   never call mavctl or execute commands. Planning area annotations are
   UI-only: they are not a survey planner, do not generate coverage routes,
   are not serialized into Mission JSON, and are not uploaded.

## Map planning safety details

- **Offline-first canvas.** The primary map is an offline coordinate canvas
  with no network dependency and no browser geolocation request. NavWeave never
  uses a real user location; reference origin priority is Local Host `mavctl`
  home → Mock Canberra SITL home → clearly labelled fixed mock origin.
- **Optional online tiles.** The OpenStreetMap tile layer is explicit opt-in
  only, displays `Online tiles are optional and may require network access.`,
  uses no API key or token, performs no tile prefetching/bulk caching, and
  automatically falls back to the offline canvas on tile failure.
- **No survey planner.** Planning area annotations are visual references only;
  there is no coverage/lawnmower route algorithm and no upload path for them.
- **Mission JSON v1 stays authoritative.** UI edits are guarded so the planner
  cannot enter an invalid Mission JSON v1 state; invalid imports are rejected
  without replacing the current plan; deleting the last waypoint keeps
  `takeoff` + `rtl` and shows `Mission has no waypoint items.` (mavctl remains
  the final validation authority on dry-run).
- **No map SDK in mission/bridge.** Leaflet lives behind `src/map/`;
  `src/mission/` and `src/bridge/` never import it. Map components never import
  mavctl clients or Node built-ins.

## Local Host safety details

- **Allowlist:** `status --json`, `telemetry --json`, and
  `mission upload <temp-file> --confirm --dry-run --json`. No other argv can
  be assembled (`assertAllowedMavctlArgs`), and no shell is used.
- **Routes:** `GET /api/health`, `GET /api/mavctl/status`,
  `GET /api/mavctl/telemetry`, `POST /api/mavctl/mission/dry-run`. Every
  other route is 404/405.
- **Mission handling:** exactly one top-level `mission` key, Mission JSON v1
  validation before disk I/O, `mission.json` written with mode `0600` in a
  fresh temp directory, deleted in `finally`.
- **No path leak:** `/api/health` returns `mavctlAvailable` as a boolean and
  `mavctlPath: null`; the binary is configured on the host process, never
  by the browser.
- **No daemon/SITL management:** NavWeave never starts mavctl's daemon or a
  SITL and never opens MAVLink.
- **Failure reasons:** the host/client use the unified envelope
  `mavctl_unavailable`, `local_host_unavailable`, `mavctl_failed`, and
  `invalid_mission`, preserving mavctl's structured stderr fields.

## Failure behaviour

When the local dry-run bridge fails (host down, mavctl missing, daemon down,
guard rejection), NavWeave surfaces the `reason` / `message` / `hint`
verbatim and keeps the mission in the editor. A missing host is reported as
`reason=local_host_unavailable` with the hint to start `pnpm host` or switch
to Mock Mode. It never retries silently and never falls back to a
non-dry-run command — there is no non-dry-run code path to fall back to.

## Threat model notes

- A malicious mission file is bounded by the same strict schema mavctl
  enforces: unknown fields rejected, numeric ranges enforced, no arbitrary
  commands or parameters representable in Mission JSON v1.
- The temporary mission file is `mission.json` (mode `0600`) in a fresh OS
  temp directory and the directory is deleted in a `finally` block.
- The Local Host binds only literal loopback addresses and emits no CORS
  headers; a malicious website cannot read its responses, and its POST is
  rejected by the loopback-origin check.
- The browser bundle never imports `node:child_process`, `node:fs`, or any
  other Node built-in. Only the host process imports
  `LocalMavctlClient`.
- The dev server and Local Host bind to localhost; NavWeave v1 is not a
  network service. The only optional external requests are user-opted-in
  OpenStreetMap tile fetches from the browser; no keys or tokens are involved.
