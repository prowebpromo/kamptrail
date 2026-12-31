'use strict';
// boondockorbust.com sometimes answers a GitHub runner with HTTP 403 and answers the next run normally.
// Six of 60 guide checks and one dump review refresh met it in December 2026. The cause on the host is unknown.
// Wait and ask again, with the same request, before calling it a failure. No header or address changes between tries.
const DELAYS = [15000, 45000, 90000];
const REFUSED = new Set([403, 429, 500, 502, 503, 504]);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// attempt() makes one request and returns its Response. Returns the last Response, or throws the last network error.
async function withRetries(attempt, {delays = DELAYS, sleep = wait, log = console.log} = {}) {
  for (let tries = 0; ; tries++) {
    let response, error;
    try { response = await attempt(); } catch (caught) { error = caught; }
    if (response && !REFUSED.has(response.status)) return response;
    if (tries >= delays.length) { if (error) throw error; return response; }
    log(`boondockorbust.com: ${response ? 'HTTP ' + response.status : error.message}. Trying again in ${delays[tries] / 1000} seconds.`);
    await response?.body?.cancel?.();
    await sleep(delays[tries]);
  }
}
module.exports = {withRetries, REFUSED, DELAYS};
