const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),out=path.join(root,'dist','kamptrail');
const {replaceScriptBlock}=require('./release-script-block.js');
const files=['googled752656373e8ed52.html','consent-analytics.js','consent-controls.js','analytics-bootstrap.js','analytics-settings.js','beta.js','overnight-guides.js','overnight-parking.js','dump-route.js','finders.js','data/overnight/stops.json','plan.html','about.html','record-overrides.js','provider-config.json','shell.js','map-loader.js','locale-es.js','robots.txt','sitemap.xml','favicon.ico','icon-maskable-192.png','icon-maskable-512.png','media/onboarding/desktop.webp','media/hero/moab-map-preview-small.webp','media/hero/lakeside-mobile.webp','index.html','locale.js','locale-fr.js','how-to.html','app.js','app.css','manifest.json','service-worker.js','data-quality.js','listing-history.js','data-loader.js','filters.js','trip-planner.js','routes.js','spot-info.js','share.js','carrier-coverage.js','trails-data.js','trails.js','ohv-data.js','ohv.js','trail-areas-data.js','trail-area-camps.js','trail-elevation.js','trail-areas.js','trail-areas.css','layers.js','mvum.js','offline-maps.js','contributions.js','feedback.js','install.js','safety.js','updates.html','tools.html','guides.html','resources.css','media/about/chuck-and-cindy.jpg','state-pages.css','media/hero/lakeside-photo.webp','media/hero/moab-map-preview.webp','terms.html','safety.html','privacy.html','legal.css','community.js','permissions.js','rest-areas.js','clearances.js','rig-profile.js','route-elevation.js','route-clearance.js','community-discovery.js','environment.js','firewx.js','excursions.js','plan-stay.js','data/hikes/hikes.json','forecast.js','services.js','brand-mark.svg','apple-touch-icon.png','favicon-32.png','media/onboarding/browse.jpg','media/onboarding/filters.jpg','media/onboarding/offline.jpg','icon-192.png','icon-512.png','og.png','media/moab-parking.png','media/south-lake-tahoe-parking.png','media/zion-shuttle-stops.png','media/gunnison-hikes.png','LICENSE','DATA_SOURCES.md'];
(async()=>{
  require('./build-record-overrides.js').build();
  require('node:child_process').execFileSync(process.execPath,[path.join(root,'scripts/build-permissions.js')],{cwd:root,stdio:'inherit'});
  require('node:child_process').execFileSync(process.execPath,[path.join(root,'scripts/build-rest-policies.js')],{cwd:root,stdio:'inherit'});
  await fs.rm(out,{recursive:true,force:true});await fs.mkdir(out,{recursive:true});
  for(const file of files){await fs.mkdir(path.dirname(path.join(out,file)),{recursive:true});await fs.copyFile(path.join(root,file),path.join(out,file));}
  await fs.mkdir(path.join(out,'vendor','fcc-pmtiles'), {recursive:true});
  await fs.writeFile(path.join(out,'vendor','fcc-pmtiles','reader.js'),await require('./build-fcc-reader.js')());
  await fs.copyFile(path.join(root,'integrations','fcc-pmtiles','LICENSES.txt'),path.join(out,'vendor','fcc-pmtiles','LICENSES.txt'));
  for(const dir of ['leaflet','markercluster'])await fs.cp(path.join(root,'vendor',dir),path.join(out,'vendor',dir),{recursive:true});
  await fs.cp(path.join(root,'media','how-to'),path.join(out,'media','how-to'),{recursive:true});
  // Crawlable state pages are generated from the published index, so they cannot drift from the data.
  {
    const statePages=require('./build-state-pages.js'),servicePages=require('./build-service-pages.js'),restPages=require('./build-rest-area-pages.js'),freeSlugs=new Map(statePages.build().rows.map(r=>[statePages.slugOf(r.name),r.free])),restPages_=restPages.build({freeSlugs}),services=servicePages.build({freeSlugs,restSlugs:new Set(restPages_.rows.map(r=>r.slug))}),built=statePages.build({services:[...services.rows,...restPages_.rows]});
    const rest=restPages_,hikePages=require('./build-hike-pages.js').build(),gunnisonPages=require('./build-gunnison-pages.js').build(),moabPages=require('./build-moab-pages.js').build(),zionPages=require('./build-zion-pages.js').build();for(const files of [built.files,services.files,rest.files,hikePages.files,zionPages.files,moabPages.files,gunnisonPages.files])for(const [rel,html] of files){await fs.mkdir(path.dirname(path.join(out,rel)),{recursive:true});await fs.writeFile(path.join(out,rel),html);}
    // Keep the link and its generated destination in the same release.
    const guideFile=path.join(out,'guides.html'),guideHtml=await fs.readFile(guideFile,'utf8');
    if(!hikePages.files.has('hikes/index.html')||!guideHtml.includes('</h1>'))throw new Error('Missing Tahoe hub or guide heading');
    await fs.writeFile(guideFile,guideHtml.replace('</h1>','</h1>\n  <p><a href="/hikes/">Hikes for RV campers, including South Lake Tahoe trailhead parking</a></p>\n  <p><a href="/hikes/south-lake-tahoe.html">South Lake Tahoe hikes and trailhead parking</a></p>\n  <p><a href="/hikes/zion.html">Zion hikes, shuttle stops and RV access</a></p>\n  <p><a href="/hikes/moab.html">Moab hikes and Arches parking</a></p>\n  <p><a href="/hikes/gunnison.html">Gunnison hikes and Curecanti camping</a></p>'));
    await fs.writeFile(path.join(out,'sitemap.xml'),statePages.sitemap(new Map([built,services,rest,hikePages,zionPages,moabPages,gunnisonPages].flatMap(p=>[...p.files]))));
  }
  await fs.mkdir(path.join(out,'data','campsites'),{recursive:true});
  // Historical identities ship with the exact current catalogue that reserves them.
  const {raw:historyRaw}=require('./validate-history-release.js').validateHistoryRelease(path.join(root,'data/campsites'));
  await fs.writeFile(path.join(out,'data/campsites/withdrawn.json'),historyRaw);
  require('./check-replacements.js').checkFiles(path.join(root,'data/campsites'));
  for(const file of await fs.readdir(path.join(root,'data','campsites'))){if(/^[A-Z]{2}_merged\.geojson$/.test(file)||['index.json','search-index.json','identity-hosts.json','ridb-sites.json','coordinate-index.json','destinations.json','replacements.json','site-states.json'].includes(file))await fs.copyFile(path.join(root,'data','campsites',file),path.join(out,'data','campsites',file));}
  const amenityPath=path.join(root,'data','campsites','ridb-amenities.json');
  if(await fs.stat(amenityPath).then(s=>s.isFile()).catch(()=>false)){
    const raw=await fs.readFile(amenityPath);if(raw.length>2*1024*1024||!require('../data-quality.js').validRIDBAmenities(JSON.parse(raw)))throw new Error('Invalid optional RIDB amenity evidence');
    await fs.writeFile(path.join(out,'data','campsites','ridb-amenities.json'),raw);
  }
  const usfsPath=path.join(root,'data','campsites','usfs-site-amenities.json');
  if(await fs.stat(usfsPath).then(s=>s.isFile()).catch(()=>false)){
    const raw=await fs.readFile(usfsPath);if(raw.length>2*1024*1024||!require('../data-quality.js').validUSFSSiteAmenities(JSON.parse(raw)))throw new Error('Invalid optional Forest Service site evidence');
    await fs.writeFile(path.join(out,'data','campsites','usfs-site-amenities.json'),raw);
  }
  // The runtime loads this index and its state files separately from merged snapshots.
  await fs.cp(path.join(root,'data','campsites','agency'),path.join(out,'data','campsites','agency'),{recursive:true});
  const elevationRoot=path.join(root,'data','campsites','elevation');
  if(await fs.stat(elevationRoot).then(s=>s.isDirectory()).catch(()=>false))await fs.cp(elevationRoot,path.join(out,'data','campsites','elevation'),{recursive:true,filter:source=>{const rel=path.relative(elevationRoot,source).split(path.sep).join('/');return rel===''||rel==='index.json'||rel==='snapshots'||/^snapshots\/[a-f0-9]{24}(?:\/[A-Z]{2}\.json)?$/.test(rel);}});
  await fs.mkdir(path.join(out,'data','services'),{recursive:true});await fs.copyFile(path.join(root,'data','services','services.json'),path.join(out,'data','services','services.json'));
  const reviewPath=path.join(root,'data','services','dump-reviews.json');
  if(await fs.realpath(reviewPath)!==reviewPath)throw new Error('Dump station reviews must not follow symlinks');
  const reviewRaw=await fs.readFile(reviewPath),Services=require('../services.js');if(reviewRaw.length>Services.REVIEW_LIMIT)throw new Error('Dump station reviews exceed release bound');
  Services.validateReviews(JSON.parse(reviewRaw));await fs.writeFile(path.join(out,'data','services','dump-reviews.json'),reviewRaw);
  const finderRaw=JSON.stringify(require('./build-finders.js').load());if(Buffer.byteLength(finderRaw)>Services.FINDER_LIMIT)throw new Error('Finder lists exceed release bound');
  await fs.writeFile(path.join(out,'data','services','finders.json'),finderRaw);
  // Every region in the manifest ships only after it validates against its reviewed publisher.
  const restDir=path.join(root,'data','rest-areas'),restIndexPath=path.join(restDir,'index.json');
  if(await fs.realpath(restIndexPath)!==restIndexPath)throw new Error('Official rest-area release must not follow symlinks');
  const restIndexRaw=await fs.readFile(restIndexPath);if(restIndexRaw.length>16*1024)throw new Error('Official rest-area index exceeds release bound');
  const restIndex=require('../rest-areas.js').validateIndex(JSON.parse(restIndexRaw));
  await fs.mkdir(path.join(out,'data','rest-areas'),{recursive:true});
  for(const region of restIndex.regions){
    const restPath=path.join(restDir,region.file);
    if(await fs.realpath(restPath)!==restPath)throw new Error('Official rest-area release must not follow symlinks');
    const restRaw=await fs.readFile(restPath);
    if(restRaw.length>512*1024)throw new Error('Official rest-area catalogue exceeds release bound');
    const catalogue=require('../rest-areas.js').validate(JSON.parse(restRaw));
    if(catalogue.region!==region.region||catalogue.records.length!==region.records)throw new Error('Official rest-area index does not match its catalogue');
    await fs.writeFile(path.join(out,'data','rest-areas',region.file),restRaw);
  }
  await fs.writeFile(path.join(out,'data','rest-areas','index.json'),restIndexRaw);
  const statePolicyPath=path.join(root,'data','rest-areas','state-policies.json');
  if(await fs.realpath(statePolicyPath)!==statePolicyPath)throw new Error('State policies must not follow symlinks');
  const statePolicyRaw=await fs.readFile(statePolicyPath);if(statePolicyRaw.length>64*1024)throw new Error('State policies exceed release bound');
  require('../rest-areas.js').validatePolicies(JSON.parse(statePolicyRaw));
  await fs.writeFile(path.join(out,'data','rest-areas','state-policies.json'),statePolicyRaw);
  // National clearance candidates: exactly the manifest and the tiles it lists, each checked against its bytes and sha256
  // and validated by the client's own schema checks. Excluded-id records, the protected RI pilot and docs are not client data.
  const clearanceRoot=path.join(root,'data','clearances'),clearanceIndexPath=path.join(clearanceRoot,'index.json'),clearanceModule=require('../clearances.js');
  if(await fs.realpath(clearanceIndexPath)!==clearanceIndexPath)throw new Error('Clearance manifest must not follow symlinks');
  const clearanceIndexRaw=await fs.readFile(clearanceIndexPath);if(clearanceIndexRaw.length>1024*1024)throw new Error('Clearance manifest exceeds release bound');
  const clearanceIndex=clearanceModule.validateManifest(JSON.parse(clearanceIndexRaw));const clearanceFiles=['data/clearances/index.json'];let clearanceBytes=clearanceIndexRaw.length;
  await fs.mkdir(path.join(out,'data','clearances','tiles'),{recursive:true});
  for(const entry of clearanceIndex.tiles){
    const source=path.join(clearanceRoot,entry.path);
    if(await fs.realpath(source)!==source)throw new Error('Clearance tiles must not follow symlinks');
    const bytes=await fs.readFile(source);
    if(bytes.length!==entry.bytes||crypto.createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw new Error(`Clearance tile checksum mismatch: ${entry.path}`);
    clearanceModule.validateTile(JSON.parse(bytes),entry);
    await fs.writeFile(path.join(out,'data','clearances',entry.path),bytes);clearanceFiles.push('data/clearances/'+entry.path);clearanceBytes+=bytes.length;
  }
  const strayTiles=(await fs.readdir(path.join(clearanceRoot,'tiles'))).filter(name=>!clearanceIndex.tiles.some(e=>e.path==='tiles/'+name));
  if(strayTiles.length)throw new Error(`Clearance tiles not in the manifest: ${strayTiles.slice(0,5).join(', ')}`);
  await fs.writeFile(path.join(out,'data','clearances','index.json'),clearanceIndexRaw);
  // RI is protected in the national manifest, so the client reads the shipped RI pilot there. It ships only when valid.
  const pilotPath=path.join(clearanceRoot,'RI.json');
  if(await fs.realpath(pilotPath)!==pilotPath)throw new Error('Height-tag pilot must not follow symlinks');
  const pilotRaw=await fs.readFile(pilotPath);if(pilotRaw.length>512*1024)throw new Error('Height-tag pilot exceeds release bound');
  clearanceModule.validatePilot(JSON.parse(pilotRaw));
  await fs.writeFile(path.join(out,'data','clearances','RI.json'),pilotRaw);clearanceFiles.push('data/clearances/RI.json');clearanceBytes+=pilotRaw.length;
  await fs.writeFile(path.join(root,'dist','clearance-package.json'),JSON.stringify({files:clearanceFiles.length,bytes:clearanceBytes,manifest_sha256:crypto.createHash('sha256').update(clearanceIndexRaw).digest('hex')},null,1)+'\n');
  const serviceRoot=path.join(root,'data','services'),serviceRaw=await fs.readFile(path.join(serviceRoot,'index.json'));
  async function copyServiceGeneration(raw,expectedId){
    if(raw.length>1024*1024)throw new Error('Services manifest exceeds release bound');
    const index=JSON.parse(raw);
    if(index.version!==2||!/^[a-f0-9]{24}$/.test(index.snapshot_id)||(expectedId&&index.snapshot_id!==expectedId)||!Array.isArray(index.shards)||index.shards.length>4096)throw new Error('Invalid services release manifest');
    let count=0;const ids=new Set();
    for(const entry of index.shards){
      if(!/^[A-Za-z0-9_]{1,80}$/.test(entry.id)||ids.has(entry.id)||entry.url!==`snapshots/${index.snapshot_id}/${entry.id}.json`||!/^[a-f0-9]{64}$/.test(entry.sha256)||!Number.isSafeInteger(entry.bytes)||entry.bytes<1||entry.bytes>512*1024||!Number.isSafeInteger(entry.count)||entry.count<1||entry.count>1500)throw new Error('Invalid services release shard');
      ids.add(entry.id);const source=path.join(serviceRoot,entry.url),real=await fs.realpath(source);
      if(real!==source)throw new Error('Services release must not follow symlinks');
      const bytes=await fs.readFile(source);if(bytes.length!==entry.bytes||crypto.createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw new Error('Services release checksum mismatch');
      const data=JSON.parse(bytes);if(data.version!==2||data.snapshot_id!==index.snapshot_id||data.shard_id!==entry.id||!Array.isArray(data.items)||data.items.length!==entry.count)throw new Error('Services shard identity mismatch');
      const target=path.join(out,'data','services',entry.url);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);count+=entry.count;
    }
    if(count!==index.total)throw new Error('Services release count mismatch');
    const manifest=path.join(out,'data','services','snapshots',index.snapshot_id,'manifest.json');await fs.mkdir(path.dirname(manifest),{recursive:true});await fs.writeFile(manifest,raw);
    return index;
  }
  const serviceIndex=await copyServiceGeneration(serviceRaw);
  const prior=[];
  for(const entry of await fs.readdir(path.join(serviceRoot,'snapshots'),{withFileTypes:true})){
    if(entry.name===serviceIndex.snapshot_id||!/^[a-f0-9]{24}$/.test(entry.name))continue;
    if(!entry.isDirectory()||entry.isSymbolicLink())throw new Error('Invalid services snapshot directory');
    const file=path.join(serviceRoot,'snapshots',entry.name,'manifest.json');if(await fs.realpath(file)!==file)throw new Error('Services manifest must not follow symlinks');
    const raw=await fs.readFile(file);if(raw.length>1024*1024)throw new Error('Services predecessor manifest exceeds bound');
    const index=JSON.parse(raw),stamp=Date.parse(index.generated_at);if(index.snapshot_id!==entry.name||!Number.isFinite(stamp))throw new Error('Invalid services predecessor identity');
    prior.push({id:entry.name,raw,stamp});
  }
  if(prior.length>2)throw new Error('Services source snapshot retention exceeds release bound');
  for(const item of prior.sort((a,b)=>b.stamp-a.stamp))await copyServiceGeneration(item.raw,item.id);
  await fs.writeFile(path.join(out,'data','services','index.json'),serviceRaw);
  for(const file of ['places-us.json','places-us.LICENSE.txt','health.json'])await fs.copyFile(path.join(root,'data',file),path.join(out,'data',file));
  if(process.env.KAMPTRAIL_PUBLIC_URL){
    const base=new URL(process.env.KAMPTRAIL_PUBLIC_URL);
    if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash)throw new Error('KAMPTRAIL_PUBLIC_URL must be an HTTPS website URL without credentials, query or fragment');
    if(!base.pathname.endsWith('/'))base.pathname+='/';
    for(const name of ['index.html','how-to.html']){
      const page=path.join(out,name),pageUrl=name==='index.html'?base.href:new URL(name,base).href;
      let html=await fs.readFile(page,'utf8');
      html=html.replace(/(<link rel="canonical" href=")[^"]*(">)/,`$1${pageUrl}$2`)
        .replace(/(<meta property="og:url" content=")[^"]*(">)/,`$1${pageUrl}$2`)
        .replace(/(<meta property="og:image" content=")[^"]*(">)/,`$1${new URL('og.png',base).href}$2`);
      await fs.writeFile(page,html);
    }
  }
  // Contributions API: only these public PHP entry points and their private helpers. Never configuration or credentials.
  const apiFiles=['api/stay-nps.php','api/_lib/stay-nps.php','api/stay-elevation.php','api/_lib/stay-elevation.php','api/stay-fire.php','api/_lib/stay-fire.php','api/_lib/notifications.php','api/_lib/notification-worker.php','api/_lib/phpmailer/Exception.php','api/_lib/phpmailer/PHPMailer.php','api/_lib/phpmailer/SMTP.php','api/_lib/phpmailer/LICENSE','api/_lib/phpmailer/UPSTREAM.txt','api/.htaccess','api/health.php','api/drive-times.php','api/clearance-reports.php','api/_lib/clearance-reports.php','api/environment.php','api/_lib/environment.php','api/forecast.php','api/_lib/forecast.php','api/stay-weather.php','api/_lib/stay-weather.php','api/route.php','api/_lib/routing.php','api/community.php','api/community-discovery.php','api/_lib/observations.php','api/photo.php','api/submit.php','api/_lib/feedback.php','api/status.php','api/admin.php','api/fcc-setup.php','api/_lib/.htaccess','api/_lib/bootstrap.php','api/_lib/community.php','api/_lib/community-admin.php','api/_lib/migrations.php','api/permissions.php','api/route-elevation.php','api/_lib/route-elevation.php','api/_lib/permissions.php','api/_lib/permissions-migration.php','api/_lib/permissions-admin.php','api/_lib/permission-evidence.php'];
  await fs.mkdir(path.join(out,'api','_lib'),{recursive:true});
  for(const file of apiFiles){await fs.mkdir(path.dirname(path.join(out,file)),{recursive:true});await fs.copyFile(path.join(root,file),path.join(out,file));}
  const permissionRoot=path.join(root,'api','_data','permissions');
  for(const file of await fs.readdir(permissionRoot)){
    if(!/^(?:[a-f0-9]{2}\.json|official\.json|manifest\.json|\.htaccess)$/.test(file))throw new Error('Unexpected protected permission asset');
    const rel=path.posix.join('api','_data','permissions',file),stat=await fs.lstat(path.join(root,rel));
    if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Invalid protected permission asset');
    await fs.mkdir(path.dirname(path.join(out,rel)),{recursive:true});await fs.copyFile(path.join(root,rel),path.join(out,rel));apiFiles.push(rel);
  }
  for(const file of await fs.readdir(path.join(root,'api'),{recursive:true})){
    const rel=path.posix.join('api',file.split(path.sep).join('/'));
    if((await fs.stat(path.join(root,rel))).isFile()&&!apiFiles.includes(rel))throw new Error(`Unlisted API file would be skipped: ${rel}. Add it to apiFiles deliberately.`);
  }
  const mapModules=JSON.parse(await fs.readFile(path.join(root,'scripts/map-modules.json'),'utf8'));
  const joined=(await Promise.all(mapModules.map(file=>fs.readFile(path.join(root,file),'utf8')))).join('\n;\n');
  const packed=await require('esbuild').transform(joined,{minify:true,target:'es2020',legalComments:'inline'});
  await fs.writeFile(path.join(out,'app.bundle.js'),packed.code);
  const scriptTags=mapModules.map(file=>`  <script type="application/x-kamptrail-map" data-src="${file}?v=${require('../package.json').version}"></script>\n`).join('');
  const htmlFile=path.join(out,'index.html');
  await fs.writeFile(htmlFile,replaceScriptBlock(await fs.readFile(htmlFile,'utf8'),scriptTags,`  <script type="application/x-kamptrail-map" data-src="app.bundle.js?v=${require('../package.json').version}"></script>\n`,'Map'));
  const analyticsModules=['consent-analytics.js','consent-controls.js','analytics-bootstrap.js','analytics-settings.js'];
  const analyticsSource=(await Promise.all(analyticsModules.map(file=>fs.readFile(path.join(root,file),'utf8')))).join('\n;\n');
  const analyticsPacked=await require('esbuild').transform(analyticsSource,{minify:true,target:'es2020',legalComments:'inline'});
  await fs.writeFile(path.join(out,'analytics.bundle.js'),analyticsPacked.code);
  const analyticsTags=analyticsModules.map(file=>`  <script defer src="${file}?v=${require('../package.json').version}"></script>\n`).join('');
  await fs.writeFile(htmlFile,replaceScriptBlock(await fs.readFile(htmlFile,'utf8'),analyticsTags,`  <script defer src="analytics.bundle.js?v=${require('../package.json').version}"></script>\n`,'Analytics'));
  // Every other public page loads the same bundle so a saved choice applies site-wide.
  // These pages draw no controls: the bundle reads the stored choice and nothing else.
  {
    const version=require('../package.json').version,pages=[];
    for(const name of ['about.html','guides.html','how-to.html','plan.html','privacy.html','safety.html','terms.html','tools.html','updates.html'])pages.push([name,'analytics.bundle.js']);
    for(const dir of ['free-camping','rv-dump-stations','rv-water-fill','rest-areas','hikes'])for(const name of await fs.readdir(path.join(out,dir)).catch(()=>[]))if(name.endsWith('.html'))pages.push([path.posix.join(dir,name),'/analytics.bundle.js']);
    for(const [rel,src] of pages){
      const file=path.join(out,rel),html=await fs.readFile(file,'utf8');
      if(html.includes('analytics.bundle.js')||html.split('</body>').length!==2)throw new Error(`Cannot add the analytics bundle exactly once to ${rel}`);
      await fs.writeFile(file,require('./phone-tables.js').phoneTables(html).replace('</body>',`<script defer src="${src}?v=${version}"></script>\n</body>`));
    }
  }
  // Ship only the browser-safe access module from scripts, fingerprinted with the shell.
  await fs.copyFile(path.join(root,'scripts/zion-access.js'),path.join(out,'zion-access.js'));
  await fs.copyFile(path.join(root,'scripts/moab-access.js'),path.join(out,'moab-access.js'));
  await fs.copyFile(path.join(root,'scripts/gunnison-access.js'),path.join(out,'gunnison-access.js'));
  const swFile=path.join(out,'service-worker.js');
  let worker=(await fs.readFile(swFile,'utf8')).replace('scripts/zion-access.js','zion-access.js').replace('scripts/moab-access.js','moab-access.js').replace('scripts/gunnison-access.js','gunnison-access.js');
  for(const file of mapModules)worker=worker.replaceAll("'"+file+"',",'').replaceAll(",'"+file+"'",'');
  for(const file of analyticsModules)worker=worker.replaceAll("'"+file+"',",'').replaceAll(",'"+file+"'",'');
  worker=worker.replace("'locale.js',","'locale.js','app.bundle.js','analytics.bundle.js',");
  // 2.63.0 (PR #259 P0-1): asset generations. A same-version candidate must never run an older routing engine.
  // 1. Every first-party script and style the app page loads gets a content-addressed name (plan-stay.<hash>.js).
  //    The page itself is always fetched from the network, so even a worker still serving an older shell cannot
  //    match the new names and fetches the current files. The original names stay for other pages.
  //    analytics.bundle.js keeps its name: the preview replaces that file with a stub.
  // 2. The worker's shell list names the same URLs the page requests, query included, so cache lookups match exactly.
  // 3. SHELL_DIGEST, a hash of every shell file, names the worker's shell and locale caches. Any content change changes
  //    the worker's bytes, so returning visitors install it and older caches are removed on activation.
  {
    const crypto=require('node:crypto'),version=require('../package.json').version,htmlFile=path.join(out,'index.html');
    let html=(await fs.readFile(htmlFile,'utf8')).replace('scripts/zion-access.js','zion-access.js').replace('scripts/moab-access.js','moab-access.js').replace('scripts/gunnison-access.js','gunnison-access.js');
    const renamed=new Map();
    html=html.replace(/(\s(?:src|data-src|href)=")([A-Za-z0-9_.-]+\.(?:js|css))\?v=([0-9][0-9.]*)"/g,(m,attr,file,v)=>{
      if(file==='analytics.bundle.js'||v!==version)return m;
      if(!renamed.has(file)){
        const body=require('node:fs').readFileSync(path.join(out,file));
        const hashed=file.replace(/\.(js|css)$/,`.${crypto.createHash('sha256').update(body).digest('hex').slice(0,10)}.$1`);
        require('node:fs').writeFileSync(path.join(out,hashed),body);
        renamed.set(file,hashed);
      }
      return `${attr}${renamed.get(file)}?v=${v}"`;
    });
    if(!renamed.has('zion-access.js')||!renamed.has('gunnison-access.js')||!renamed.has('moab-access.js')||!renamed.has('plan-stay.js')||!renamed.has('excursions.js')||!renamed.has('app.bundle.js'))throw new Error('Asset generations: the routing scripts were not fingerprinted');
    await fs.writeFile(htmlFile,html);
    for(const [file,hashed] of renamed){
      const entry=`'${file}'`;
      if(!worker.includes(entry))throw new Error(`Asset generations: ${file} is not in the worker shell`);
      worker=worker.split(entry).join(`'${hashed}?v=${version}'`);
    }
    const shell=[...worker.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(x=>x[1].replace(/^\.\//,'').replace(/\?.*$/,'')).filter(f=>f&&f!=='index.html');
    const digest=crypto.createHash('sha256');
    for(const f of [...new Set([...shell,'locale-es.js','locale-fr.js'])].sort()){digest.update(f+'\0');digest.update(require('node:fs').readFileSync(path.join(out,f)));}
    const stamp=digest.digest('hex').slice(0,12);
    if(!worker.includes("const SHELL_DIGEST = 'source';"))throw new Error('Asset generations: the worker has no SHELL_DIGEST');
    worker=worker.replace("const SHELL_DIGEST = 'source';",`const SHELL_DIGEST = '${stamp}';`);
    console.log(`Asset generation ${stamp}: ${renamed.size} fingerprinted files`);
  }
  await fs.writeFile(swFile,worker);
  // Prefer the app over a hosting provider's default landing page.
  await fs.copyFile(path.join(root,'hosting.htaccess'),path.join(out,'.htaccess'));
  console.log(`MVP static release built: ${out}`);
})().catch(error=>{console.error(error);process.exitCode=1;});
