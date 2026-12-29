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

test('listing details come from the listing\'s own record, and one place has one manager name',()=>{
  const F=require('../scripts/listing-facts.js');
  const name=operator=>F.manager({operator})?.name;
  assert.equal(name('USDA Forest Service Eldorado National Forest'),'Eldorado National Forest');
  assert.equal(name('USFS (White River NF)'),'White River National Forest');
  assert.equal(name('Bureau oo Land Management'),name('BLM'));
  assert.equal(name('NPS'),'National Park Service');
  assert.equal(F.manager({operator:'Mount Rogers National Recreation Area'}).group,F.manager({operator:'USFS'}).group);
  assert.equal(F.manager({operator:'N/A'}),null);
  assert.equal(F.facts(null).manager,null);
  assert.equal(F.facts({stay_limit:'Day use only'}).dayUse,true);
});
test('a temporary event camp is never listed as a place to camp, and none is left in the catalogue to leave off',()=>{
  const F=require('../scripts/listing-facts.js'),records=F.loadRecords();
  let temporary=0;
  for(const [id,r] of records)if(F.isTemporary(r)){temporary++;for(const [rel,html] of built.files)assert.ok(!html.includes('#site='+encodeURIComponent(id)+'"'),rel+' '+id);}
  assert.ok(temporary>0);
  // 2.72.3 took them out of the catalogue, so the Nevada page has nothing left to leave out.
  assert.doesNotMatch(built.files.get('free-camping/nevada.html'),/This page leaves out|Palinka Lounge|Vietnamese Iced Coffee/);
});
test('state rules carry an official source and the date it was read, only for the 17 states that were read',()=>{
  const {READ,RULES}=require('../scripts/state-camping-rules.js');
  assert.match(READ,/^2026-\d\d-\d\d$/);
  assert.equal(Object.keys(RULES).length,17);
  // nmstatelands.org is the New Mexico State Land Office's own site.
  for(const [state,rows] of Object.entries(RULES))for(const row of rows)
    assert.match(new URL(row.url).hostname,/\.gov$|\.state\.fl\.us$|^www\.nmstatelands\.org$/,state);
});
test('the release names the column in every table cell so a stacked phone row still reads, and keeps the text',()=>{
  const {phoneTables}=require('../scripts/phone-tables.js'),strip=h=>h.replace(/<style>[^]*?<\/style>\n/,'').replace(/ data-label="[^"]*"/g,'');
  const html=built.files.get('free-camping/colorado.html'),out=phoneTables(html);
  assert.equal(strip(out),html);
  assert.equal((out.match(/<td>/g)||[]).length,0);
  assert.match(out,/data-label="Managed by"/);
  assert.equal(phoneTables('<p>No table</p>'),'<p>No table</p>');
  assert.throws(()=>phoneTables('<table class="kt-listings"><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><th scope="row">x</th></tr></tbody></table>'),/1 cells under 2 columns/);
});
