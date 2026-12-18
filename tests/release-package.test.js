'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'dist','kamptrail');
const lazyAreaAssets=['trail-areas-data.js','trail-area-camps.js','trail-elevation.js','trail-areas.js','trail-areas.css'];

test('release keeps runtime versions, handshake and first-party asset URLs consistent',()=>{
  const version=require('../package.json').version;
  const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'));
  assert.equal(lock.version,version);assert.equal(lock.packages[''].version,version);
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.ok(html.includes(`<meta name="kamptrail-version" content="${version}">`));
  assert.ok(html.includes(`>v${version}</a>`));
  const scripts=[...html.matchAll(/<script[^>]*\b(?:data-)?src="([^"/]+\.js)(\?[^"]*)?"/g)];
  const runtimeFiles=fs.readdirSync(root).filter(file=>file.endsWith('.js')&&!file.endsWith('.spec.js')&&!lazyAreaAssets.includes(file)&&!['service-worker.js','playwright.config.js','locale-es.js','locale-fr.js'].includes(file)).sort();
  // The French catalogue loads only when French is selected; locale.js requests it with the same version.
  assert.match(fs.readFileSync(path.join(root,'locale.js'),'utf8'),new RegExp(`const FR_VERSION = '${version.replaceAll('.','\\.')}'`));
  assert.match(fs.readFileSync(path.join(root,'locale-fr.js'),'utf8'),new RegExp(`version:'${version.replaceAll('.','\\.')}'`));
  assert.deepEqual(scripts.map(([,file])=>file).sort(),runtimeFiles,'Every first-party runtime module is declared exactly once in the page');
  for(const file of ['app.js','data-loader.js','data-quality.js','permissions.js','rest-areas.js','rig-profile.js','route-elevation.js','clearances.js'])assert.ok(runtimeFiles.includes(file),`Required runtime module: ${file}`);
  for(const [,file,query]of scripts){
    assert.equal(query,`?v=${version}`,file);
    const source=fs.readFileSync(path.join(root,file),'utf8');
    if(file==='app.js'){
      assert.ok(source.includes(`?.content !== '${version}'`),'HTML handshake uses package version');
      assert.ok(source.includes(`module?.version!=='${version}'`),'Module handshake uses package version');
    }else assert.match(source,new RegExp(`(?:version:\\s*|const VERSION\\s*=\\s*)'${version.replaceAll('.','\\.')}'`),file);
  }
  for(const file of ['app.css','manifest.json'])assert.ok(html.includes(`href="${file}?v=${version}"`),file);
});

