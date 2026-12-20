'use strict';
// Publish built files only. Keep the preceding release as the Git parent for rollback.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const args=process.argv.slice(2),flag=name=>args.includes(name),option=name=>{const i=args.indexOf(name);return i>=0?args[i+1]:null;};
const positional=args.filter((a,i)=>!a.startsWith('--')&&!['--expect-source'].includes(args[i-1]));
const root=process.cwd(),out=path.resolve(positional[0]||'dist/kamptrail');
// --dry-run does every check and builds the release commit, then stops before the push.
// --expect-source <sha> refuses to publish unless the checked-out commit is the one that was validated.
const dryRun=flag('--dry-run'),expectSource=option('--expect-source');
const branch='refs/heads/hostinger';
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'kamptrail-release-'));
const env={...process.env,GIT_INDEX_FILE:path.join(scratch,'index'),
  GIT_AUTHOR_NAME:'github-actions[bot]',GIT_AUTHOR_EMAIL:'41898282+github-actions[bot]@users.noreply.github.com',
  GIT_COMMITTER_NAME:'github-actions[bot]',GIT_COMMITTER_EMAIL:'41898282+github-actions[bot]@users.noreply.github.com'};
function git(args){return execFileSync('git',args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}
try{
  for(const file of ['index.html','service-worker.js','data/campsites/index.json','data/campsites/agency/index.json']){
    if(!fs.statSync(path.join(out,file)).isFile())throw new Error(`Missing release dependency: ${file}`);
  }
  for(const file of ['.git','.env','package.json','scripts','.github']){
    if(fs.existsSync(path.join(out,file)))throw new Error(`Source or secret file in release: ${file}`);
  }
  const source=git(['rev-parse','HEAD']);
  if(expectSource&&source!==expectSource)throw new Error(`Checked-out commit ${source} is not the validated commit ${expectSource}; publication stopped`);
  // 2.62.1: the manifest names the app version and worker cache it ships, and they must agree with the package.
  const stampsNow=require('./release-stamps.js').packageStamps(out);
  if(stampsNow.problem)throw new Error(stampsNow.problem+'; publication stopped');
  fs.writeFileSync(path.join(out,'release.json'),JSON.stringify({source_commit:source,version:stampsNow.version,cache:stampsNow.cache,shell:stampsNow.shell})+'\n');
  const remote=spawnSync('git',['ls-remote','--exit-code','origin',branch],{cwd:root,env,encoding:'utf8'});
  if(![0,2].includes(remote.status))throw new Error('Unable to inspect the previous release; publication stopped');
  let parent;
  if(remote.status===0){git(['fetch','--no-tags','origin',branch]);parent=git(['rev-parse','FETCH_HEAD']);}
  // Never publish a commit older than the live release. A rerun of an old workflow run, or an older run that
  // finishes late, must not replace newer files. Rollback stays a Hostinger-side redeploy of an earlier
  // release commit (docs/HOSTINGER_DEPLOYMENT.md).
  if(parent){
    // 2.66.2 (WO-08 M12): an existing release must name its full source commit before ancestry is checked. A missing
    // or unreadable release.json, or a source_commit that is not a full lowercase SHA, stops publication. Only the
    // first publication, with no release branch yet, has no parent to check.
    const shown=spawnSync('git',['show',`${parent}:release.json`],{cwd:root,env,encoding:'utf8'});
    if(shown.status!==0)throw new Error('The live release.json cannot be read; publication stopped');
    let published;
    try{published=JSON.parse(shown.stdout)?.source_commit;}catch{throw new Error('The live release.json cannot be read; publication stopped');}
    if(typeof published!=='string'||!/^[0-9a-f]{40}$/.test(published))throw new Error('The live release.json names no full source commit; publication stopped');
    if(published!==source){
      if(spawnSync('git',['cat-file','-e',`${published}^{commit}`],{cwd:root,env}).status!==0)git(['fetch','--no-tags','origin',published]);
      const ancestor=(a,b)=>spawnSync('git',['merge-base','--is-ancestor',a,b],{cwd:root,env}).status===0;
      if(ancestor(source,published))throw new Error(`${source} is older than the published release ${published}; publication stopped`);
      if(!ancestor(published,source))throw new Error(`${source} does not descend from the published release ${published}; publication stopped`);
    }
    console.log(`Published release is from ${published}; ${source} may replace it`);
  }
  git(['read-tree','--empty']);
  git([`--work-tree=${out}`,'add','--all','--force']);
  const tree=git(['write-tree']);
  // 2.62.1: changed app code must carry a new app version and a new worker cache name. 2.62.0 shipped without
  // either, so returning visitors could be served a mix of old and new shell files while the worker installed.
  if(parent&&tree!==git(['rev-parse',`${parent}^{tree}`])){
    const stamps=require('./release-stamps.js');
    const before=spawnSync('git',['show',`${parent}:index.html`],{cwd:root,env,encoding:'utf8'}).stdout||'';
    const beforeWorker=spawnSync('git',['show',`${parent}:service-worker.js`],{cwd:root,env,encoding:'utf8'}).stdout||'';
    const changed=git(['diff-tree','-r','--name-only',`${parent}^{tree}`,tree]).split('\n').filter(Boolean);
    const problem=stamps.check({changed,before:{index:before,worker:beforeWorker},
      after:{index:fs.readFileSync(path.join(out,'index.html'),'utf8'),worker:fs.readFileSync(path.join(out,'service-worker.js'),'utf8')}});
    if(problem)throw new Error(problem+'; publication stopped');
  }
  if(parent&&tree===git(['rev-parse',`${parent}^{tree}`])){
    console.log(`Release unchanged: ${parent}`);
  }else{
    const commit=git(['commit-tree',tree,...(parent?['-p',parent]:[]),'-m',`Deploy KampTrail from ${source}`]);
    if(dryRun){console.log(`Dry run: would publish release ${commit} from ${source}. Nothing was pushed.`);}
    else{git(['push','origin',`${commit}:${branch}`]);console.log(`Published release ${commit} from ${source}`);}
  }
}catch(error){console.error(error.message);process.exitCode=1;}
finally{fs.rmSync(scratch,{recursive:true,force:true});}
