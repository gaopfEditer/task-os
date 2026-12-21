import assert from "node:assert/strict";
import test from "node:test";

import {
  appLabelFromExec,
  diffSnapshots,
  finalizeHour,
  hourKeyShanghai,
  mergeIntoHour,
  procKey,
  topAppsByDisk,
} from "./rollup.mjs";

test("procKey includes start time", () => {
  assert.equal(procKey({ pid: 1, startTime: 99, app: "a", diskWriteBytes: 0, memBytes: 0 }), "1:99");
});

test("appLabelFromExec groups helpers under .app", () => {
  assert.equal(
    appLabelFromExec("/Applications/Cursor.app/Contents/MacOS/Cursor"),
    "Cursor"
  );
  assert.equal(appLabelFromExec("/usr/sbin/cfprefsd"), "cfprefsd");
});

test("diffSnapshots attributes disk delta to processes", () => {
  const prev = {
    ts: "2026-12-21T08:00:00.000Z",
    diskWriteTotalBytes: 1000,
    processes: [
      { pid: 10, startTime: 1, app: "Cursor", diskWriteBytes: 100, memBytes: 50 },
      { pid: 20, startTime: 2, app: "Slack", diskWriteBytes: 200, memBytes: 80 },
    ],
  };
  const curr = {
    ts: "2026-12-21T08:05:00.000Z",
    diskWriteTotalBytes: 1600,
    processes: [
      { pid: 10, startTime: 1, app: "Cursor", diskWriteBytes: 400, memBytes: 120 },
      { pid: 20, startTime: 2, app: "Slack", diskWriteBytes: 250, memBytes: 90 },
    ],
  };
  const d = diffSnapshots(prev, curr);
  assert.equal(d.diskWriteDelta, 600);
  const cursor = d.perProc.find((r) => r.app === "Cursor");
  assert.ok(cursor);
  assert.equal(cursor.diskWriteDelta, 300);
});

test("hour rollup picks top disk writers", () => {
  const hour = { hourKey: "2026-12-21T09", diskWriteBytes: 0, apps: {}, samples: 0 };
  mergeIntoHour(hour, {
    diskWriteDelta: 1000,
    perProc: [
      { app: "Cursor", diskWriteDelta: 700, memBytes: 1e9 },
      { app: "Slack", diskWriteDelta: 200, memBytes: 5e8 },
    ],
  });
  mergeIntoHour(hour, {
    diskWriteDelta: 500,
    perProc: [{ app: "Slack", diskWriteDelta: 500, memBytes: 6e8 }],
  });
  const fin = finalizeHour(hour);
  assert.equal(fin.diskWriteBytes, 1500);
  assert.equal(fin.topDiskApps[0].app, "Cursor");
  assert.equal(fin.topDiskApps[0].diskWriteDelta, 700);
  assert.ok(topAppsByDisk(fin.topDiskApps.reduce((a, r) => ({ ...a, [r.app]: r }), {}))[0]);
});

test("hourKeyShanghai", () => {
  const key = hourKeyShanghai("2026-12-21T01:30:00.000Z");
  assert.match(key, /^\d{4}-\d{2}-\d{2}T\d{2}$/);
});