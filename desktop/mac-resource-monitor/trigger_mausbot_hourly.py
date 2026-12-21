#!/usr/bin/env python3
"""每小时通过 OpenMausBot webhook 请 MausBot 解读最新小时汇总并写入结论文件。"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent


def data_dir() -> Path:
    override = os.environ.get("TASKOS_MAC_RESOURCE_DIR", "").strip()
    if override:
        return Path(override).expanduser()
    return Path.home() / "Library" / "Application Support" / "task-os-mac-resource"


def bridge_config_path() -> Path:
    override = os.environ.get("TASKOS_MAUSBOT_BRIDGE", "").strip()
    if override:
        return Path(override).expanduser()
    return REPO_ROOT / "data" / "mausbot-bot-bridge.local.json"


def load_webhook_url() -> str:
    path = bridge_config_path()
    if not path.is_file():
        raise FileNotFoundError(f"缺少本地 bridge 配置：{path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    url = (data.get("webhookUrlLocal") or data.get("webhookUrl") or "").strip()
    if not url:
        raise ValueError("bridge 配置里没有 webhookUrlLocal")
    return url


def split_webhook(url: str) -> tuple[str, dict[str, str]]:
    """返回 (post_url, headers)；若 URL 已含 whsec_ 则不再重复加 Bearer。"""
    headers = {"Content-Type": "application/json"}
    if "whsec_" in url:
        return url, headers
    secret = os.environ.get("OPENMAUS_WEBHOOK_SECRET", "").strip()
    if secret:
        headers["Authorization"] = f"Bearer {secret}"
        headers["x-openmaus-secret"] = secret
    return url, headers


def hour_payload(latest: dict) -> dict:
    return {
        "hourKey": (latest.get("currentHour") or {}).get("hourKey"),
        "diskWriteBytes": (latest.get("currentHour") or {}).get("diskWriteBytes"),
        "topDiskApps": (latest.get("currentHour") or {}).get("topDiskApps"),
        "topMemApps": (latest.get("currentHour") or {}).get("topMemApps"),
        "vpn": latest.get("vpn"),
        "hourlyRecent": latest.get("hourlyRecent", [])[-6:],
    }


def build_prompt(summary: dict, out_file: Path) -> str:
    body = json.dumps(summary, ensure_ascii=False, indent=2)
    return (
        "你是 MausBot，正在做本机 Mac 资源小时复盘。\n"
        "请阅读以下 JSON（含 SSD 写入、内存占用最高的应用、vpn_guard 网络事件），"
        "用 2–4 句中文说明这一小时消耗 SSD 写入和内存最多的行为或应用，以及 VPN/代理是否异常。\n"
        "完成后请把结论写入本机文件（仅 JSON，不要 markdown 围栏）：\n"
        f"{out_file}\n"
        "格式：{\"hourKey\":\"...\",\"conclusion\":\"...\",\"generatedAt\":\"ISO-8601Z\"}\n"
        "hourKey 必须与输入一致。若无法写文件，请在回复里仍给出结论。\n\n"
        f"输入汇总：\n{body}"
    )


def post_webhook(url: str, payload: dict) -> int:
    post_url, headers = split_webhook(url)
    req = urllib.request.Request(
        post_url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            return int(resp.status)
    except urllib.error.HTTPError as e:
        return int(e.code)


def main() -> int:
    if sys.platform != "darwin":
        print("仅 macOS", file=sys.stderr)
        return 2
    dd = data_dir()
    latest_path = dd / "latest.json"
    if not latest_path.is_file():
        print("尚无 latest.json，请先运行 collect.py", file=sys.stderr)
        return 1
    latest = json.loads(latest_path.read_text(encoding="utf-8"))
    summary = hour_payload(latest)
    out_file = dd / "mausbot-latest.json"
    prompt = build_prompt(summary, out_file)
    try:
        url = load_webhook_url()
    except (OSError, ValueError, json.JSONDecodeError) as e:
        print(f"读取 webhook 配置失败: {e}", file=sys.stderr)
        return 1

    pending = {
        "hourKey": summary.get("hourKey"),
        "requestedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "status": "pending",
    }
    dd.mkdir(parents=True, exist_ok=True)
    out_file.write_text(json.dumps(pending, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    status = post_webhook(url, {"message": prompt, "text": prompt})
    marker = dd / "mausbot-request.json"
    marker.write_text(
        json.dumps(
            {
                "requestedAt": pending["requestedAt"],
                "hourKey": pending["hourKey"],
                "httpStatus": status,
                "expectedConclusionFile": str(out_file),
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    if status not in (200, 202, 204):
        print(f"webhook 返回 HTTP {status}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
