const test = require("node:test");
const assert = require("node:assert/strict");
const { clearGatewayUiCache } = require("../src/gateway-ui-cache");

test("clears cached Gateway UI assets without clearing authentication storage", async () => {
  const calls = [];
  const electronSession = {
    async clearCache() { calls.push(["clearCache"]); },
    async clearStorageData(options) { calls.push(["clearStorageData", options]); }
  };

  await clearGatewayUiCache(electronSession, "http://127.0.0.1:18790/");

  assert.deepEqual(calls, [
    ["clearCache"],
    ["clearStorageData", {
      origin: "http://127.0.0.1:18790",
      storages: ["serviceworkers", "cachestorage"]
    }]
  ]);
  assert.equal(JSON.stringify(calls).includes("cookies"), false);
  assert.equal(JSON.stringify(calls).includes("localstorage"), false);
});

test("does not clear caches for malformed Gateway URLs", async () => {
  let called = false;
  const electronSession = {
    async clearCache() { called = true; },
    async clearStorageData() { called = true; }
  };

  await assert.rejects(clearGatewayUiCache(electronSession, "not-a-url"));
  assert.equal(called, false);
});
