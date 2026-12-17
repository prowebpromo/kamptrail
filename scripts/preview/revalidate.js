#!/usr/bin/env node
'use strict';
// Trusted publish job: decide, from GitHub's own records, whether a pull request head may be published to preview.
// Run once before the artifact is downloaded and again immediately before the push.
//
//   node scripts/preview/revalidate.js --repo prowebpromo/kamptrail --pr <n> --sha <40 hex> [--expect-artifact <id>]
// Needs GITHUB_TOKEN (pull-requests, actions and checks read). Writes build_run_id, artifact_id, artifact_name and
// artifact_digest to GITHUB_OUTPUT when set. Exit 1 with reasons when publication must not happen.

const REPO = 'prowebpromo/kamptrail';
const TEST_WORKFLOW = '.github/workflows/test.yml';
const BUILD_WORKFLOW = '.github/workflows/preview-build.yml';
const BAD_CONCLUSIONS = new Set(['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale']);
const SHA = /^[0-9a-f]{40}$/;

const artifactName = sha => `kamptrail-preview-${sha}`;

// The newest run of one workflow for this commit from a pull_request event. A newer failed rerun wins over an older pass.
function latestRun(runs, workflowPath, sha) {
  return (runs || []).filter(r => r && r.path === workflowPath && r.event === 'pull_request' && r.head_sha === sha)
    .sort((a, b) => (b.id - a.id) || ((b.run_attempt || 1) - (a.run_attempt || 1)))[0] || null;
}

/**
 * Pure decision. Inputs are GitHub REST API objects.
 * @returns {{ok:boolean, reasons:string[], buildRunId?:number, artifact?:{id:number,name:string,digest:string|null}}}
 */
function evaluate({requested, pull, runs, checkRuns, artifacts, expectArtifactId = null}) {
  const reasons = [], {pr, sha, repo = REPO} = requested || {};
  if (!Number.isSafeInteger(pr) || pr < 1) reasons.push('The pull request number is invalid');
  if (!SHA.test(sha || '')) reasons.push('The requested commit is not a full commit id');
  if (reasons.length) return {ok: false, reasons};
  if (!pull || pull.number !== pr) return {ok: false, reasons: [`Pull request #${pr} was not found`]};
  if (pull.state !== 'open' || pull.merged) reasons.push(`Pull request #${pr} is not open`);
  if (pull.base?.ref !== 'main') reasons.push(`Pull request #${pr} does not target main`);
  if (pull.head?.repo?.full_name !== repo) reasons.push('The pull request comes from a fork. Preview publishes branches of this repository only');
  if (pull.head?.sha !== sha) reasons.push(`Stale build: the pull request head is ${pull.head?.sha}, not the requested ${sha}`);
  const tests = latestRun(runs, TEST_WORKFLOW, sha), build = latestRun(runs, BUILD_WORKFLOW, sha);
  for (const [label, run] of [['Test KampTrail', tests], ['Preview build', build]]) {
    if (!run) reasons.push(`${label} has not run for ${sha}`);
    else if (run.status !== 'completed') reasons.push(`${label} is still running for ${sha}`);
    else if (run.conclusion !== 'success') reasons.push(`${label} concluded ${run.conclusion} for ${sha}`);
  }
  if (!Array.isArray(checkRuns)) reasons.push('Check runs could not be read');
  else {
    for (const c of checkRuns) {
      if (c.status !== 'completed') reasons.push(`Check ${c.name} is still ${c.status}`);
      else if (BAD_CONCLUSIONS.has(c.conclusion)) reasons.push(`Check ${c.name} concluded ${c.conclusion}`);
    }
    if (!checkRuns.some(c => c.name === 'regression' && c.conclusion === 'success')) reasons.push('The regression check has not passed on this commit');
  }
  let artifact = null;
  if (build && build.conclusion === 'success') {
    const found = (artifacts || []).filter(a => a && a.name === artifactName(sha));
    if (found.length !== 1) reasons.push(`Expected one artifact ${artifactName(sha)} in run ${build.id}, found ${found.length}`);
    else {
      const a = found[0];
      if (a.expired) reasons.push('The preview artifact has expired. Rerun the Preview build workflow');
      if (a.workflow_run?.id !== build.id || a.workflow_run?.head_sha !== sha) reasons.push('The preview artifact does not belong to the validated build run');
      if (expectArtifactId !== null && a.id !== expectArtifactId) reasons.push(`Different artifact: ${a.id} is not the validated ${expectArtifactId}`);
      artifact = {id: a.id, name: a.name, digest: a.digest || null};
    }
  }
  return reasons.length ? {ok: false, reasons} : {ok: true, reasons: [], buildRunId: build.id, artifact};
}

async function api(token, route) {
  const res = await fetch(`https://api.github.com/${route}`, {headers: {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'kamptrail-preview-revalidate'}});
  if (!res.ok) throw new Error(`GitHub API ${route} returned ${res.status}`);
  return res.json();
}

async function gather({repo, pr, sha, token}) {
  const pull = await api(token, `repos/${repo}/pulls/${pr}`);
  const runs = (await api(token, `repos/${repo}/actions/runs?head_sha=${sha}&event=pull_request&per_page=100`)).workflow_runs;
  const checkRuns = [];
  for (let page = 1; page <= 5; page++) {
    const batch = (await api(token, `repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=100&page=${page}`)).check_runs;
    checkRuns.push(...batch);
    if (batch.length < 100) break;
  }
  const build = latestRun(runs, BUILD_WORKFLOW, sha);
  const artifacts = build ? (await api(token, `repos/${repo}/actions/runs/${build.id}/artifacts?per_page=100`)).artifacts : [];
  return {pull, runs, checkRuns, artifacts};
}

module.exports = {evaluate, latestRun, artifactName, TEST_WORKFLOW, BUILD_WORKFLOW};

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
    const repo = opt('--repo') || REPO, pr = Number(opt('--pr')), sha = opt('--sha');
    const expect = opt('--expect-artifact'), expectArtifactId = expect ? Number(expect) : null;
    const token = process.env.GITHUB_TOKEN;
    if (!token) throw new Error('GITHUB_TOKEN is required');
    if (!SHA.test(sha || '') || !Number.isSafeInteger(pr)) throw new Error('--pr and a full --sha are required');
    const result = evaluate({requested: {repo, pr, sha}, expectArtifactId, ...await gather({repo, pr, sha, token})});
    if (!result.ok) { console.error('Preview publication refused:\n' + result.reasons.join('\n')); process.exitCode = 1; return; }
    console.log(`PR #${pr} head ${sha} is current and every check passed. Build run ${result.buildRunId}, artifact ${result.artifact.id}.`);
    if (process.env.GITHUB_OUTPUT) require('node:fs').appendFileSync(process.env.GITHUB_OUTPUT,
      `build_run_id=${result.buildRunId}\nartifact_id=${result.artifact.id}\nartifact_name=${result.artifact.name}\nartifact_digest=${result.artifact.digest || ''}\n`);
  })().catch(e => { console.error(e.message); process.exitCode = 1; });
}
