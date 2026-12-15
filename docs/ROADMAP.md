# NavWeave Roadmap

POC-first. Every step keeps the invariant: **NavWeave plans and reviews
missions; mavctl executes them safely.**

## Completed

- [x] **Mission JSON v1 planning model** — parse / validate / serialize /
  planner-state transforms mirroring mavctl's rules (takeoff-first, terminal
  `land`/`rtl`, strict fields, finite ranges, ≤ 100 items).
- [x] **Offline-first map planning POC** — local ENU-like coordinate canvas
  (home / current vehicle / waypoint markers, route preview, click-to-add,
  select, drag, delete, reorder, global altitude, planning area annotation
  UI-only); optional OpenStreetMap tile layer is explicit opt-in and falls
  back to the offline canvas on tile failure; no map API keys, no geolocation,
  no survey/coverage route.
- [x] **Local dry-run bridge** — loopback-only Local Host (`src/host/`,
  `127.0.0.1:43173`, four `/api` routes, unified error envelope), browser-safe
  fetch client, Vite `/api` proxy, Local Dry-Run Mode UI, exact mavctl argv
  allowlist (`status --json`, `telemetry --json`, dry-run `mission upload`
  only).
- [x] Vehicle/health planning info panel with honest freshness display
  (`fresh` / `stale` / `never observed`) and Mock state toggles.
- [x] JSON preview, validation errors, import/export, canonical serialization.
- [x] Safety banner on every screen, including the exact Local Dry-Run warning.

## Not implemented

- [ ] Real upload/start UI or any flight command (`arm`, `disarm`, `takeoff`,
  `land`, `rtl`, `mode`, non-dry-run `mission upload`, `mission clear`,
  `mission start`) — never in NavWeave's planning POC; mavctl executes.
- [ ] Survey planner / polygon coverage / lawnmower route generation.
- [ ] Map search / satellite imagery / full online map product.
- [ ] Agent / LLM / RL orchestration.
- [ ] Multiple saved plans in browser storage.
- [ ] `mission download` read-only display and diff against the current plan.
- [ ] Land item editing (lat/lon/alt + abort altitude) in the canvas.
- [ ] SITL planning dry-run loop (user-installed mavctl + SITL, documented
  separately; no daemon/SITL management in NavWeave).
- [ ] Operation display (`mavctl operation get`) read-only panel.

## Later candidates

| Step | Depends on |
| --- | --- |
| `mission download` display + diff vs current plan | read-only bridge extension |
| Land item editing | Mission JSON planner extension |
| SITL planning dry-run loop (user-driven) | mavctl + SITL installed by the user |
| Operation display (`mavctl operation get`) | mavctl execution flows (out of NavWeave's hands) |

Non-goals for any version: executing flight commands, non-dry-run upload,
public/remote Local Host exposure or broad CORS, online-only maps, map API
keys/tokens, survey/coverage planners, accounts/cloud, real-aircraft support
claims.