test('built release contains agency index dependencies and supports a custom-domain install',()=>{
  const env={...process.env};delete env.KAMPTRAIL_PUBLIC_URL;
  execFileSync(process.execPath,['scripts/build-release.js'],{cwd:root,env,stdio:'pipe'});
  assert.match(fs.readFileSync(path.join(out,'index.html'),'utf8'),/<link rel="canonical" href="https:\/\/kamptrail\.com\/">/);
  const index=JSON.parse(fs.readFileSync(path.join(out,'data/campsites/agency/index.json'),'utf8'));
  assert.ok(index.states.length>0,'The built app must include its agency data');
  for(const code of index.states){
    const file=path.join(out,'data/campsites/agency',`${code}.geojson`);
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(data.type,'FeatureCollection',`${code} must be a usable packaged dataset`);
    assert.equal(data.features.length,index.counts[code]);
  }
  execFileSync(process.execPath,['scripts/build-release.js'],{cwd:root,env:{...env,KAMPTRAIL_PUBLIC_URL:'https://kamptrail.com/'},stdio:'pipe'});
  const html=fs.readFileSync(path.join(out,'index.html'),'utf8');
  const worker=fs.readFileSync(path.join(out,'service-worker.js'),'utf8');
  const shell=require('node:vm').runInNewContext('('+worker.match(/const SHELL = (\[[\s\S]*?\]);/)[1]+')');
  for (const file of lazyAreaAssets) {
    assert.ok(fs.statSync(path.join(out,file)).size > 0, 'Release must include '+file);
    assert.ok(!shell.includes(file) && !html.includes(file), 'Load '+file+' only after activation');
  }
  for(const [,src]of html.matchAll(/<script\b[^>]*\b(?:data-)?src="([^"]+)"/g))assert.ok(shell.includes(src)||shell.includes(src.split('?')[0]),`Offline shell must cache the script actually requested by packaged HTML: ${src}`);
  // Asset generations (PR #259 P0-1): routing code is loaded under content-addressed names that the worker shell lists
  // exactly, and the worker carries the digest that names its caches.
  for(const name of ['app\\.bundle','plan-stay','excursions','app']){const m=html.match(new RegExp(`(?:src|href)="(${name}\\.[0-9a-f]{10}\\.(?:js|css)\\?v=[0-9.]+)"`));assert.ok(m,`${name} is fingerprinted`);if(!m[1].includes('.css?'))assert.ok(shell.includes(m[1]),`${m[1]} is in the shell exactly`);}
  assert.match(fs.readFileSync(path.join(out,'service-worker.js'),'utf8'),/const SHELL_DIGEST = '[0-9a-f]{12}';/);assert.match(html,/src="analytics\.bundle\.js\?v=/);
  // Every other public page loads the consent-gated bundle exactly once so a saved choice applies site-wide.
  for(const rel of ['about.html','guides.html','how-to.html','plan.html','privacy.html','safety.html','terms.html','tools.html','updates.html','free-camping/index.html','free-camping/colorado.html','rv-dump-stations/index.html','rv-water-fill/index.html','rest-areas/index.html']){
    const page=fs.readFileSync(path.join(out,rel),'utf8'),tags=page.match(/<script defer src="\/?analytics\.bundle\.js\?v=[0-9.]+"><\/script>/g)||[];
    assert.equal(tags.length,1,rel);assert.equal(tags[0].includes('"/analytics'),rel.includes('/'),rel);assert.equal(/googletagmanager|google-analytics/.test(page),false,rel);
  }
  assert.equal(html.match(/<meta name="kamptrail-version" content="([^"]+)">/)?.[1],require('../package.json').version,'Packaged app metadata must match the release version');
  assert.match(html,/<link rel="canonical" href="https:\/\/kamptrail\.com\/">/);
  assert.match(html,/<meta property="og:url" content="https:\/\/kamptrail\.com\/">/);
  assert.match(html,/<meta property="og:image" content="https:\/\/kamptrail\.com\/og.png">/);
  const howTo=fs.readFileSync(path.join(out,'how-to.html'),'utf8');
  assert.match(howTo,/<link rel="canonical" href="https:\/\/kamptrail\.com\/how-to\.html">/);
  const videos=JSON.parse(howTo.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  assert.equal(videos.length,3);
  for(const video of videos){assert.equal(video['@type'],'VideoObject');for(const key of ['name','description','thumbnailUrl','uploadDate','duration','embedUrl'])assert.ok(video[key],`VideoObject missing ${key}`);}
  for(const [,url]of howTo.matchAll(/(?:src|href)="([^"]+)"/g)){
    if(/^https?:/.test(url))continue;
    // A same-page anchor needs no file. A link to the app root (./ or ./#section) needs the packaged index.html.
    const file=url.split('#')[0].split('?')[0].replace(/^\.\/$/,'index.html');
    if(!file)continue;
    assert.ok(fs.existsSync(path.join(out,file)),`Missing how-to dependency: ${url}`);
  }
  const permissionDir=path.join(out,'api','_data','permissions');
  assert.equal(fs.readFileSync(path.join(permissionDir,'.htaccess'),'utf8'),'Require all denied\n','Generated identity data must be denied over HTTP');
  assert.equal(fs.readdirSync(permissionDir).filter(name=>/^[a-f0-9]{2}\.json$/.test(name)).length,256,'Every protected identity bucket is packaged');
  assert.ok(fs.statSync(path.join(out,'vendor/fcc-pmtiles/reader.js')).size>0,'Packed coverage reader is served from this release');
  assert.ok(fs.existsSync(path.join(out,'permissions.js')));
  assert.ok(fs.existsSync(path.join(out,'listing-history.js')));
  assert.deepEqual(fs.readFileSync(path.join(out,'data/campsites/withdrawn.json')),fs.readFileSync(path.join(root,'data/campsites/withdrawn.json')),'Packaged historical identities retain the exact reviewed bytes');
  require('../scripts/validate-history-release.js').validateHistoryRelease(path.join(out,'data/campsites'));
  const amenities=JSON.parse(fs.readFileSync(path.join(out,'data/campsites/ridb-amenities.json'),'utf8'));
  assert.equal(require('../data-quality.js').validRIDBAmenities(amenities),true);
  assert.equal(fs.readFileSync(path.join(out,'data/campsites/ridb-amenities.json'),'utf8'),fs.readFileSync(path.join(root,'data/campsites/ridb-amenities.json'),'utf8'));
  assert.ok(!fs.existsSync(path.join(out,'data/campsites/ridb-amenities-audit.json')),'Build audit is not a runtime dependency');
  assert.ok(fs.existsSync(path.join(out,'locale.js')));assert.ok(fs.existsSync(path.join(out,'locale-fr.js')));
  assert.ok(fs.existsSync(path.join(out,'api','permissions.php')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(permissionDir,'official.json'),'utf8')),JSON.parse(fs.readFileSync(path.join(root,'data','permissions','official.json'),'utf8')),'Packaged evidence matches the reviewed source records');
  const htaccess=fs.readFileSync(path.join(out,'.htaccess'),'utf8');
  assert.match(htaccess,/^DirectoryIndex index.html\n/);
  assert.ok(htaccess.includes('RewriteRule (^|/)\\.(?!well-known/) - [F,L]'),'Git metadata must not be served');
  // Root-relative installation must retain the PWA's local asset paths.
  for(const [,url]of html.matchAll(/(?:src|href)="([^"]+)"/g)){
    if(/^(?:https?:|#)/.test(url))continue;
    const asset=url.split(/[?#]/,1)[0];
    assert.ok(fs.existsSync(path.join(out,asset)),`Missing page dependency: ${url}`);
  }
  // The contributions API ships its public entry points and private helpers, never configuration.
  for(const file of ['rig-profile.js','route-elevation.js','api/route-elevation.php','api/_lib/route-elevation.php','rest-areas.js','data/rest-areas/index.json','data/rest-areas/TX.json','data/rest-areas/ID.json','data/rest-areas/MT.json','data/rest-areas/FL.json','data/rest-areas/OH.json','data/rest-areas/state-policies.json','clearances.js','data/clearances/index.json','data/clearances/RI.json','api/clearance-reports.php','api/_lib/clearance-reports.php','services.js','data/services/index.json','forecast.js','api/forecast.php','api/_lib/forecast.php','data/campsites/coordinate-index.json','data/campsites/identity-hosts.json','environment.js','firewx.js','api/environment.php','api/_lib/environment.php','routes.js','api/route.php','api/_lib/routing.php','data/health.json','community.js','community-discovery.js','api/community-discovery.php','api/_lib/observations.php','api/community.php','api/photo.php','api/_lib/community.php','api/_lib/community-admin.php','api/health.php','api/submit.php','api/status.php','api/admin.php','api/fcc-setup.php','api/_lib/bootstrap.php','api/_lib/migrations.php','api/.htaccess','api/_lib/.htaccess'])
    assert.ok(fs.existsSync(path.join(out,file)),`Missing API file: ${file}`);
  const services=JSON.parse(fs.readFileSync(path.join(out,'data/services/index.json'),'utf8'));
  assert.equal(services.version,2);let serviceTotal=0;
  for(const shard of services.shards){const raw=fs.readFileSync(path.join(out,'data/services',shard.url));assert.equal(raw.length,shard.bytes);assert.equal(require('node:crypto').createHash('sha256').update(raw).digest('hex'),shard.sha256);serviceTotal+=JSON.parse(raw).items.length;}
  assert.equal(serviceTotal,services.total);
  assert.ok(!fs.existsSync(path.join(out,'data/sources/services')),'Raw and canonical pipeline sources must stay outside browser release');
  assert.match(fs.readFileSync(path.join(out,'api/_lib/.htaccess'),'utf8'),/Require all denied/);
  // Clearance data: exactly the manifest and the tiles it lists, byte-identical and hash-checked. No pilot, excluded-id or doc files.
  const clearanceManifest=JSON.parse(fs.readFileSync(path.join(out,'data/clearances/index.json'),'utf8'));
  const shipped=fs.readdirSync(path.join(out,'data/clearances'),{recursive:true}).map(f=>f.split(path.sep).join('/')).filter(f=>fs.statSync(path.join(out,'data/clearances',f)).isFile()).sort();
  assert.deepEqual(shipped,['RI.json','index.json',...clearanceManifest.tiles.map(e=>e.path)].sort(),'Only files the clearance client reads are packaged');
  assert.equal(fs.readFileSync(path.join(out,'data/clearances/RI.json'),'utf8'),fs.readFileSync(path.join(root,'data/clearances/RI.json'),'utf8'),'The RI pilot ships unchanged while RI is protected');
  for(const e of clearanceManifest.tiles){const raw=fs.readFileSync(path.join(out,'data/clearances',e.path));assert.equal(raw.length,e.bytes);assert.equal(require('node:crypto').createHash('sha256').update(raw).digest('hex'),e.sha256);}
  const summary=JSON.parse(fs.readFileSync(path.join(root,'dist/clearance-package.json'),'utf8'));assert.equal(summary.files,shipped.length);
  assert.equal(summary.bytes,shipped.reduce((n,f)=>n+fs.statSync(path.join(out,'data/clearances',f)).size,0));
  const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);
  for(const file of walk(out)){
    assert.ok(!/kamptrail-config|\.env$|private[\/]/.test(file),`Configuration must not be packaged: ${file}`);
  }
});
