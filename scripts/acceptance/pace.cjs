// Read-only acceptance traffic. Pace first-party requests and stop on a rate limit.
module.exports = async function pace(page) {
  page.setDefaultTimeout(240000);
  page.setDefaultNavigationTimeout(240000);
  page.on('response', async r=>{
    if(new URL(r.url()).pathname==='/data/campsites/search-index.json' && r.ok()){
      try{console.log('INDEX_SHA256', require('node:crypto').createHash('sha256').update(await r.body()).digest('hex'));}catch{console.log('Index body not available');}
    }
  });
  if(process.env.KT_ORIGIN!=='https://kamptrail.com'){page.setDefaultTimeout(35000);return;}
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
      await new Promise(resolve=>setTimeout(resolve,3500));
    });
    return queue;
  });
};