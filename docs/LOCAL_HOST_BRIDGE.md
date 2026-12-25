# NavWeave Local Host Bridge v0.1

The Local Host is a small Node process that exposes the existing
dry-run-only `LocalMavctlClient` to the browser UI. The browser never
spawns processes and never imports Node built-ins; it calls same-origin
`/api/*`, which the Vite dev server proxies to the Local Host.

```text
browser UI
  → fetch("/api/...")            (same origin)
    → Vite dev proxy             (vite.config.ts)
      → 127.0.0.1:43173          (Local Host, loopback only)
        → LocalMavctlClient      (argv allowlist, temp-file hygiene)
          → mavctl CLI           (dry-run / read-only only)
```

## Safety boundary (non-negotiable)

- **Loopback only.** The host binds `127.0.0.1:43173` by default. Only
  `127.0.0.1` and `::1` are accepted; `0.0.0.0`, `::`, and every
  non-loopback address are rejected before `listen`.
- **No CORS.** The host never emits `Access-Control-Allow-*` headers.
  Requests carrying a non-loopback browser `Origin` are rejected with 403.
- **Four routes only.** Everything else is 404/405.
- **Fixed allowlist.** The only mavctl invocations are:
  - `mavctl status --json`
  - `mavctl telemetry --json`
  - `mavctl mission upload <temp-file> --confirm --dry-run --json`
- **Never** `arm`, `disarm`, `takeoff`, `land`, `rtl`, `mode`, non-dry-run
  `mission upload`, `mission clear`, or `mission start`.
- **No shell.** argv arrays only (`spawn(binary, args, { shell: false })`).
- **No daemon/SITL management.** NavWeave never starts mavctl's daemon or a
  SITL; it never opens MAVLink.
- **Temp-file hygiene.** The mission is written as `mission.json` (mode
  `0600`) inside a fresh OS temp directory and the directory is removed in
  a `finally` block.
- **No binary path from the browser.** The mavctl binary is configured on
  the host process (`NAVWEAVE_MAVCTL_BIN`); `/api/health` reports only a
  boolean and always returns `mavctlPath: null`.

## Running

```bash
# terminal 1 — Local Host (dry-run only)
pnpm host

# terminal 2 — Vite dev server
pnpm dev
```

Open `http://localhost:5173`, then switch the bridge select to
**Local Dry-Run Mode**. Mock Mode remains the default and never calls the
host.

Do not run the Vite dev server with `--host 0.0.0.0` (or any non-loopback
host) and expect Local Dry-Run Mode to work: the Local Host rejects
non-loopback browser origins by design.

Environment variables for the host process:

| Variable | Default | Notes |
| --- | --- | --- |
| `NAVWEAVE_LOCAL_HOST` | `127.0.0.1` | Only `127.0.0.1` / `::1` accepted |
| `NAVWEAVE_LOCAL_PORT` | `43173` | The Vite proxy target is fixed at 43173; update `vite.config.ts` if you change it |
| `NAVWEAVE_MAVCTL_BIN` | `mavctl` | Path or PATH name resolved on the host; empty/whitespace falls back to `mavctl` |

## Codespaces / port forwarding

Codespaces is a development environment, not a real flight-control
environment. Port visibility rules:

- **Local Host port `43173`: never forward.** Do not expose it directly
  or through a public proxy.
- **Vite UI port (usually `5173`): Private Forward only.** It proxies
  `/api/*` to the Local Host, so making `5173` Public would expose the four
  Local Host routes (including the dry-run POST) to anyone with the URL.
- The Local Host always binds only `127.0.0.1` / `::1` inside the
  workspace. Never run `vite --host 0.0.0.0` (or `pnpm dev --host`).

## Routes

| Method | Path | Request | Success |
| --- | --- | --- | --- |
| `GET` | `/api/health` | — | `{"mode":"local-host-dry-run","host":"127.0.0.1","dryRunOnly":true,"mavctlAvailable":<bool>,"mavctlPath":null}` |
| `GET` | `/api/mavctl/status` | — | `{"ok":true,"status":<VehicleStatus>}` |
| `GET` | `/api/mavctl/telemetry` | — | `{"ok":true,"telemetry":<Telemetry>}` |
| `POST` | `/api/mavctl/mission/dry-run` | `{"mission":<Mission JSON v1>}` | `{"ok":true,"result":<DryRunResult>}` |

Unknown paths return 404; wrong methods return 405 with an `Allow` header.
The dry-run route requires `Content-Type: application/json`, rejects bodies
over 1 MiB, requires exactly one top-level key (`mission`), and validates
the document with the same Mission JSON v1 rules as the rest of NavWeave
before writing anything to disk. mavctl re-validates the file.

