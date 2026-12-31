'use strict';

// Run from the PR checkout with Node 20 or newer.
const path = require('node:path');
const {fetchDirectory, links} = require(path.join(process.cwd(), 'overnight-guides.js'));
const {withRetries, REFUSED} = require(path.join(process.cwd(), 'scripts/bob-fetch.js'));
const origin = 'https://kamptrail.com';
// The host still refuses this runner after every retry. The workflow then checks once more on a new runner.
const REFUSED_EXIT = 75;
class Refused extends Error {}

async function verify() {
  const directory = await fetchDirectory(async (url, options) => {
    const response = await withRetries(() => fetch(url, {
      ...options, headers: {Origin: origin}, redirect: 'manual', signal: AbortSignal.timeout(25000)
    }));
    const allowed = response.headers.get('access-control-allow-origin');
    console.log('WordPress directory', response.status, 'CORS', allowed, url);
    if (REFUSED.has(response.status)) throw new Refused('The guide directory answered HTTP ' + response.status + ' on every try');
    if (allowed !== '*' && allowed !== origin) throw new Error('KampTrail cannot read the guide directory from a browser');
    return response;
  });
  if (!directory.states.size || !directory.interstates.size) throw new Error('The directory is missing a guide type');
  const hub = links(null).stateUrl;
  const destinations = [hub, ...directory.states.values(), ...directory.interstates.values()];
  console.log(directory.states.size + ' states, ' + directory.interstates.size + ' interstate guides and the hub');
  const failures = [];
  let refused = 0;
  for (const url of destinations) {
    try {
      // One page gets one short retry, so 60 pages cannot outlast the job.
      const response = await withRetries(() => fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(25000)}), {delays: [5000]});
      const html = await response.text();
      const fragmentMatches = url !== hub || /\bid=["']state-guides["']/i.test(html);
      console.log(response.status, fragmentMatches ? 'ok' : 'missing hub section', url);
      if (response.status !== 200 || !fragmentMatches) failures.push(url);
      if (REFUSED.has(response.status)) refused++;
    } catch (error) {
      failures.push(url);
      console.error(url, error.message);
    }
  }
  if (failures.length) {
    // A wrong or missing page is a real failure. Only a run where every failure was a refusal is tried again.
    throw new (refused === failures.length ? Refused : Error)(failures.length + ' guide destinations failed');
  }
}

verify().catch(error => {
  console.error(error.message);
  process.exitCode = error instanceof Refused ? REFUSED_EXIT : 1;
});
