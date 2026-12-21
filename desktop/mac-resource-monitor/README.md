# Mac 资源占用监控（Task OS 桌面看板）

本目录提供 **Mac 专用**采集脚本与 launchd 模板，数据写在仓库外的 `~/Library/Application Support/task-os-mac-resource/`，由桌面看板 tab「mac资源占用」通过 Tauri 只读命令展示。

## 数据文件

| 文件 | 说明 |
| --- | --- |
| `latest.json` | 最近快照、当前小时累计、VPN、`mausbot` 状态 |
| `hourly.jsonl` | 已结束的小时汇总（每行一条） |
| `mausbot-latest.json` | MausBot 结论（由 webhook 触发后写入；`pending`/`ok`/`missing`） |
| `snapshot_prev.json` | 上次 5 分钟快照（供差分） |
| `hour_accumulator.json` | 当前小时内的累加器 |

## 采集逻辑（每 5 分钟）

`collect.py` 会：

1. 读取 SSD 累计写入（`smartctl -a disk0`，失败则 `top` Disks 行）。
2. 对本用户可读进程调用 `proc_pid_rusage`（V4）得到累计磁盘写入与 `phys_footprint`。
3. 与上一快照做差；进程以 `pid + startTime` 识别，避免 PID 复用。
4. 按应用名聚合（`.app` 包名优先）。
5. 跨入新小时（上海时区）时将上一小时写入 `hourly.jsonl`，并入 `vpn_guard` 的 `current-proxy.json`、`state.json` 与本小时 `usage.jsonl` 事件。
6. 更新 `latest.json`。

不修改 `vpn_guard`；只读 `~/Library/Logs/vpn-guard/`。

## MausBot 结论如何回到看板

1. `trigger_mausbot_hourly.py` 每小时读取 `latest.json`，向 OpenMausBot「外部调用 MausBot」webhook POST 提示词（**不**把密钥写入仓库）。
2. webhook URL 来自仓库根目录 `data/mausbot-bot-bridge.local.json` 的 `webhookUrlLocal`（gitignore，示例见 `mausbot-bot-bridge.example.json`）。
3. 提示词要求 MausBot 将 JSON 结论写入 `~/Library/Application Support/task-os-mac-resource/mausbot-latest.json`。
4. 下次 `collect.py` 与看板刷新时读取该文件；若 `hourKey` 不匹配或文件仍为 `pending`，看板标明结论缺失但仍显示采集与 VPN 数据。

可选环境变量：`TASKOS_MAUSBOT_BRIDGE` 指向其它 bridge JSON；`OPENMAUS_WEBHOOK_SECRET` 在 URL 未含 `whsec_` 时作为 Bearer。

## 在 Mac 上安装 launchd

```bash
cd /path/to/task-os
./desktop/mac-resource-monitor/install-launchd.sh
```

- 采集：`com.taskos.mac-resource-collect`，每 300 秒。
- MausBot： `com.taskos.mac-resource-mausbot`，每小时第 3 分钟（避开整点采集高峰）。

日志：`~/Library/Logs/task-os-mac-resource/`。

调试：

```bash
export TASKOS_MAC_RESOURCE_DIR="$HOME/Library/Application Support/task-os-mac-resource"
python3 desktop/mac-resource-monitor/collect.py
python3 desktop/mac-resource-monitor/trigger_mausbot_hourly.py
```

## 重新构建桌面应用

```bash
cd desktop
npm install
npm run tauri:build   # 或 npm run tauri:dev
```

`build:frontend` 会把 `board-extras/mac-resource-tab.js` 打进 `dist/`。

## 测试（无需 Mac）

在 `desktop/` 目录：

```bash
npm test
```

包含 `rollup.test.mjs` 与 `mac-resource-tab.test.mjs`。