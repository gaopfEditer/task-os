#!/usr/bin/env bash
# 在 Mac 上将采集与 MausBot 触发任务装入 launchd（不自动执行 sudo）。
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HOME_DIR="${HOME}"
LOG_DIR="${HOME_DIR}/Library/Logs/task-os-mac-resource"
AGENT_DIR="${HOME_DIR}/Library/LaunchAgents"
mkdir -p "$LOG_DIR" "$AGENT_DIR"

render() {
  local src="$1" dst="$2"
  sed -e "s|__TASKOS_REPO__|${REPO_ROOT}|g" -e "s|__HOME__|${HOME_DIR}|g" "$src" >"$dst"
}

render "${REPO_ROOT}/desktop/mac-resource-monitor/launchd/com.taskos.mac-resource-collect.plist" \
  "${AGENT_DIR}/com.taskos.mac-resource-collect.plist"
render "${REPO_ROOT}/desktop/mac-resource-monitor/launchd/com.taskos.mac-resource-mausbot.plist" \
  "${AGENT_DIR}/com.taskos.mac-resource-mausbot.plist"

launchctl bootout "gui/$(id -u)/com.taskos.mac-resource-collect" 2>/dev/null || true
launchctl bootout "gui/$(id -u)/com.taskos.mac-resource-mausbot" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "${AGENT_DIR}/com.taskos.mac-resource-collect.plist"
launchctl bootstrap "gui/$(id -u)" "${AGENT_DIR}/com.taskos.mac-resource-mausbot.plist"
launchctl enable "gui/$(id -u)/com.taskos.mac-resource-collect"
launchctl enable "gui/$(id -u)/com.taskos.mac-resource-mausbot"
echo "已安装。可手动试跑："
echo "  python3 ${REPO_ROOT}/desktop/mac-resource-monitor/collect.py"
echo "数据目录：~/Library/Application Support/task-os-mac-resource/"
