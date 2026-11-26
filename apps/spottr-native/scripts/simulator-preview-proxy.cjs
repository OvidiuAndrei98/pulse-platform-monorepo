const http = require('node:http');
const net = require('node:net');
const { timingSafeEqual } = require('node:crypto');
const { createApiProxy } = require('./api-proxy.cjs');

function privateOrigin(raw) {
  const u = new URL(raw), host = u.hostname, n = host.split('.').map(Number);
  const local = host === 'localhost' || net.isIPv4(host) && (n[0] === 127 || n[0] === 10 || n[0] === 192 && n[1] === 168 || n[0] === 172 && n[1] >= 16 && n[1] <= 31);
  if (u.protocol !== 'http:' || !local || u.username || u.password || u.search || u.hash || u.pathname.replace(/\/+$/, '') !== '/api/v1') throw Error('Simulator preview requires an exact private HTTP API URL');
  return u.origin;
}

// Only the isolated simulator launcher sets this capability. Never forwards
// the console, arbitrary destinations, cookies or private transport headers.
function createSimulatorPreviewProxy(apiURL, capability, { timeoutMs = 15000 } = {}) {
  if (!/^[a-f0-9]{64}$/.test(capability ?? '')) throw Error('Invalid simulator preview capability');
  const origin = privateOrigin(apiURL), api = createApiProxy(apiURL, { timeoutMs });
  let verifiedUntil = 0, verification;
  const verify = () => {
    if (Date.now() < verifiedUntil) return Promise.resolve(true);
    return verification ??= new Promise(resolve => {
      const req = http.get(origin + '/__simulation/identity', response => {
        let data = '', oversized = false;
        response.on('data', chunk => { data += chunk; if (data.length > 4096) { oversized = true; response.destroy(); } });
        response.on('end', () => { let identity; try { identity = JSON.parse(data); } catch {} const valid = !oversized && response.statusCode === 200 && identity?.testOnly === true && identity.environment === 'spottr-isolated-night-simulator-v1' && identity.paymentMode === 'isolated-simulator'; if (valid) verifiedUntil = Date.now() + 10000; resolve(valid); });
        response.on('error', () => resolve(false));
        response.on('close', () => { if (oversized) resolve(false); });
      });
      req.setTimeout(3000, () => req.destroy()); req.on('error', () => resolve(false));
    }).finally(() => { verification = undefined; });
  };
  const fail = (res, status, message) => { if (!res.headersSent && !res.destroyed) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ error: message })); } };
  return (req, res, next) => {
    if (!req.url?.startsWith('/__spottr_simulator/')) return next();
    const match = /^\/__spottr_simulator\/([a-f0-9]{64})(\/.*)$/.exec(req.url);
    if (!match || !timingSafeEqual(Buffer.from(match[1]), Buffer.from(capability))) { fail(res, 404, 'Unknown simulator preview'); return; }
    const relative = match[2];
    // Never let URL parsing normalize traversal into an unexpected route.
    if (/%|\\|(?:^|\/)\.\.(?:\/|\?|$)/i.test(relative.split('?')[0])) { fail(res, 403, 'Invalid simulator path'); return; }
    verify().then(valid => {
      if (res.destroyed) return;
      if (!valid) { fail(res, 503, 'The isolated simulator API is unavailable or has the wrong identity'); return; }
      const path = relative.split('?')[0];
      if (relative.startsWith('/api/v1/')) {
        req.url = relative;
        // The capability selects a fixed upstream; credentials still go through
        // its actual JWT authorization. Browser cookies are never forwarded.
        delete req.headers.origin; delete req.headers['sec-fetch-site'];
        api(req, res, () => fail(res, 404, 'Unknown simulator API route')); return;
      }
      const identity = path === '/__simulation/identity' && req.method === 'GET';
      const payment = /^\/__simulation\/payment\/cs_test_sim_[a-f0-9]{32}$/.test(path) && ['GET', 'POST'].includes(req.method);
      if (!identity && !payment) { fail(res, 403, 'This simulator route is not exposed'); return; }
      const target = new URL(relative, origin); if (payment) target.searchParams.set('native', '1');
      if (Number(req.headers['content-length']) > 8192) { fail(res, 413, 'Simulator request too large'); return; }
      const headers = { Accept: identity ? 'application/json' : 'text/html' }; if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type'];
      const upstream = http.request(target, { method: req.method, headers }, response => {
        if (response.statusCode >= 300 && response.statusCode < 400) { response.resume(); fail(res, 502, 'Unexpected simulator redirect'); return; }
        res.writeHead(response.statusCode || 502, { 'Content-Type': response.headers['content-type'] || 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); response.on('error', () => res.destroy()); response.pipe(res);
      });
      upstream.setTimeout(timeoutMs, () => { fail(res, 504, 'Simulator request timed out'); upstream.destroy(); }); upstream.on('error', () => fail(res, 502, 'Simulator unavailable')); res.on('close', () => upstream.destroy());
      let bytes = 0; req.on('data', chunk => { bytes += chunk.length; if (bytes > 8192) { fail(res, 413, 'Simulator request too large'); upstream.destroy(); return; } if (!upstream.write(chunk)) req.pause(); }); upstream.on('drain', () => req.resume()); req.on('end', () => upstream.end()); req.on('aborted', () => upstream.destroy()); req.on('error', () => upstream.destroy());
    }).catch(() => fail(res, 503, 'Simulator verification failed'));
  };
}
module.exports = { createSimulatorPreviewProxy };
