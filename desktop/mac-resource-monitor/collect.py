#!/usr/bin/env python3
"""每 5 分钟采集 Mac 资源与 vpn_guard 状态，写入 Application Support 目录。"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from proc_rusage import pid_executable, pid_rusage_v4  # noqa: E402


def data_dir() -> Path:
    override = os.environ.get("TASKOS_MAC_RESOURCE_DIR", "").strip()
    if override:
        return Path(override).expanduser()
    return Path.home() / "Library" / "Application Support" / "task-os-mac-resource"


SNAPSHOT_PREV = "snapshot_prev.json"
HOUR_ACC = "hour_accumulator.json"
LATEST = "latest.json"
HOURLY = "hourly.jsonl"
MAUSBOT_LATEST = "mausbot-latest.json"
VPN_LOG_DIR = Path.home() / "Library" / "Logs" / "vpn-guard"

VPN_EVENT_TYPES = frozenset(
    {
        "health",
        "node_try",
        "site_blocked",
        "fail_start",
        "fail_recover",
        "node_ok",
        "owner_change",
        "manual_clash",
        "memory_snapshot",
        "memory_alert",
    }
)


def proc_key(pid: int, start_time: float) -> str:
    return f"{pid}:{start_time}"


def app_label_from_exec(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return "unknown"
    base = s.rsplit("/", 1)[-1]
    if base.endswith(".app"):
        return base[: -len(".app")]
    m = re.search(r"/([^/]+\.app)/", s)
    if m:
        return m.group(1)[: -len(".app")]
    dot = base.rfind(".")
    if dot > 0:
        return base[:dot]
    return base or "unknown"


def diff_snapshots(prev: dict | None, curr: dict) -> dict:
    prev_map: dict[str, dict] = {}
    if prev and isinstance(prev.get("processes"), list):
        for p in prev["processes"]:
            prev_map[proc_key(int(p["pid"]), float(p["startTime"]))] = p
    disk_delta = 0
    if prev and isinstance(prev.get("diskWriteTotalBytes"), (int, float)):
        d = int(curr["diskWriteTotalBytes"]) - int(prev["diskWriteTotalBytes"])
        disk_delta = d if d > 0 else 0
    per_proc: list[dict] = []
    for p in curr.get("processes", []):
        key = proc_key(int(p["pid"]), float(p["startTime"]))
        old = prev_map.get(key)
        dw = int(p["diskWriteBytes"])
        mem = int(p["memBytes"])
        if old:
            dw = dw - int(old["diskWriteBytes"])
            if dw < 0:
                dw = 0
        if dw <= 0 and mem <= 0:
            continue
        per_proc.append({"key": key, "app": p["app"], "diskWriteDelta": dw, "memBytes": mem})
    return {"diskWriteDelta": disk_delta, "perProc": per_proc, "ts": curr["ts"]}


def accumulate_app(acc: dict, row: dict) -> None:
    app = row.get("app") or "unknown"
    if app not in acc:
        acc[app] = {"app": app, "diskWriteDelta": 0, "memBytes": 0}
    acc[app]["diskWriteDelta"] += int(row.get("diskWriteDelta") or 0)
    mem = int(row.get("memBytes") or 0)
    if mem > acc[app]["memBytes"]:
        acc[app]["memBytes"] = mem


def merge_into_hour(hour_acc: dict, delta: dict) -> None:
    hour_acc["diskWriteBytes"] = int(hour_acc.get("diskWriteBytes") or 0) + int(
        delta.get("diskWriteDelta") or 0
    )
    hour_acc["samples"] = int(hour_acc.get("samples") or 0) + 1
    apps = hour_acc.setdefault("apps", {})
    for row in delta.get("perProc") or []:
        accumulate_app(apps, row)


def top_apps(apps: dict, field: str, limit: int = 5) -> list:
    rows = [v for v in apps.values() if int(v.get(field) or 0) > 0]
    rows.sort(key=lambda r: int(r.get(field) or 0), reverse=True)
    return rows[:limit]


def finalize_hour(hour_acc: dict) -> dict:
    apps = hour_acc.get("apps") or {}
    return {
        "hourKey": hour_acc.get("hourKey"),
        "diskWriteBytes": int(hour_acc.get("diskWriteBytes") or 0),
        "samples": int(hour_acc.get("samples") or 0),
        "topDiskApps": top_apps(apps, "diskWriteDelta"),
        "topMemApps": top_apps(apps, "memBytes"),
    }


def hour_key_shanghai(iso_ts: str) -> str:
    from zoneinfo import ZoneInfo

    dt = datetime.fromisoformat(iso_ts.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m-%dT%H")


def run_text(cmd: list[str], timeout: int = 25) -> str:
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)
        return (out.stdout or "") + (out.stderr or "")
    except (OSError, subprocess.TimeoutExpired):
        return ""


def disk_write_total_bytes() -> int | None:
    text = run_text(["/usr/sbin/smartctl", "-a", "disk0"]) or run_text(["smartctl", "-a", "disk0"])
    if text:
        for line in text.splitlines():
            if "Data Units Written" in line:
                m = re.search(r"\[\s*(\d[\d,]*)\s*\]", line)
                if m:
                    return int(m.group(1).replace(",", "")) * 512
    top = run_text(["/usr/bin/top", "-l", "1", "-s", "0"])
    for line in top.splitlines():
        if line.strip().startswith("Disks:"):
            wr = re.search(r"(\d+[KMGTP]?)\s+write", line, re.I)
            if wr:
                return _parse_top_size(wr.group(1))
    return None


def _parse_top_size(s: str) -> int:
    s = s.strip().upper()
    mult = 1
    for suffix, m in (("T", 1024**4), ("G", 1024**3), ("M", 1024**2), ("K", 1024)):
        if s.endswith(suffix):
            mult = m
            s = s[: -len(suffix)]
            break
    try:
        return int(float(s) * mult)
    except ValueError:
        return 0


def memory_summary() -> dict:
    vm = run_text(["/usr/bin/vm_stat"])
    page_size = 4096
    m = re.search(r"page size of (\d+) bytes", vm)
    if m:
        page_size = int(m.group(1))

    def pages(label: str) -> int:
        hit = re.search(rf"^{re.escape(label)}:\s+(\d+)", vm, re.M)
        return int(hit.group(1)) if hit else 0

    return {
        "freeBytes": pages("Pages free") * page_size,
        "activeBytes": pages("Pages active") * page_size,
        "wiredBytes": pages("Pages wired down") * page_size,
        "compressedBytes": pages("Pages occupied by compressor") * page_size,
        "pressureSnippet": run_text(["/usr/bin/memory_pressure"]).strip()[:400],
        "swap": run_text(["/usr/sbin/sysctl", "-n", "vm.swapusage"]).strip(),
    }


def list_pids() -> list[int]:
    out = run_text(["/bin/ps", "-axo", "pid="])
    pids: list[int] = []
    for line in out.splitlines():
        line = line.strip()
        if line.isdigit():
            pids.append(int(line))
    return pids


def sample_processes() -> list[dict]:
    uid = os.getuid()
    rows: list[dict] = []
    for pid in list_pids():
        ru = pid_rusage_v4(pid)
        if not ru:
            continue
        dw, mem, start_abs = ru
        exe = pid_executable(pid)
        rows.append(
            {
                "pid": pid,
                "startTime": float(start_abs),
                "app": app_label_from_exec(exe or f"pid{pid}"),
                "diskWriteBytes": int(dw),
                "memBytes": int(mem),
                "uid": uid,
            }
        )
    return rows


def read_json(path: Path) -> Any:
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def append_jsonl(path: Path, row: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


def load_vpn_bundle(hour_key: str) -> dict:
    cur = read_json(VPN_LOG_DIR / "current-proxy.json")
    state = read_json(VPN_LOG_DIR / "state.json")
    events: list[dict] = []
    usage_path = VPN_LOG_DIR / "usage.jsonl"
    if usage_path.is_file():
        for line in usage_path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if ev.get("type") not in VPN_EVENT_TYPES:
                continue
            ts = str(ev.get("ts") or "")
            if ts and hour_key_shanghai(ts) == hour_key:
                events.append(ev)
    return {"currentProxy": cur, "state": state, "hourEvents": events[-80:]}


def attach_mausbot(hour_row: dict, dd: Path) -> None:
    ma = read_json(dd / MAUSBOT_LATEST)
    if ma and ma.get("hourKey") == hour_row.get("hourKey") and ma.get("conclusion"):
        hour_row["mausbot"] = {
            "status": "ok",
            "conclusion": ma.get("conclusion"),
            "generatedAt": ma.get("generatedAt"),
        }
    elif ma and ma.get("hourKey") == hour_row.get("hourKey"):
        hour_row["mausbot"] = {
            "status": ma.get("status") or "pending",
            "conclusion": None,
            "generatedAt": ma.get("generatedAt"),
        }
    else:
        hour_row["mausbot"] = {"status": "missing", "conclusion": None}


def read_hourly_tail(dd: Path, max_lines: int = 48) -> list[dict]:
    path = dd / HOURLY
    if not path.is_file():
        return []
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    out: list[dict] = []
    for line in lines[-max_lines:]:
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out


def main() -> int:
    if sys.platform != "darwin":
        print("collect.py 仅支持 macOS", file=sys.stderr)
        return 2
    now = datetime.now(timezone.utc)
    ts = now.isoformat().replace("+00:00", "Z")
    dd = data_dir()
    dd.mkdir(parents=True, exist_ok=True)

    disk_total = disk_write_total_bytes()
    if disk_total is None:
        disk_total = 0
    snap = {
        "ts": ts,
        "diskWriteTotalBytes": int(disk_total),
        "memory": memory_summary(),
        "processes": sample_processes(),
    }
    prev = read_json(dd / SNAPSHOT_PREV)
    delta = diff_snapshots(prev, snap)
    hk = hour_key_shanghai(ts)

    hour_acc = read_json(dd / HOUR_ACC) or {
        "hourKey": hk,
        "diskWriteBytes": 0,
        "apps": {},
        "samples": 0,
    }
    if hour_acc.get("hourKey") != hk:
        finished = finalize_hour(hour_acc)
        finished["vpn"] = load_vpn_bundle(str(hour_acc.get("hourKey")))
        attach_mausbot(finished, dd)
        append_jsonl(dd / HOURLY, finished)
        hour_acc = {"hourKey": hk, "diskWriteBytes": 0, "apps": {}, "samples": 0}

    merge_into_hour(hour_acc, delta)
    write_json(dd / HOUR_ACC, hour_acc)
    write_json(dd / SNAPSHOT_PREV, snap)

    current_hour = finalize_hour(hour_acc)
    current_hour["vpn"] = load_vpn_bundle(hk)
    attach_mausbot(current_hour, dd)

    latest = {
        "updatedAt": ts,
        "platform": "darwin",
        "currentSnapshot": {
            "diskWriteTotalBytes": snap["diskWriteTotalBytes"],
            "memory": snap["memory"],
            "processCount": len(snap["processes"]),
        },
        "currentHour": current_hour,
        "hourlyRecent": read_hourly_tail(dd),
        "vpn": load_vpn_bundle(hk),
        "mausbot": current_hour.get("mausbot"),
        "paths": {"dataDir": str(dd)},
    }
    write_json(dd / LATEST, latest)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
