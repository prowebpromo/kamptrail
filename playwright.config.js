const { defineConfig } = require('@playwright/test');
const port=process.env.PORT||8765;
module.exports = defineConfig({
  testDir: './tests/browser',
  testMatch: ['upgrade-2610.spec.js','map-usability.spec.js','trail-areas.spec.js','ohv.spec.js','trails.spec.js','overnight-parking.spec.js','carrier-coverage.spec.js','tourism-review.spec.js','historical-listings.spec.js','analytics-backup.spec.js','offline-closeout.spec.js','beta.spec.js','website.spec.js','remediation.spec.js','feedback.spec.js','campsite-videos.spec.js','land-guidance.spec.js','locale.spec.js','app.spec.js','saved-stops.spec.js','upgrade.spec.js','features.spec.js','perf.spec.js','reports.spec.js','community.spec.js','routes.spec.js','access-routing.spec.js','identity-merges.spec.js','mvum.spec.js','fcc-setup.spec.js','discovery.spec.js','environment.spec.js','fee-evidence.spec.js','elevation.spec.js','forecast.spec.js','services.spec.js','services-routes.spec.js','permissions.spec.js','rest-areas.spec.js','ridb-amenities.spec.js','usfs-site-amenities.spec.js','amenity-evidence.spec.js','rig-evidence.spec.js','rig-profile.spec.js','route-elevation.spec.js','camping-care.spec.js','clearances.spec.js','route-clearance.spec.js','identity.spec.js','agency-load.spec.js','review-dimensions-staging.spec.js','firewx.spec.js'],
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
