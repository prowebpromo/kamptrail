const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const sp=require('../scripts/build-state-pages.js'),ra=require('../scripts/build-rest-area-pages.js');
const out=ra.build({freeSlugs:new Set(['texas'])});
const policies=JSON.parse(fs.readFileSync('data/rest-areas/state-policies.json','utf8'));
const byState=new Map(policies.policies.map(p=>[p.scope.state,p]));
const ld=h=>JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g,'<'));

test('rest-area pages cover every state with a location file and a policy record',()=>{
  const index=JSON.parse(fs.readFileSync('data/rest-areas/index.json','utf8'));
  assert.equal(out.rows.length,index.regions.length);
  assert.equal(out.files.size,out.rows.length+1);
});
test('each page has one h1, a canonical, valid structured data, as-of line and a title of 70 characters or less',()=>{
  for(const [rel,html] of out.files){
    assert.equal((html.match(/<h1\b/g)||[]).length,1,rel);
    const url='https://kamptrail.com/'+(rel.endsWith('index.html')?rel.replace('index.html',''):rel);
    assert.ok(html.includes(`<link href="${url}" rel="canonical"/>`),rel);
    assert.ok(ld(html)['@graph'].some(n=>n['@type']==='CollectionPage'),rel);
    assert.match(html,/class="kt-asof"/,rel);
    assert.ok(html.match(/<title>(.*?)<\/title>/)[1].length<=70,rel);
    assert.ok(!html.includes('aria-current="page">Free camping'),rel);
  }
});
test('rule wording matches the policy record, never upgrades an unknown rule, and says not reviewed where the record says so',()=>{
  for(const r of out.rows){
    const html=out.files.get(`rest-areas/${r.slug}.html`),pol=byState.get(r.code),p=pol.rules,nr=/^Location source only/.test(pol.interpretation);
    assert.equal(html.includes('KampTrail has not reviewed'),nr,r.code);
    assert.equal(html.includes('The sources explicitly allow overnight parking.'),!nr&&p.overnight_parking==='allowed',r.code);
    assert.equal(html.includes('The sources explicitly prohibit overnight parking.'),!nr&&p.overnight_parking==='prohibited',r.code);
    assert.equal(html.includes('The sources do not state whether overnight parking is allowed.'),!nr&&p.overnight_parking==='unknown',r.code);
    assert.equal(html.includes('The sources explicitly prohibit camping.'),!nr&&p.camping==='prohibited',r.code);
    for(const bad of ['This policy adds no facility locations','no overnight grant is projected','Following the 2026-10-30 convention','Only the explicit activity facts'])assert.ok(!html.includes(bad),r.code+' '+bad);
  }
});
test('facility rows show an overnight rule only for facilities that have an exception record',()=>{
  // A facility the agency has since withdrawn has no row to carry its exception.
  const listed=new Set(JSON.parse(fs.readFileSync('data/rest-areas/IN.json','utf8')).records.map(r=>r.id));
  const ex=policies.exceptions.filter(e=>e.state==='IN'&&listed.has(e.facility_id)).length;
  assert.ok(ex>0);
  const html=out.files.get('rest-areas/indiana.html');
  assert.equal((html.match(/Prohibited, per its own page/g)||[]).length,ex);
  assert.ok(!/Allowed, per its own page/.test(out.files.get('rest-areas/texas.html')));
});
test('row counts match the location files and the hub total',()=>{
  let total=0;
  for(const r of out.rows){
    const data=JSON.parse(fs.readFileSync(`data/rest-areas/${r.code}.json`,'utf8'));
    const html=out.files.get(`rest-areas/${r.slug}.html`);
    assert.equal((html.match(/\/#spot=/g)||[]).length,data.records.length,r.code);
    total+=data.records.length;
  }
  assert.ok(out.files.get('rest-areas/index.html').includes(total.toLocaleString('en-US')));
});
test('pages state what is not verified and make no opening or capacity claims',()=>{
  for(const [rel,html] of out.files){
    assert.match(html,/Not verified/,rel);
    assert.ok(!/\b(?:open 24|24 hours a day|always open|plenty of parking|safe to sleep)\b/i.test(html),rel);
  }
});
test('free-camping link appears only where that state page exists, and the sitemap lists every page',()=>{
  assert.ok(out.files.get('rest-areas/texas.html').includes('/free-camping/texas.html'));
  assert.ok(!out.files.get('rest-areas/indiana.html').includes('/free-camping/indiana.html'));
  const map=sp.sitemap([],ra.sitemapUrls(out));
  for(const [rel] of out.files){const url='https://kamptrail.com/'+(rel.endsWith('index.html')?rel.replace('index.html',''):rel);assert.ok(map.includes(`<loc>${url}</loc>`),url);}
});
test('homepage carries valid WebSite and Organization structured data with one shared id',()=>{
  const html=fs.readFileSync('index.html','utf8');
  const blocks=[...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m=>JSON.parse(m[1]));
  const graph=blocks.flatMap(b=>b['@graph']||[b]);
  const site=graph.find(n=>n['@type']==='WebSite'),org=graph.find(n=>n['@type']==='Organization');
  assert.equal(site.name,'KampTrail');assert.equal(site.publisher['@id'],org['@id']);
  assert.equal(org.url,'https://kamptrail.com/');assert.ok(fs.existsSync(org.logo.replace('https://kamptrail.com/','')));
});
test('guides page links every state list hub',()=>{
  const html=fs.readFileSync('guides.html','utf8');
  for(const h of ['free-camping/','rest-areas/','rv-dump-stations/'])assert.ok(html.includes(`href="${h}"`),h);
});
