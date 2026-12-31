// Isolated PR #336 acceptance probe. Never merge this test.
const {test,expect}=require('@playwright/test');
test('PR 336 controlled artifact replacement probe',()=>{
  const attempt=Number(process.env.GITHUB_RUN_ATTEMPT);
  console.log('Artifact replacement probe',process.env.GITHUB_RUN_ID,'attempt',attempt,'group',process.env.GROUP);
  expect(attempt,'Intentional first-attempt failure for the isolated PR 336 probe').toBeGreaterThan(1);
});
