import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("serve-with-market-proxy uses curl on unix and curl.exe on Windows", () => {
  const src = readFileSync(new URL("./serve-with-market-proxy.mjs", import.meta.url), "utf8");
  assert.match(src, /const CURL_BIN = process\.platform === "win32" \? "curl\.exe" : "curl"/);
  assert.match(src, /execFileAsync\(CURL_BIN,/);
  assert.doesNotMatch(src, /execFileAsync\("curl\.exe"/);
});