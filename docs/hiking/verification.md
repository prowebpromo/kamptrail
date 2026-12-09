# Verifying nearby hiking trails

The app queries the USGS trail service when the visitor enables the hiking layer for a selected campground. The offline Node and Playwright tests use synthetic trail geometry. Run `npm test` and `npm run test:browser` for regression coverage.

For a live browser check, install dependencies, run `npm run build:search`, and run `node scripts/acceptance/hiking-live-browser.js` from a Git checkout with Chrome or Playwright Chromium available. Set `CHROMIUM_PATH` when using an installed Chrome executable. The check opens public campground links, verifies zero trail requests before activation, and checks both radii, rendered lines, difficulty labels, and USGS credits. It writes screenshots and a JSON report under `test-results/hiking-live-browser/`.

[PR #210](https://github.com/prowebpromo/kamptrail/pull/210) links the dated CI runs and comparison screenshots at 390 and 1280 pixels. The phone-width run uses touch emulation. The [physical-phone procedure](phone-test-2026-12-08.md) covers a separate device check.
