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

## Schema authority

Mission JSON v1 rules are mirrored from mavctl
(`src/mavctl/models/mission.py`, `docs/design/mission-protocol-v1.md` in the
mavctl repository): `version === 1` (strict integer), 1–100 items,
takeoff-first, terminal `land`/`rtl`, strict field sets, finite numeric
ranges. mavctl remains the authority — NavWeave validation is a UX pre-check,
not a safety guarantee.
