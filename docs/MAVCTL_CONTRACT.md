# NavWeave ⇄ mavctl contract

The mavctl CLI is NavWeave's only window into the vehicle side. This document
records the exact surface the POC is allowed to use.

## Allowed commands (POC surface)

```bash
mavctl status --json
mavctl telemetry --json
mavctl mission upload <file> --confirm --dry-run --json
mavctl mission download --json
mavctl operation get <id> --json
```

**POC only invokes `mission upload` in dry-run form. No non-dry-run command
may be triggered by NavWeave v0.** `mission download` and
`operation get <id>` are read-only and reserved for later milestones — the
POC bridge implements status, telemetry, and dry-run validation only.

## Explicitly forbidden (NavWeave must never run)

```text
mavctl arm / disarm / disarm --force
mavctl takeoff / land / rtl / mode
mavctl mission upload            (without --dry-run)
mavctl mission clear
mavctl mission start
any MAV_CMD_RUN_PREARM_CHECKS or raw MAVLink traffic
```

## Dry-run semantics

`mavctl mission upload <file> --confirm --dry-run` runs every guard and
schema validation and **sends nothing to the vehicle**. Exit codes
(mirrored by the bridge):

| exit | meaning |
| --- | --- |
| 0 | guards pass; dry-run would execute |
| 2 | argument / mission-file error |
| 3 | mavctl daemon not running |
| 4 | vehicle not connected |
| 5 | safety guard rejected (`reason` / `hint` in error detail) |
| 6 | vehicle NACK / timeout path |

Error payloads follow mavctl's `{"error": {"code", "message", "detail":
{"reason", "hint", ...}}}` shape; the bridge surfaces `reason`, `message`,
and `hint` to the UI and renders `detail.checks` when present.

## Local Host bridge (v0.1)

A browser cannot spawn local processes. NavWeave therefore ships a small
loopback-only Node host (`src/host/`) that exposes the existing
`LocalMavctlClient` through four routes. The browser calls same-origin
`/api/*`; the Vite dev server proxies those requests to
`http://127.0.0.1:43173`. See
[LOCAL_HOST_BRIDGE.md](LOCAL_HOST_BRIDGE.md) for the full contract.

```text
GET  /api/health
GET  /api/mavctl/status
GET  /api/mavctl/telemetry
POST /api/mavctl/mission/dry-run      body: {"mission": <Mission JSON v1>}
```

Every other route is 404/405. The host never emits CORS headers, rejects
non-loopback browser origins, and binds only `127.0.0.1` or `::1`. It is
the only process that imports `LocalMavctlClient`; the browser client
(`src/bridge/LocalHostMavctlClient.ts`) uses `fetch` only.

## Local bridge rules (`LocalMavctlClient`)

- spawn with an **argument array** (never a shell string);
- `assertAllowedMavctlArgs` rejects every argv outside the allowlist;
- the mission is written as `mission.json` (mode `0600`) in a fresh
  temporary directory, deleted in `finally`, and never retained;
- the binary location is opt-in configuration; when missing, the bridge
  returns `reason = "mavctl_unavailable"`,
  `hint = "install mavctl or switch to Mock Mode"`;
- the daemon/SITL is **never** started by NavWeave;
- the UI shows the Local Dry-Run Mode warning whenever the mode is active:
  "Only `mavctl mission upload --confirm --dry-run --json` is permitted. No
  mission is uploaded. No vehicle state is changed."

## Status and telemetry validation

NavWeave validates `mavctl status --json` and `mavctl telemetry --json`
before any of the document reaches the UI (`src/bridge/normalize.ts`):

- unknown extra fields are ignored for forward compatibility;
- every known field that is present must have the contract's type; a wrong
  type rejects the whole document;
- nullable/optional fields (`gps`, `home_position`, `battery`, telemetry
  `position` components, `timestamp`, health sub-blocks) may be missing or
  `null` and are shown as unknown / `n/a`;
- legacy status documents without `health` or `mission` remain compatible;
  when those blocks are present they are strictly validated;
- telemetry `position` is the source of the current position and
  `relative_alt_m` (not status `VehicleState`).

A rejected document raises a controlled normalizer error with a fixed
message/hint (no raw payload, stack trace, or local path):
`invalid_mavctl_status` / `invalid_mavctl_telemetry`. The browser host client
preserves those reasons; the Node host runner's existing envelope currently
maps host-side malformed output to its controlled `mavctl_failed` error.
Local Dry-Run Mode never silently falls back to Mock Mode on such errors.

Health `estimator.status = "observed"` means a fresh observation, not a
healthy verdict. NavWeave treats it as stale after 5 seconds
(`HEALTH_FRESH_MAX_AGE_S`); unknown or stale observations are never rendered
as healthy, ready, safe, or real-time. Display ages start from the age
reported in a status snapshot and advance locally with a monotonic clock
(`performance.now()`, or a monotonic `Date.now()` fallback that fails closed
past the freshness threshold on backward wall-clock jumps) as time passes
while the page stays open; a new status snapshot resets the baseline, while a
plain rerender, mode switch without a new snapshot, or status error never
makes an old snapshot fresh again. No
extra network polling is performed. Telemetry freshness uses only the
`telemetry_age_s` reported by `mavctl status --json`; NavWeave does not
independently verify telemetry timestamps, and missing telemetry is never
shown as fresh. The status panel is planning context only and adds no command
controls.

## Schema authority

Mission JSON v1 rules are mirrored from mavctl
(`src/mavctl/models/mission.py`, `docs/design/mission-protocol-v1.md` in the
mavctl repository): `version === 1` (strict integer), 1–100 items,
takeoff-first, terminal `land`/`rtl`, strict field sets, finite numeric
ranges. mavctl remains the authority — NavWeave validation is a UX pre-check,
not a safety guarantee.
