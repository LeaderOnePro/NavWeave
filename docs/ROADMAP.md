# NavWeave Roadmap

POC-first. Every step keeps the invariant: **NavWeave plans and reviews
missions; mavctl executes them safely.**

## v0 — Planning POC (this repository, initial scope)

- [x] Mission JSON v1 library (parse / validate / serialize / transforms)
- [x] Offline SVG mission canvas + waypoint editor
- [x] JSON preview, validation panel, import/export
- [x] Mock vehicle status (clearly labelled)
- [x] Bridge abstraction: Mock (default) + local dry-run (opt-in)

## v0.x — Planning depth

- [x] Local host bridge v0.1: loopback-only Node host (`src/host/`) that
      exposes `LocalMavctlClient` through four `/api` routes; browser-safe
      fetch client, Vite `/api` proxy, and Local Dry-Run Mode UI (see
      [LOCAL_HOST_BRIDGE.md](LOCAL_HOST_BRIDGE.md));
- [x] Client-only **Review downloaded mission** for saved
      `mavctl mission download --json` files: read-only canonical snapshot,
      `land` shown read-only, pure diff against the current planner; never
      applied to the planner and no mavctl/Local Host invocation
- [ ] Live `mission download` through Local Host (requires owner-reviewed
      allowlist/route expansion)
- [ ] Land item editing (lat/lon/alt + abort altitude) in the canvas —
      until then, imports containing `land` (or shapes other than
      `takeoff` → ≤ 98 `waypoint` → terminal `rtl`) are rejected explicitly
      rather than rewritten, so no item is silently lost
- [ ] Multiple saved plans in browser storage
- [ ] MapLibre adapter (offline tile strategy decided first)

## v1 — SITL planning loop

- [ ] Documented SITL dry-run workflow (user-installed mavctl + SITL)
- [ ] Operation display (`mavctl operation get`) read-only panel

## v1+ — Agent orchestration (deliberately deferred)

- Agent runtime integration (runtime choice deliberately open)
- Mission planning conversation flows
- No model emits MAVLink; the action space stays bounded to mavctl tools

Non-goals for any version: executing flight commands, non-dry-run upload,
public/remote Local Host exposure or broad CORS, online-only maps,
accounts/cloud, real-aircraft support claims.
