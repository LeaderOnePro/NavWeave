# NavWeave Development

Local development guide for the planning POC.

## Prerequisites

- Node 20+ (tested on Node 24)
- [pnpm](https://pnpm.io) 10+ (`corepack enable pnpm` works)
- No SITL, no daemon, no mavctl required — the POC runs fully offline in
  Mock Mode.

## Commands

```bash
pnpm install        # once per clone
pnpm host           # Local Host (dry-run only) on 127.0.0.1:43173
pnpm dev            # offline planning UI on http://localhost:5173
pnpm test           # Vitest run (unit + component)
pnpm test:watch     # Vitest watch mode
pnpm lint           # ESLint (flat config)
pnpm typecheck      # tsc --noEmit (strict)
pnpm build          # typecheck + production build into dist/
```

All four gates (lint, typecheck, test, build) must pass before every commit.

## Project layout

See [ARCHITECTURE.md](ARCHITECTURE.md) for the layering and the ownership
split with mavctl. The short version:

- `src/mission/` — pure Mission JSON v1 library (no React, no DOM);
- `src/vehicle/` — vehicle status types + deterministic mock state;
- `src/bridge/` — the only mavctl-facing layer; Mock by default,
  Node-only local client behind the argv dry-run invariant, plus a
  browser-safe fetch client for the Local Host;
- `src/host/` — the loopback-only Local Host (four `/api` routes,
  health/error envelopes, allowlisted mavctl runner);
- `src/components/`, `src/app/`, `src/hooks/` — React planning UI.

## Bridge modes

| Mode | What it does | Where it runs |
| --- | --- | --- |
| **Mock** (default) | deterministic status/telemetry + dry-run scenarios | browser only; no host or mavctl needed |
| **Local Dry-Run Mode** | host health/status/telemetry + `mavctl mission upload --confirm --dry-run --json` against a temp file | browser → same-origin `/api/*` → Vite proxy → loopback Local Host (`pnpm host`) → mavctl |

The UI always shows the active mode. Never mistake Mock for a live vehicle.

## Local Dry-Run Mode workflow

```bash
# terminal 1
pnpm host

# terminal 2
pnpm dev
```

Open `http://localhost:5173` and switch the bridge select to **Local
Dry-Run Mode**. The browser calls same-origin `/api/*`; `vite.config.ts`
proxies those requests to `http://127.0.0.1:43173`.

- Mock remains the default and works with no host and no mavctl.
- The host refuses non-loopback binds; only `127.0.0.1` / `::1` are
  accepted (default `127.0.0.1:43173`).
- Host environment variables: `NAVWEAVE_LOCAL_HOST`,
  `NAVWEAVE_LOCAL_PORT`, `NAVWEAVE_MAVCTL_BIN`.
- If the host is down, the UI shows `reason=local_host_unavailable` and the
  hint to start `pnpm host` or switch to Mock Mode.
- See [LOCAL_HOST_BRIDGE.md](LOCAL_HOST_BRIDGE.md) for the route and error
  contract.

### Codespaces / port forwarding

Codespaces is a development environment, not a real flight-control
environment.

- **Local Host port `43173`: never forward.**
- **Vite UI port (usually `5173`): Private Forward only.** Because Vite
  proxies `/api/*` to the Local Host, a Public `5173` would expose the four
  Local Host routes (including dry-run) to anyone with the URL.
- The Local Host always binds only `127.0.0.1` / `::1` inside the
  workspace. Never run `vite --host 0.0.0.0` (or `pnpm dev --host`).

## Testing notes

- Tests live in `tests/` and run in jsdom via Vitest; the host suites use
  `// @vitest-environment node` because they start a real loopback HTTP
  server;
- the spawn seam (`SpawnFunction`) is injected — the unit/integration suites
  never call the real mavctl binary;
- `tests/app.test.tsx` mocks `fetch` for Local Dry-Run Mode; no
  `child_process` is involved in the browser tests;
- clocks are faked where relevant; no sleeps.

## Publishing checklist (for maintainers)

Before creating any public artifact:

- `git status` clean; no stray files (`eeprom.bin`, `*.tlog`, `terrain/`,
  `logs/`, `.env`, `MAVCTL_HOME/` are gitignored but double-check);
- no tokens/keys anywhere in the tree;
- all four gates green.
