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
    assert.equal(html.includes('KampTrail has not reviewed'),nr&&!ra.FINDING[r.code],r.code);
    // Silence and a proposed rule are never shown as permission.
    if(ra.FINDING[r.code]){assert.ok(nr,r.code);assert.doesNotMatch(html,/explicitly allow|See rules above|Not reviewed/,r.code);assert.ok(html.includes('What the sources say about overnight stays'),r.code);}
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
  const map=sp.sitemap(out.files);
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
test('unreviewed rules never become a title promise or a claim of source silence',()=>{
  for(const r of out.rows){
    const html=out.files.get(`rest-areas/${r.slug}.html`);
    const page=ld(html)['@graph'][0];
    assert.ok(html.includes(`<title>${page.name}</title>`),r.code);
    for(const tag of ['og','twitter']){
      assert.ok(html.includes(`content="${page.name}" ${tag==='og'?'property':'name'}="${tag}:title"`),r.code);
      assert.ok(html.includes(`content="${page.description}" ${tag==='og'?'property':'name'}="${tag}:description"`),r.code);
    }
    if(!/^Location source only/.test(byState.get(r.code).interpretation))continue;
    assert.doesNotMatch(page.name+html.match(/<h1>(.*?)<\/h1>/)[1],/rules/i,'a title may not promise rules no source states');
    assert.match(page.description,{IA:/no stay limit and no overnight rule/,IN:/“No” at 16 of them/,MI:/proposed, not in effect/}[r.code]);
    const records=JSON.parse(fs.readFileSync(`data/rest-areas/${r.code}.json`)).records;
    const unreviewed=records.filter(x=>!policies.exceptions.some(e=>e.facility_id===x.id));
    assert.equal((html.match(/<td>Not stated<\/td>/g)||[]).length,unreviewed.length,r.code);
    assert.doesNotMatch(html,/Not stated for this facility/);
  }
});
test('hub separates permission from time limits and keeps operator-specific jurisdictions',()=>{
  const hub=out.files.get('rest-areas/index.html');
  assert.match(hub,/“Not stated” means the sources are silent\. It does not mean allowed/);assert.doesNotMatch(hub,/Not reviewed/);
  assert.match(hub,/NDOT<\/td><td>Not stated<\/td><td>Not stated/);
  assert.match(hub,/WSDOT<\/td><td>Not stated<\/td><td>Restricted unless WSDOT authorizes/);
  assert.match(hub,/time limit alone does not grant permission/);
  const wa=out.files.get('rest-areas/washington.html');
  assert.match(wa,/summary below covers RCW 47\.38\.020/);
  assert.doesNotMatch(wa,/statute is quoted/);
  const fl=out.files.get('rest-areas/florida.html');
  assert.match(fl,/<h1>Florida Turnpike service plazas and overnight parking<\/h1>/);
  assert.match(ld(fl)['@graph'][0].name,/Florida Turnpike service plazas/);
  assert.match(hub,/Florida Turnpike service plazas/);
  for(const html of out.files.values()){
    for(const [,ref] of html.matchAll(/href="\/(rest-areas\/[^"#]+\.html)(?:#rules)?"/g))assert.ok(out.files.has(ref),ref);
  }
});
test('rest links preserve exact facility identities even for shared coordinates',()=>{
  for(const r of out.rows){
    const html=out.files.get(`rest-areas/${r.slug}.html`);
    const records=JSON.parse(fs.readFileSync(`data/rest-areas/${r.code}.json`)).records;
    for(const {coordinates:[lon,lat],id} of records){
      assert.ok(html.includes(`href="/#spot=${lat.toFixed(5)},${lon.toFixed(5)}&amp;facility=${encodeURIComponent('rest:'+id)}"`),id);
    }
  }
});
test('a stated limit leads the page and the description, and every number in it comes from the policy record',()=>{
  const seen=[];
  for(const r of out.rows){
    const limit=ra.STATED_LIMIT[r.policyId];if(!limit)continue;
    const p=byState.get(r.code).rules,record=JSON.stringify(p),html=out.files.get(`rest-areas/${r.slug}.html`);
    assert.equal(/^Location source only/.test(byState.get(r.code).interpretation),false,r.code);
    for(const n of (limit.short+' '+limit.text).match(/\d+/g))assert.match(record,new RegExp('\\b'+n+'\\b'),r.code+' '+n);
    assert.ok(out.files.get('rest-areas/index.html').includes('<td>'+limit.short+'</td></tr>'),r.code);
    if(!limit.text)continue;
    const summary=html.match(/<p class="kt-summary">(.*?)<\/p>/)[1];
    assert.ok(summary.startsWith('<strong>'+limit.text),r.code);
    assert.equal(/not the same as permission to sleep overnight/.test(summary),p.camping!=='allowed',r.code);
    assert.ok(html.match(/<meta content="([^"]*)" name="description"/)[1].startsWith(limit.text),r.code);
    seen.push(r.code);
  }
  assert.deepEqual(seen.sort(),['CA','ID','KS','NV','TX','WA']);
});
test('a location list is dated by when it was read, and a proposed Michigan rule is never shown as in force',()=>{
  for(const code of ['IA','IN','MI']){
    const r=out.rows.find(x=>x.code===code),html=out.files.get(`rest-areas/${r.slug}.html`);
    const listed=html.match(/Location list compiled ([A-Z][a-z]+ \d+, \d{4})/)[1];
    assert.ok(html.split('Location list source:')[1].split('</ul>')[0].includes('retrieved '+listed),code);
  }
  const mi=out.files.get('rest-areas/michigan.html');
  assert.match(mi,/has proposed statewide rules/);assert.match(mi,/filing and effective dates as pending/);assert.match(mi,/does not treat them as in effect/);
  assert.match(mi,/there are no existing rules/);assert.match(mi,/not permission/);assert.match(mi.match(/<p class="kt-summary">(.*?)<\/p>/)[1],/not in effect/);
});
test('a list drawn from a filtered source says what it leaves out',()=>{
  const source=fs.readFileSync('scripts/fetch_official_rest_areas.py','utf8');
  assert.match(source,/STATUS = 'Open' AND SITE_NAME NOT LIKE '%Truck Parking%'/);
  assert.match(out.files.get('rest-areas/indiana.html'),/leaves out temporarily closed sites, truck-only parking and Indiana Toll Road travel plazas/);
  assert.match(out.files.get('rest-areas/michigan.html'),/covers sites MDOT marks as open/);
  assert.match(out.files.get('rest-areas/nevada.html'),/marks as open to traffic/);
  assert.doesNotMatch(out.files.get('rest-areas/iowa.html'),/It leaves out/);
});

test('Florida separates interstate rest areas from Turnpike plazas and cites the state rule',()=>{
  const html=out.files.get('rest-areas/florida.html');
  assert.match(html,/id="interstate"/);assert.match(html,/prohibits parking for more than three hours/);
  assert.match(html,/www\.fdot\.gov\/docs\/default-source\/maintenance\/cont\/ra\/Chapter1428002\.pdf/);
  for(const [rel,h] of out.files)if(!rel.endsWith('florida.html'))assert.doesNotMatch(h,/id="interstate"/,rel);
});
test('a rest-area page is dated no earlier than its newest source',()=>{
  const {policies}=require('../data/rest-areas/state-policies.json');
  for(const r of out.rows){
    const newest=policies.find(p=>p.scope.state===r.code).sources.map(s=>s.retrieved_at.slice(0,10)).sort().at(-1);
    assert.ok(sp.modifiedOf(out.files.get(`rest-areas/${r.slug}.html`))>=newest,r.name);
  }
});
