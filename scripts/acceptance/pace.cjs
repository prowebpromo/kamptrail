// Read-only acceptance traffic. Pace first-party requests and stop on a rate limit.
module.exports = async function pace(page) {
  page.setDefaultTimeout(105000);
  page.setDefaultNavigationTimeout(105000);
  let blocked = false;
  let queue = Promise.resolve();
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.hostname === 'kamptrail.com' && response.status() >= 400) {
      console.log('First-party failure', response.status(), url.pathname, response.headers()['retry-after'] || '');
      if (response.status() === 429) blocked = true;
    }
  });
  await page.route('https://kamptrail.com/**', route => {
    queue = queue.then(async () => {
      if (blocked || page.isClosed()) return route.abort().catch(()=>{});
      await route.continue().catch(()=>{});
      await new Promise(resolve=>setTimeout(resolve,1000));
    });
    return queue;
  });
};