# NavWeave

**NavWeave 是面向 MAVLink 工作流的地图优先任务规划 Harness。**

```text
NavWeave 负责任务规划与预览；
mavctl 负责安全执行。
```

NavWeave 是 [mavctl](https://github.com/LeaderOnePro/mavctl)（headless、
Agent 优先的 ArduPilot 地面站 CLI）的独立规划端伴生项目。NavWeave 拥有
规划侧：地图风格的画布式任务编辑、Mission JSON v1 校验、预览与导出。
mavctl 拥有执行侧：MAVLink、安全护栏、mission 线路协议与载具安全。

```text
┌──────────────────────────────┐
│  NavWeave（本仓库）           │
│  规划 · 校验 · 预览 ·         │
│  导出 · dry-run 审阅          │
└──────────────┬───────────────┘
               │  Mission JSON v1 文件 / mavctl dry-run（显式开启）
               ▼
┌──────────────────────────────┐
│  mavctl CLI + daemon         │
│  护栏 · MAVLink · ACK        │
└──────────────┬───────────────┘
               ▼
┌──────────────────────────────┐
│  ArduPilot 载具               │
└──────────────────────────────┘
```

## 状态：POC（v1），地图规划 + 仅 Mock/SITL dry-run

| 已实现 | 未实现 |
| --- | --- |
| 离线优先坐标规划地图（局部 ENU 网格、home/vehicle/waypoint 标记、路线预览、缩放/适配路线） | 真实 upload/start UI、mission clear 或任何飞行控制命令 |
| 点击添加、选中、拖拽、删除、重排航点；全局高度 + 单航点 hold / acceptance radius 编辑 | 区域 survey / polygon 覆盖路线 / 割草机路径 |
| 仅 UI 的 planning area 标注（不写入 Mission JSON、不上传） | 地图搜索 / 完整在线地图产品 |
| 可选 OpenStreetMap 瓦片层（显式 opt-in；默认与回退均为离线画布） | 商业地图 SDK、地图 API key、瓦片预抓取/缓存 |
| 与 mavctl 规则一致的 Mission JSON v1 校验 | MAVLink 线路编码（永远不做——线路归 mavctl） |
| JSON 预览 + 导入/导出（`mission.json`） | 基于 health 的 gating、agent 聊天 / LLM / RL 集成 |
| mavctl dry-run 校验桥（默认 Mock；Local Dry-Run Mode 经回环 Local Host） | 公网/远程暴露 Local Host、宽泛 CORS |
| 仅回环 Local Host（`pnpm host`）：`/api/health`、status、telemetry、dry-run；其余 404/405 | 多用户、登录、数据库、云部署 |
| 载具/health 信息面板（freshness 显示 fresh / stale / never observed；Mock 切换） | 任何形式的真机支持 |
| 每屏可见的安全横幅，包含精确的 Local Dry-Run 警告 | — |

## 安全声明

- **NavWeave 不直接说 MAVLink**，也不 import pymavlink。
- **NavWeave 不控制真实飞机。** POC 仅面向 mock 数据与 SITL 规划工作流。
- **NavWeave v1 不执行 upload/start。** 它导出 Mission JSON v1，并且只能
  通过显式开启的本地桥做 **dry-run 校验**。执行永远属于 mavctl。
- **地图是规划 UI，不是执行 UI。** 点击、拖拽与标注只读写 planner state。
  Planning area 标注仅用于 UI：它不是 survey planner，不写入 Mission JSON，
  也不会被上传。
- **Local Host 仅绑定回环地址且仅 dry-run。** 默认 `127.0.0.1:43173`（或
  `::1`），仅开放四个 `/api` 路由，不发送 CORS 头，并拒绝非回环浏览器
  Origin。绝不可暴露到公网接口。
- mavctl 的护栏、ACK 处理与 mission 协议是安全权威；NavWeave 刻意不
  重新实现其中任何一部分。

## Map Planning POC v1

- **默认离线优先。** 主规划界面是离线坐标画布（局部 ENU-like 网格），包含
  home、当前载具、航点、路线预览、planning area 标注与缩放/适配路线控件；
  不依赖网络，也不请求浏览器定位权限。
- **可选在线瓦片。** UI 可显式开启公共 OpenStreetMap 瓦片（显示
  `Online tiles are optional and may require network access.`）。不使用任何
  地图 API key/token，不预抓取或批量缓存瓦片；瓦片加载失败自动退回离线画布。
- **参考原点。** Local Dry-Run Mode 有 Local Host `mavctl` home 时使用它；
  Mock Mode 使用 Canberra SITL home；无 home 时使用明确标注的固定 mock
  origin。
- **Mission JSON v1 仍是权威数据模型。** UI 操作不会让 planner 进入
  Mission JSON v1 非法状态；删除最后一个航点仍保留 `takeoff` + `rtl`，并显示
  `Mission has no waypoint items.`（dry-run 时仍由 mavctl 重新校验）。

## 界面（ASCII 示意）

```text
┌ NavWeave — Mission Planning ──────────────────────────────────────┐
│ ⚠ Mock / SITL planning only. NavWeave does not execute flight …   │
│                          │  Vehicle: Mode Mock · connected ·      │
│   ┌──────────────────┐   │  GUIDED · rtk_fixed                    │
│   │ 坐标网格          │   │  Home: -35.3632, 149.1652              │
│   │  ▲ home          │   │                                        │
│   │   o──o 航点       │   │  航点列表                               │
│   │   ╲│  航线折线     │   │   1 takeoff  alt 10 m        [↑][↓][×] │
│   │    o o           │   │   2 waypoint alt 10 m hold 0 [↑][↓][×] │
│   └──────────────────┘   │   3 rtl                                │
│  点击网格 = 添加航点       │  [导出 mission.json] [Dry-run ▶]       │
└──────────────────────────┴──┴───────────────────────────────┴─────┘
```

## Mission JSON v1 示例

NavWeave 生成的正是 mavctl 消费的格式：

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

校验规则与 mavctl 的 Mission JSON v1 一致（takeoff 必须在最前、
`land`/`rtl` 终止、最多 100 项、严格字段集、数值范围有限）。

## 本地开发

需要 Node 20+ 与 [pnpm](https://pnpm.io)。

```bash
pnpm install
pnpm host        # Local Host（仅 dry-run）监听 127.0.0.1:43173
pnpm dev         # 离线规划 UI：http://localhost:5173（Mock Mode）
pnpm test        # Vitest 单元/组件测试
pnpm lint        # ESLint（flat config）
pnpm typecheck   # tsc --noEmit（strict）
pnpm build       # typecheck + 生产构建
```

默认桥模式为 **Mock**——不会调用 mavctl 二进制，也不需要 host。地图默认
使用离线坐标画布；在线 OpenStreetMap 瓦片需要在地图工具栏中显式开启，加载
失败会自动退回离线画布。若要用本地 mavctl 审阅任务（仅 dry-run），在另一个
终端启动 Local Host（`pnpm host`），然后在 bridge 面板显式开启
**Local Dry-Run Mode**。浏览器只请求同源 `/api/*`，由 Vite 代理到回环 host。
host 只会对临时 `mission.json`（0600，随后删除）运行
`mavctl mission upload <temp-file> --confirm --dry-run --json`。任何内容
都不会被上传。host 不可用时 UI 显示 `reason=local_host_unavailable`。

路由、错误与绑定契约见 [docs/LOCAL_HOST_BRIDGE.md](docs/LOCAL_HOST_BRIDGE.md)。

## Local Host 桥

Local Host 是一个小型 Node 进程，把现有的 dry-run-only
`LocalMavctlClient` 暴露给浏览器：

```text
GET  /api/health
GET  /api/mavctl/status
GET  /api/mavctl/telemetry
POST /api/mavctl/mission/dry-run      body: {"mission": <Mission JSON v1>}
```

其余路由一律 404/405。host 仅绑定 `127.0.0.1` / `::1`（默认
`127.0.0.1:43173`），不发送 CORS 头，并拒绝非回环浏览器 Origin。浏览器
bundle 绝不 import `node:child_process` 或其他 Node 内置模块；只有 host
进程 import `LocalMavctlClient`。

**Codespaces / 端口转发：** Codespaces 是开发环境，不是真实飞控环境。
Vite UI 端口（通常 `5173`）只能以 **Private** 方式 Forward，绝不能设为
Public；Local Host 端口 `43173` 不得 Forward。Local Host 永远只绑定
`127.0.0.1` / `::1`；不要运行 `vite --host 0.0.0.0`（或
`pnpm dev --host`）。

## 与 mavctl 的关系

- mavctl 是执行层，也是 schema 权威（见 [MAVCTL_CONTRACT.md](docs/MAVCTL_CONTRACT.md)）。
- NavWeave 把 mavctl CLI 当作外部进程消费——从不链接 mavctl 代码、从不
  打开 MAVLink 连接、从不 import pymavlink。
- Local Host 是唯一调用 mavctl 的进程；浏览器只通过 Vite `/api` 代理
  使用同源 `fetch`。
- mavctl 不存在时，NavWeave 在 Mock Mode 下仅用本地校验继续工作。

## 开发工作流

命令、目录结构与 bridge 模式矩阵见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

## 许可证

MIT — 见 [LICENSE](LICENSE)。
