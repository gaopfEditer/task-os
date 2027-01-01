/**
 * Pure rollup helpers for 5-minute snapshots → hourly buckets.
 * Tested under Node; collect.py mirrors the same rules on macOS.
 */

/** @typedef {{ pid: number, startTime: number, app: string, diskWriteBytes: number, memBytes: number }} ProcSample */
/** @typedef {{ ts: string, diskWriteTotalBytes: number, processes: ProcSample[] }} Snapshot */

/**
 * Stable process key: pid alone is not enough on long-running hosts.
 * @param {ProcSample} p
 */
export function procKey(p) {
  return `${p.pid}:${p.startTime}`;
}

/**
 * Normalize macOS process path/name to an application label.
 * @param {string} raw
 */
export function appLabelFromExec(raw) {
  const s = String(raw || "").trim();
  if (!s) return "unknown";
  const base = s.split("/").pop() || s;
  if (base.endsWith(".app")) return base.replace(/\.app$/, "");
  if (s.includes(".app/")) {
    const m = s.match(/\/([^/]+\.app)\//);
    if (m) return m[1].replace(/\.app$/, "");
  }
  return base.replace(/\.[^.]+$/, "") || base;
}

/**
 * Delta disk/memory per process between two snapshots.
 * Negative deltas (counter reset) are treated as 0.
 * @param {Snapshot|null|undefined} prev
 * @param {Snapshot} curr
 */
export function diffSnapshots(prev, curr) {
  const prevMap = new Map();
  if (prev && Array.isArray(prev.processes)) {
    for (const p of prev.processes) prevMap.set(procKey(p), p);
  }
  const perProc = [];
  let diskWriteDelta = 0;
  if (prev && typeof prev.diskWriteTotalBytes === "number" && typeof curr.diskWriteTotalBytes === "number") {
    const d = curr.diskWriteTotalBytes - prev.diskWriteTotalBytes;
    diskWriteDelta = d > 0 ? d : 0;
  }
  for (const p of curr.processes) {
    const key = procKey(p);
    const old = prevMap.get(key);
    let dw = p.diskWriteBytes;
    let mem = p.memBytes;
    if (old) {
      dw = p.diskWriteBytes - old.diskWriteBytes;
      mem = p.memBytes;
      if (dw < 0) dw = 0;
      if (mem < 0) mem = 0;
    }
    if (dw <= 0 && mem <= 0) continue;
    perProc.push({
      key,
      app: p.app,
      diskWriteDelta: dw,
      memBytes: mem,
    });
  }
  return { diskWriteDelta, perProc, ts: curr.ts };
}

/**
 * @param {Record<string, { diskWriteDelta: number, memBytes: number, app: string }>} acc
 * @param {{ app: string, diskWriteDelta: number, memBytes: number }} row
 */
export function accumulateApp(acc, row) {
  const app = row.app || "unknown";
  if (!acc[app]) acc[app] = { app, diskWriteDelta: 0, memBytes: 0 };
  acc[app].diskWriteDelta += row.diskWriteDelta || 0;
  if ((row.memBytes || 0) > acc[app].memBytes) acc[app].memBytes = row.memBytes;
}

/**
 * @param {Record<string, { diskWriteDelta: number, memBytes: number, app: string }>} acc
 * @param {number} limit
 */
export function topAppsByDisk(acc, limit = 5) {
  return Object.values(acc)
    .filter((r) => r.diskWriteDelta > 0)
    .sort((a, b) => b.diskWriteDelta - a.diskWriteDelta)
    .slice(0, limit);
}

export function topAppsByMem(acc, limit = 5) {
  return Object.values(acc)
    .filter((r) => r.memBytes > 0)
    .sort((a, b) => b.memBytes - a.memBytes)
    .slice(0, limit);
}

/**
 * Merge interval deltas into hour accumulator.
 * @param {{ hourKey: string, diskWriteBytes: number, apps: Record<string, { app: string, diskWriteDelta: number, memBytes: number }>, samples: number }} hourAcc
 * @param {{ diskWriteDelta: number, perProc: Array<{ app: string, diskWriteDelta: number, memBytes: number }> }} delta
 */
export function mergeIntoHour(hourAcc, delta) {
  hourAcc.diskWriteBytes += delta.diskWriteDelta || 0;
  hourAcc.samples = (hourAcc.samples || 0) + 1;
  for (const row of delta.perProc) accumulateApp(hourAcc.apps, row);
}

/**
 * Shanghai-local hour key YYYY-MM-DDTHH (no timezone suffix; label only).
 * @param {string} isoTs
 */
export function hourKeyShanghai(isoTs) {
  const d = new Date(isoTs);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(d);
  const g = (t) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}`;
}

/** @param {import('node:fs').PathLike} _path unused — docs only */
export function emptyHourBucket(hourKey) {
  return { hourKey, diskWriteBytes: 0, apps: {}, samples: 0, memPeakByApp: {} };
}

/**
 * Finalize hour bucket for persistence.
 * @param {{ hourKey: string, diskWriteBytes: number, apps: Record<string, { app: string, diskWriteDelta: number, memBytes: number }>, samples: number }} hourAcc
 */
export function finalizeHour(hourAcc) {
  const apps = hourAcc.apps || {};
  return {
    hourKey: hourAcc.hourKey,
    diskWriteBytes: hourAcc.diskWriteBytes || 0,
    samples: hourAcc.samples || 0,
    topDiskApps: topAppsByDisk(apps),
    topMemApps: topAppsByMem(apps),
    vpn: null,
    mausbot: { status: "pending", conclusion: null },
  };
}