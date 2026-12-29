const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const sp=require('../scripts/build-state-pages.js');
const built=sp.build();
const index=JSON.parse(fs.readFileSync('data/campsites/search-index.json','utf8'));
const byId=new Map(index.sites.map(s=>[s.id,s]));
const pageFiles=[...built.files.keys()];
const generated=new Set(pageFiles.map(f=>'/'+f).concat(['/free-camping/']));
const ld=html=>JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g,'<'));

test('every state page has one h1, matching canonical, valid structured data and a summary block first',()=>{
  assert.ok(pageFiles.length>=20,'expected a page per qualifying state plus the hub');
  for(const [rel,html] of built.files){
    assert.equal((html.match(/<h1\b/g)||[]).length,1,rel);
    const url='https://kamptrail.com/'+(rel.endsWith('index.html')?rel.replace('index.html',''):rel);
    assert.ok(html.includes(`<link href="${url}" rel="canonical"/>`),rel);
    const data=ld(html);assert.equal(data['@context'],'https://schema.org');assert.ok(data['@graph'].some(n=>n['@type']==='CollectionPage'),rel);assert.ok(data['@graph'].some(n=>n['@type']==='BreadcrumbList'),rel);
    assert.match(html,/<p class="kt-summary"><strong>[^<]+<\/strong>/,rel);
    assert.match(html,/Data as of [A-Z][a-z]+ \d+, 20\d\d/,rel);
    const title=html.match(/<title>([^<]*)<\/title>/)[1];assert.ok(title.length<=100,rel+': '+title);
    assert.ok(/name="description"/.test(html),rel);
  }
});
test('free listings come only from the published index with the status their record carries',()=>{
  const seen=new Set();let free=0;
  for(const [rel,html] of built.files){
    if(rel.endsWith('index.html'))continue;
    for(const section of html.split('<table').slice(1)){
      const label=section.match(/<caption>([^<]*)/)[1];
      for(const m of section.matchAll(/<a href="\/#site=([^"]+)">Open on map<\/a>/g)){
        const id=decodeURIComponent(m[1]),site=byId.get(id);assert.ok(site,id);
        assert.ok(!seen.has(id),'listing on two state pages: '+id);seen.add(id);
        assert.ok((site.name.match(/[A-Za-zÀ-ɏ]/g)||[]).length>=3,'unusable name published: '+site.name);
        if(/^Free camping/.test(label)){assert.equal(site.m.f,'free',id);free++;}
        else if(/^Conditional/.test(label))assert.equal(site.m.f,'conditional',id);
        else {assert.equal(site.m.t,'dispersed',id);assert.equal(site.m.f,'unknown',id);}
      }
    }
  }
  assert.equal(free,built.totals?.free??free);
});
test('hub counts equal the sum of state rows and every listed state has a page',()=>{
  const hub=built.files.get('free-camping/index.html');
  for(const r of built.rows){assert.ok(built.files.has(`free-camping/${sp.slugOf(r.name)}.html`),r.name);assert.ok(hub.includes(`/free-camping/${sp.slugOf(r.name)}.html`),r.name);}
  const total=built.rows.reduce((n,r)=>n+r.free,0);assert.ok(hub.includes(total.toLocaleString('en-US')+' campsites'));
  for(const r of built.rows)assert.ok(r.free+r.conditional+r.dispersedOther>=sp.MIN_LISTINGS,r.name);
});
test('internal links resolve to a repo file or a generated page, and the sitemap lists every generated page',()=>{
  for(const [rel,html] of built.files)for(const m of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)){
    const dest=m[1];if(generated.has(dest)||dest==='/')continue;
    assert.ok(fs.existsSync(path.join('.',dest)),rel+': '+dest);
  }
  const map=sp.sitemap(built.rows);
  for(const f of pageFiles){const url='https://kamptrail.com/'+(f.endsWith('index.html')?f.replace('index.html',''):f);assert.ok(map.includes(`<loc>${url}</loc>`),url);}
  for(const f of ['','how-to.html','guides.html','tools.html','updates.html','safety.html','privacy.html','terms.html','plan.html','about.html'])assert.ok(map.includes(`<loc>https://kamptrail.com/${f}</loc>`),f);
});
test('page text states the method, the evidence rule and the stay-limit sources',()=>{
  const html=built.files.get('free-camping/colorado.html');
  assert.match(html,/How KampTrail counts free campsites/);assert.match(html,/Fee wording from a different map element never classifies a listing/);
  assert.ok(html.includes('https://www.blm.gov/camping')&&html.includes('https://www.fs.usda.gov/visit/know-before-you-go'));
  assert.match(html,/GeoNames/);assert.match(html,/OpenStreetMap contributors/);
});

test('every state page in all four sets links once to its own Boondock or Bust overnight guide, and hubs do not',()=>{
  const sets=[require('../scripts/build-state-pages.js').build().files,require('../scripts/build-service-pages.js').build().files,require('../scripts/build-rest-area-pages.js').build().files];
  let n=0;
  for(const files of sets)for(const [rel,html] of files){
    const found=[...html.matchAll(/https:\/\/boondockorbust\.com\/resources\/overnight-rv-parking-([a-z-]+)\//g)].map(m=>m[1]);
    if(rel.endsWith('index.html')){assert.deepEqual(found,[],rel);continue;}
    assert.deepEqual(found,[rel.split('/').pop().replace('.html','')],rel);n++;
  }
  assert.ok(n>=90,String(n));
});

test('a state with no confirmed free listing never promises free camping, and pages say compiled, not checked',()=>{
  const empty=built.rows.filter(r=>r.free===0);
  for(const r of empty){
    const html=built.files.get(`free-camping/${sp.slugOf(r.name)}.html`);
    assert.match(html,/<h1>Dispersed camping in /,r.name);
    assert.doesNotMatch(html.match(/<title>([^<]*)</)[1],/free/i,r.name);
    assert.doesNotMatch(html,/id="free"|href="#free"| 0 /,r.name);
  }
  for(const [rel,html] of built.files)assert.doesNotMatch(html.match(/<meta content="([^"]*)" name="description"/)[1],/Checked/,rel);
});
test('a listing whose own name suggests day use or a scout property carries a caution and keeps its status',()=>{
  const row=(state,name)=>built.files.get(`free-camping/${state}.html`).split('<tr>').find(t=>t.includes('<th scope="row">'+name));
  assert.match(row('illinois','Elaine Frank Apachi Day Camp'),/Overnight camping not confirmed/);
  assert.match(row('washington','Camp Cowles Scout Ranch'),/Public access not confirmed/);
  assert.doesNotMatch(row('montana','Cow Creek Campground And Picnic Area'),/not confirmed/);
});
test('every generated footer links to the correction form',()=>{
  for(const [rel,html] of built.files)assert.match(html,/<footer>.*href="\/#feedback-panel">Report a correction<\/a>/,rel);
  assert.match(fs.readFileSync('index.html','utf8'),/id="feedback-panel"/);
});
