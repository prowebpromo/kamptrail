# Release 2.56.0: state pages

Crawlable static pages generated at build time into the production package only. Nothing generated is committed.

## What ships
- /free-camping/ hub and 38 state pages (2,038 listings).
- /rv-dump-stations/ hub and 41 state pages.
- /rv-water-fill/ hub and 4 state pages.
- sitemap.xml lists the 10 base pages plus every generated page.
- "Free camping" link in the shared nav on six pages.

## Method
- Generators: scripts/build-state-pages.js and scripts/build-service-pages.js. build-release.js writes their output into dist.
- State comes from point-in-polygon against the Census 2026 boundary files. The index states[] array is never used as the state.
- Free pages list only listings whose own record says free, conditional, or dispersed with unknown fee. Unknown-fee listings are never called free.
- Dump and water pages list OpenStreetMap points from services.json. They make no claim about hours, fees, RV fit, access or potability.
- Free pages need 8 qualifying rows. Service pages need 15 points and 8 named points. Names under 3 letters and placeholders such as "Site 12" are dropped.
- Data date Nov 29, 2026. Credits: OpenStreetMap contributors (ODbL), GeoNames cities5000 (CC BY 4.0).

## Tests
tests/state-pages.test.js and tests/service-pages.test.js. Two existing link checks now skip the three generated directories.

## Live acceptance (2026-12-12)
- Merge SHA eec98150b40dbb9f7afbaa59807ad971fb0b2480. https://kamptrail.com/release.json showed it after the Publish Hostinger run succeeded.
- Live 200: /free-camping/, /free-camping/colorado.html, /rv-dump-stations/, /rv-dump-stations/texas.html, /rv-water-fill/, /sitemap.xml (96 URLs).
- Desktop: Colorado page rendered with one h1, summary block, as-of line and listing table.
- Mobile (390 px frame): no page-level horizontal overflow on four pages, tables scroll inside their wrapper.
- Deep link /#site=<id> loads the app. Homepage hero and shortcut row render.
- Not tested: a real phone, and the in-map popup for each listed id.
- CI on the PR head f4cee5f: all jobs passed. A first run failed one 390 px homepage test because the header link wrapped. The link moved to the footer.

## Known limits
- Six same-name listing pairs about 500 m apart appear twice on free pages (different source ids). Name match is never identity under the owner rules, so they are not merged.
- Upstream states[] is wrong for about 60 Canadian listings. They match no US polygon and are excluded.
- Nearest city is straight-line and not limited by state or country.
- BLM and Forest Service links were not fetched live in this run.
