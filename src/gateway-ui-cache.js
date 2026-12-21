const GATEWAY_CACHED_STORAGES = ["serviceworkers", "cachestorage"];

async function clearGatewayUiCache(electronSession, url) {
  const origin = new URL(url).origin;
  // OpenClaw can be upgraded independently of this desktop wrapper. Drop stale
  // UI assets/worker caches before loading it, but retain auth cookies and
  // localStorage so the user's existing pairing/login state is not discarded.
  await electronSession.clearCache();
  await electronSession.clearStorageData({
    origin,
    storages: GATEWAY_CACHED_STORAGES
  });
}

module.exports = { clearGatewayUiCache };
