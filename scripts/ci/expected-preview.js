'use strict';
// 2.66.3 (WO-08 L3): the regional mobile checks compare the preview record with the pull request that triggered
// them (EXPECTED_PR, from the workflow event) and with the expected version, never with a fixed PR number.
function expectedPr(env = process.env) {
  const raw = env.EXPECTED_PR;
  if (typeof raw !== 'string' || !/^[1-9]\d{0,8}$/.test(raw)) throw new Error('EXPECTED_PR must be the number of the pull request under test');
  return Number(raw);
}
function checkPreview(release, {env = process.env, version} = {}) {
  const pr = expectedPr(env);
  if (!release || release.preview !== true) throw new Error('release.json is not a preview record');
  if (release.pr !== pr) throw new Error(`The preview record names PR ${release.pr}; this run tests PR ${pr}`);
  if (typeof version !== 'string' || !version || release.version !== version) throw new Error(`The preview record names version ${release.version}; expected ${version}`);
  return pr;
}
module.exports = {expectedPr, checkPreview};