A dry-run that mavctl rejects (for example `mission_requires_disarmed`)
still returns HTTP 200 with `ok: true` and a `result` whose `ok` is false —
the host successfully ran the dry-run; the guards rejected it.

## Error envelope

All operational failures use one shape:

```json
{
  "ok": false,
  "error": {
    "reason": "mavctl_unavailable | local_host_unavailable | mavctl_failed | invalid_mission",
    "message": "human-readable summary",
    "hint": "next action"
  }
}
```

mavctl's structured stderr fields are preserved on the error object:

- `mavctl_reason` — mavctl's own `detail.reason` token;
- `exit_code` — mavctl's exit code;
- `checks` — `detail.checks` guard lines;
- `detail` — the full structured `detail` object;
- `issues` — Mission JSON v1 validation issues for `invalid_mission`.

`local_host_unavailable` is synthesized by the browser client when the
`fetch` fails or times out; the host itself cannot answer while it is down.
Routing-level errors use `not_found`, `method_not_allowed`, and
`forbidden_origin`.

HTTP status mapping:

| Status | Meaning |
| --- | --- |
| 400 | invalid mission / malformed request |
| 403 | non-loopback `Origin` |
| 404 | unknown route |
| 405 | wrong method |
| 413 | body over 1 MiB |
| 415 | wrong `Content-Type` |
| 502 | mavctl failed / returned invalid JSON |
| 503 | mavctl binary missing |

## Browser client

`src/bridge/LocalHostMavctlClient.ts` implements the existing
`MavctlClient` interface with `fetch` only:

- base URL defaults to `""` (same-origin `/api/*` through the Vite proxy);
- `health()` probes `/api/health`;
- `getStatus()` / `getTelemetry()` throw `LocalHostError` with the host's
  `reason`/`hint`;
- `validateMissionDryRun()` returns a normal `DryRunResult`, including
  `reason = "local_host_unavailable"` when the host is unreachable.

The Local Dry-Run Mode banner is always visible while the mode is active:

> Local Dry-Run Mode: Only mavctl mission upload --confirm --dry-run --json
> is permitted. No mission is uploaded. No vehicle state is changed.

Local mode never displays mock vehicle data: it shows the host's
`mavctl status --json` + `telemetry --json` result or an honest unknown state
with `reason=local_host_unavailable` / `reason=mavctl_unavailable`. The map
uses the Local Host `mavctl` home as its reference origin when available
(otherwise a clearly labelled fixed mock origin); the UI refreshes status
manually rather than polling aggressively.

## Map planning integration (POC v1)

Map Planning POC v1 adds no Local Host routes and no mavctl commands. The map
(offline coordinate canvas default, optional Leaflet/OpenStreetMap tile layer)
only reads/writes planner state and never calls mavctl directly. Local Host
remains loopback-only and dry-run-only with the same four routes and exact
argv allowlist. Optional online tiles are a client-side enhancement only; they
do not affect the host, and tile failures fall back to the offline canvas.
Planning area annotations are UI-only and never reach the Local Host or
Mission JSON.

## Threat model notes

- A malicious website cannot read host responses because no CORS headers
  are emitted, and its `POST` is rejected by the loopback `Origin` check
  (and by the required JSON content type).
- The host is not a network service; it is reachable only from the same
  machine. Never expose it on a public interface or behind a public proxy.
- A malicious mission is bounded by the strict Mission JSON v1 schema:
  no arbitrary commands or parameters are representable.
- The browser bundle must never import `node:child_process`, `node:fs`, or
  any other Node built-in. `tests/localHostIntegration.test.ts` guards the
  browser client, and the production build is checked for Node imports.
- Map components never import `LocalMavctlClient` or `LocalHostMavctlClient`;
  the map is a planning UI only and has no execution path.

## Testing

- `tests/host.test.ts` — routing, loopback policy, error envelopes,
  structured stderr preservation, temp-file mode/cleanup, allowlisted argv.
- `tests/localHostIntegration.test.ts` — real HTTP host + fetch client,
  including host-down and missing-mavctl paths.
- `tests/app.test.tsx` — UI mode switching, exact warning, local dry-run,
  `reason=local_host_unavailable`, `reason=mavctl_unavailable` (fetch
  mocked; no real process).

Every `child_process` call in tests goes through the injected `SpawnFunction`
seam. The suites never invoke a real mavctl binary.

## Non-goals

- public/remote exposure, authentication, multi-user operation;
- non-dry-run upload, mission start/clear, or any flight command;
- daemon/SITL lifecycle management;
- MAVLink connections or wire encoding;
- map-driven execution or survey/coverage planners.
