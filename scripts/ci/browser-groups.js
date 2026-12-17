#!/usr/bin/env node
'use strict';
// Split the browser suite into isolated groups for separate CI runners, then prove the groups ran it all.
//
//   plan   <list.json> <durations.json> <groups> <out.json>
//          Assign every spec file Playwright lists to one group, balanced by historical seconds per file
//          (longest first, each to the lightest group). A file with no history gets the median. Files keep
//          their own test order because a file is never split.
//   files  <plan.json> <group>          Print one group's files, one per line, for `playwright test`.
//   verify <list.json> <plan.json> <result.json>...
//          Every listed test must appear in exactly one group's results, with the status Playwright expected,
//          and no test may appear that was not listed. A test skipped at run time (not declared skipped in
//          the list) fails verification, so a runner missing PHP or Chrome cannot pass by skipping.
//   durations <result.json>... <out.json>  Seconds per file from a verified run, to refresh the history.
const fs = require('node:fs');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function specs(report) {
  const out = [];
  const walk = suite => { for (const spec of suite.specs || []) out.push(spec); for (const child of suite.suites || []) walk(child); };
  for (const suite of report.suites || []) walk(suite);
  return out;
}
const fileOf = spec => spec.file;

function plan(list, history, groups) {
  if (!Number.isInteger(groups) || groups < 1) throw new Error('groups must be a positive integer');
  if (list.errors?.length) throw new Error('Playwright reported errors while listing tests: ' + JSON.stringify(list.errors).slice(0, 500));
  const files = [...new Set(specs(list).map(fileOf))].sort();
  if (!files.length) throw new Error('Playwright listed no browser tests');
  const known = files.filter(f => Number.isFinite(history[f]) && history[f] > 0).map(f => history[f]).sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 30;
  const weight = f => Number.isFinite(history[f]) && history[f] > 0 ? history[f] : median;
  const bins = Array.from({length: groups}, (_, i) => ({group: i + 1, seconds: 0, files: []}));
  for (const f of [...files].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b))) {
    const bin = bins.reduce((low, b) => b.seconds < low.seconds ? b : low);
    bin.files.push(f); bin.seconds += weight(f);
  }
  for (const b of bins) { b.files.sort(); b.seconds = Math.round(b.seconds); }
  const assigned = bins.flatMap(b => b.files);
  if (assigned.length !== files.length || new Set(assigned).size !== files.length) throw new Error('Group plan lost or duplicated a file');
  return {groups: bins, files, new_files: files.filter(f => !(history[f] > 0)), median_seconds: median};
}

function verify(list, planned, results) {
  const problems = [];
  const expected = new Map(specs(list).map(s => [s.id, s]));
  const declaredSkip = new Set(specs(list).filter(s => s.tests.every(t => t.expectedStatus === 'skipped')).map(s => s.id));
  const planFiles = planned.groups.flatMap(g => g.files);
  const listed = [...new Set([...expected.values()].map(fileOf))].sort();
  if (JSON.stringify([...planFiles].sort()) !== JSON.stringify(listed)) problems.push('The group plan does not cover exactly the listed files');
  if (new Set(planFiles).size !== planFiles.length) problems.push('A file is assigned to more than one group');
  if (results.length !== planned.groups.length) problems.push(`Expected ${planned.groups.length} group results, found ${results.length}`);
  const seen = new Map();
  let passed = 0, skipped = 0;
  results.forEach((report, i) => {
    for (const e of report.errors || []) problems.push(`Group result ${i + 1} reports an error: ${String(e.message || e).slice(0, 200)}`);
    for (const spec of specs(report)) {
      const where = `${spec.file}:${spec.line} ${spec.title}`;
      if (!expected.has(spec.id)) { problems.push(`Not in the list: ${where}`); continue; }
      seen.set(spec.id, (seen.get(spec.id) || 0) + 1);
      for (const test of spec.tests) {
        const runs = test.results || [];
        if (!runs.length) { problems.push(`Did not run: ${where}`); continue; }
        if (runs.length > 1) problems.push(`Ran more than once (retry): ${where}`);
        const status = runs[runs.length - 1].status;
        if (status === 'skipped') {
          if (declaredSkip.has(spec.id)) skipped++; else problems.push(`Skipped at run time: ${where}`);
        } else if (status !== 'passed' || test.expectedStatus !== 'passed') problems.push(`${status}: ${where}`);
        else passed++;
      }
    }
  });
  for (const [id, spec] of expected) {
    const n = seen.get(id) || 0;
    if (n === 0) problems.push(`Missing from every group: ${spec.file}:${spec.line} ${spec.title}`);
    if (n > 1) problems.push(`Ran in ${n} groups: ${spec.file}:${spec.line} ${spec.title}`);
  }
  return {ok: problems.length === 0, expected: expected.size, passed, skipped_as_declared: skipped, problems};
}

function durations(results) {
  const out = {};
  for (const report of results) for (const spec of specs(report)) for (const test of spec.tests)
    for (const r of test.results || []) out[spec.file] = (out[spec.file] || 0) + (r.duration || 0) / 1000;
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(v * 10) / 10]));
}

module.exports = {plan, verify, durations, specs};

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'plan') {
      const [listFile, historyFile, groups, out] = args;
      const p = plan(read(listFile), read(historyFile), Number(groups));
      fs.writeFileSync(out, JSON.stringify(p, null, 1) + '\n');
      for (const g of p.groups) console.log(`group ${g.group}: ${g.files.length} files, ~${g.seconds}s`);
      if (p.new_files.length) console.log('No history yet, weighted at the median: ' + p.new_files.join(', '));
    } else if (cmd === 'files') {
      const g = read(args[0]).groups.find(x => x.group === Number(args[1]));
      if (!g || !g.files.length) throw new Error('No files for group ' + args[1]);
      process.stdout.write(g.files.map(f => 'tests/browser/' + f).join('\n') + '\n');
    } else if (cmd === 'verify') {
      const [listFile, planFile, ...resultFiles] = args;
      const v = verify(read(listFile), read(planFile), resultFiles.map(read));
      console.log(`${v.passed} passed, ${v.skipped_as_declared} declared skips, ${v.expected} listed`);
      for (const p of v.problems.slice(0, 200)) console.error(p);
      if (!v.ok) { console.error(`Browser verification failed: ${v.problems.length} problem(s)`); process.exitCode = 1; }
    } else if (cmd === 'durations') {
      const out = args.pop();
      fs.writeFileSync(out, JSON.stringify(durations(args.map(read)), null, 1) + '\n');
    } else throw new Error('Usage: browser-groups.js plan|files|verify|durations ...');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
