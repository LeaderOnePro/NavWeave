# NavWeave Map Planning POC v1 — Handoff

- Date: 2026-12-25
- Branch: `feat/map-planning-poc-v1`
- Base: `8782cbe` (`origin/main`, Merge pull request #3)
- Status: implementation, tests, and docs complete; handoff commit pushed and PR opened.
- Scope: Map Planning POC v1 only. No real mavctl / MAVLink / SITL / flight execution.
- Handoff publication: `feat/map-planning-poc-v1` pushed to `origin`; PR #5 opened for review. The status notes in sections 8–10 and 13 describe the branch state immediately before handoff publication.

## 1. 技术栈与地图模式

- 技术栈：React 18、TypeScript strict、Vite 6、Vitest 4、Testing Library、Leaflet `^1.9.4`、react-leaflet `^4.2.1`、`@types/leaflet`。
- 地图模式：
  - **默认离线模式**：本地坐标网格 / SVG 画布，不依赖网络或瓦片服务。
  - **显式 opt-in 在线瓦片模式**：仅使用公开 OpenStreetMap tile URL，无 API key、无预取、无批量缓存、无商业地图 SDK。
  - 瓦片加载失败时自动回退到离线画布，并显示 `"Online tiles unavailable; using offline canvas."`。
- 参考原点优先级已实现：
  1. Local Mode 且存在 `home_position` → mavctl home。
  2. Mock Mode → Canberra SITL home。
  3. 无 home → 固定 mock origin，并明确标注来源。
- 未请求浏览器 geolocation，也未加入任何地理定位权限。

## 2. 离线 canvas / Leaflet adapter 状态

- `src/map/OfflinePlanningCanvas.tsx`：默认画布，支持网格、点击添加航点、航点标记与编号、路线预览、选中、拖拽、删除选中航点、home / vehicle 标记、区域标注、缩放、居中 home、适配路线和坐标读数。
- `src/map/LeafletPlanningMap.tsx`：Leaflet 适配层，支持点击添加、拖拽更新 lat/lon、路线 polyline、home / vehicle marker、区域 polygon、居中、适配路线和坐标读数；在线瓦片仅在显式开启时挂载。
- `src/map/PlanningMap.tsx`：统一入口，默认离线模式；显示精确提示 `"Online tiles are optional and may require network access."`；包含区域标注开关、清除按钮及精确说明 `"Area annotation is not a survey planner and is not uploaded."`。
- 边界保持：`src/mission/`、`src/bridge/` 不导入 Leaflet；地图组件不调用 mavctl；浏览器端无 Node built-ins。

## 3. Planner 交互能力

- 地图点击添加航点：缺少结构时自动创建 `takeoff` / `rtl` 骨架，并将新航点插入 `rtl` 之前，使用全局高度和稳定 UUID。
- 选中与编辑：地图标记和列表行联动高亮，支持编辑 lat / lon / altitude / hold / radius。
- 拖拽：更新 lat / lon 并同步 Mission JSON 预览，不改变 takeoff / rtl 语义。
- 删除：仅允许删除普通航点，不能删除 takeoff / rtl；删除最后一个普通航点后保留最小合法结构并显示 `"Mission has no waypoint items."`。
- 重排：仅普通航点可重排，边界按钮禁用。
- 全局高度：更新 takeoff 和全部普通航点高度；不自动修改已有 land。
- 规划区域：至少 3 个点后显示 polygon，仅 UI 状态，不序列化进 Mission JSON；不生成 coverage / lawnmower 路线。

## 4. Mission JSON v1 保证

- 导出和 dry-run 共用同一 canonical `createMissionFromPlannerState` 序列化。
- 未放宽 validator；UI 操作在写入 planner state 前校验经纬度、高度、hold、radius 和航点数量上限（`MAX_PLANNER_WAYPOINTS = 98`）。
- 非法导入会显示错误，不覆盖当前有效 planner 状态，也不会进入 dry-run。
- 无效 mission 不会调用 bridge；规划区域不会进入 Mission JSON。
- 现有 Mission JSON v1 schema 与边界测试保持通过。

## 5. Vehicle/health 信息面

- 展示：连接状态、armed、flight mode、GPS fix、home、当前位置、相对高度、电池、health estimator 状态、prearm 诊断、mission current / total / state。
- Health freshness 显示为 `fresh` / `stale` / `never observed`，并显示 age；不给出 healthy / ready 结论。
- Local Host 不可用时保持 unknown / never observed，不伪造实时数据。
- Local 模式通过 `/api/mavctl/status` 和 `/api/mavctl/telemetry` 读取，支持手动刷新，无高频轮询。
- Mock Mode 支持 health observed / stale / unknown 等状态切换。
- 未新增任何飞行控制按钮。

## 6. Dry-run UX

- 校验错误优先展示，并在存在 validation issues 时阻止 dry-run。
- Mock 和 Local 模式均展示 result、checks、reason、message、hint、exit code。
- Local 模式明确显示 `"No mission will be uploaded. No vehicle state will change."`。
- 保留原有 Local Dry-Run 安全提示与确认流程。
- 导出和 dry-run 使用同一 canonical Mission JSON。

## 7. 测试与门禁

最终执行结果：

- `pnpm test`：**11 个测试文件、146 个测试全部通过**
- `pnpm run lint`：通过
- `pnpm run typecheck`：通过
- `pnpm run build`：通过，Vite 构建 97 modules

新增/覆盖测试包括：

- `tests/mapGeo.test.ts`
- `tests/offlinePlanningCanvas.test.tsx`
- `tests/planningMap.test.tsx`
- `tests/plannerInteractions.test.tsx`
- `tests/vehicleStatusPanel.test.tsx`
- `tests/dryRunPanel.test.tsx`
- 既有 Local Host / bridge / mission 安全测试全部保留并通过。

## 8. Local commits

分支：`feat/map-planning-poc-v1`，基于 `origin/main`（`8782cbe`）。

```text
ff65d39 docs(map): document offline-first map planning POC
98d4d54 test(map): cover spatial mission planning interactions
32d9df1 feat(ui): integrate map planning workspace
04eab9c feat(planner): add spatial waypoint and area planning state
f8500e2 feat(map): add optional Leaflet tile adapter
ca7fdb5 feat(map): add offline-first planning map component
fdf1eba chore(map): add Leaflet planning dependencies
```

## 9. Git status

- 当前分支：`feat/map-planning-poc-v1`
- `git status --short`：**空（working tree clean）**
- 未 push。
- 未创建 PR。
- 未 merge。
- 备份分支保留：`backup/map-planning-poc-v1-start`。

## 10. 安全审计

执行了要求的两个命令：

### 跟踪文件审计

```bash
git ls-files | grep -Ei '(\.env|secret|token|credential|api.?key|mav\.tlog|eeprom\.bin|terrain|logs/|node_modules|dist/|coverage/)' || true
```

结果：**无匹配输出**。未提交 `.env`、密钥、token、日志、tlog、EEPROM、terrain、`node_modules`、`dist` 或 coverage 文件。

### 禁止模式 grep 审计

```bash
git grep -nE '(child_process|execFile|spawn|shell:|pymavlink|MAV_CMD|mavctl (arm|disarm|takeoff|land|rtl|mode|mission start|mission clear))' -- ':!node_modules' || true
```

结果：匹配项仅为：

- 文档中的安全规则与禁止事项说明；
- 既有 `src/bridge/LocalMavctlClient.ts` 的受控 `spawn` 边界；
- 既有 Local Host runner / tests 的注入式 `SpawnFunction` 和 mock 测试；
- `pnpm-lock.yaml` 中的 `cross-spawn` 依赖条目。

本轮新增的地图 / planner / 状态面板代码未引入新的进程调用、mavctl 调用、pymavlink 或飞行命令。未新增 Local Host allowlist endpoint，dry-run-only 与 loopback-only 边界未放宽。

## 11. 未完成项

按本轮范围明确未实现：

- 真实 `mission upload` / `mission start` UI；
- survey planner / coverage / lawnmower 路线；
- 地图搜索；
- 完整在线地图产品；
- Agent / LLM / RL；
- 真实 mavctl、SITL、MAVLink 或真实飞控执行；
- 未额外执行人工浏览器 dev-server smoke；本轮以自动化测试和构建验证为准。

## 12. 下一步建议

1. 先 review 当前 `feat/map-planning-poc-v1` 分支的本地提交。
2. 云端 Agent 继续在此分支 / PR 上新增小步 Conventional Commits，并保持四个门禁通过。
3. 后续若继续方向 1，可优先考虑：地图交互可用性细节、Mission JSON 导入/导出体验、以及更丰富的离线地图图层；真实执行能力仍应保持在安全边界之外。

## 13. 明确确认

- no real mavctl command
- no MAVLink
- no SITL
- no flight command
- no non-dry-run upload/start
- no push / PR / merge / tag / release

本轮未执行任何真实 `mavctl` 命令，未启动 daemon / SITL，未连接 MAVLink，未调用 arm / disarm / takeoff / land / rtl / mode，未调用 `mission upload`（包括真实 dry-run）、`mission clear` 或 `mission start`，未修改 mavctl 或 ArduPilot 仓库。

## Handoff notes for the cloud agent

- Continue from `feat/map-planning-poc-v1`; keep `src/mission/` and `src/bridge/` free of Leaflet imports.
- Map interactions must remain planner-state-only; never add real mavctl or MAVLink execution paths.
- Local Host remains loopback-only and dry-run-only; do not widen the mavctl allowlist or add endpoints without owner review.
- Run before every commit: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
- Preserve the existing exact UI strings for tile warning, area annotation note, and Local Dry-Run assurance.
