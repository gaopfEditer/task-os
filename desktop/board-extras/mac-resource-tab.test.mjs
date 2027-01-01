import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

function loadMacResourceApi() {
  const code = readFileSync(new URL("./mac-resource-tab.js", import.meta.url), "utf8");
  const sandbox = { window: {}, globalThis: {} };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: "mac-resource-tab.js" });
  return sandbox.TaskOsMacResource;
}

test("mac-resource-tab renders sample latest payload", () => {
  const api = loadMacResourceApi();
  const sample = {
    updatedAt: "2026-12-21T08:00:00Z",
    currentHour: {
      hourKey: "2026-12-21T16",
      diskWriteBytes: 5e9,
      topDiskApps: [{ app: "Cursor", diskWriteDelta: 3e9 }],
      topMemApps: [{ app: "Slack", memBytes: 1.2e9 }],
      mausbot: { status: "ok", conclusion: "主要是 Cursor 索引导致写入。", generatedAt: "2026-12-21T08:05:00Z" },
    },
    vpn: { currentProxy: { port: 7890, owner: "clash", ok: true }, state: {}, hourEvents: [] },
    mausbot: { status: "ok", conclusion: "主要是 Cursor 索引导致写入。" },
    hourlyRecent: [
      { hourKey: "2026-12-21T15", diskWriteBytes: 2e9 },
      { hourKey: "2026-12-21T16", diskWriteBytes: 5e9 },
    ],
    currentSnapshot: { memory: { activeBytes: 1e9, wiredBytes: 2e8, compressedBytes: 3e8 } },
  };
  const host = { innerHTML: "" };
  api.renderDesktopPayload(host, sample, "");
  assert.match(host.innerHTML, /Cursor/);
  assert.match(host.innerHTML, /7890/);
  assert.match(host.innerHTML, /Cursor 索引/);
});

test("mergeHourly dedupes by hourKey", () => {
  const api = loadMacResourceApi();
  const merged = api.mergeHourly({ hourlyRecent: [{ hourKey: "a", diskWriteBytes: 1 }] }, '{"hourKey":"a","diskWriteBytes":9}\n{"hourKey":"b","diskWriteBytes":2}\n');
  assert.equal(merged.length, 2);
  assert.equal(merged.find((r) => r.hourKey === "a").diskWriteBytes, 9);
});