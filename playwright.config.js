const { defineConfig } = require('@playwright/test');
const port=process.env.PORT||8765;
module.exports = defineConfig({
  testDir: './tests/browser',
  // Every spec file runs. CI splits them into groups (scripts/ci/browser-groups.js) and verifies that none is lost.
  testMatch: '*.spec.js',
  timeout: 45000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', {open:'never'}]],
  use: {
    baseURL: process.env.BASE_URL || `http://127.0.0.1:${port}`,
    viewport: {width:1440,height:1000},
    launchOptions: process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']} : {},
    trace:'retain-on-failure'
  },
  webServer: {command:'node scripts/serve.js',url:`http://127.0.0.1:${port}`,reuseExistingServer:!process.env.CI,stdout:'ignore',stderr:'ignore'}
});
