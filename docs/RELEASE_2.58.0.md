# Release 2.58.0: consented page views

Owner decision, December 12, 2026: keep optional analytics opt-in and, after a visitor allows it, record standard page views with a reduced referrer on every public page. Reason: the beta property (G-VQE0H1DNKL) received funnel events for the homepage only and no referrer, so it could not report landing pages or the Organic Search channel.

## What changes
- After a saved "allow" choice, each public KampTrail page sends one `page_view` per page load. Before, only `kt_` funnel events were sent, and only from the homepage.
- The page view carries the page address without query or fragment, a reduced referrer and the fixed title "KampTrail".
- Referrer reduction (`safeReferrer` in consent-analytics.js): a KampTrail page keeps its path, a recognized Boondock or Bust article keeps its path, every other public site is cut to its origin. Non-http schemes, addresses with credentials, IP addresses, localhost, single-label and private-suffix hosts and custom ports send nothing.
- The nine other base pages and every generated state, service and rest-area page load `analytics.bundle.js`. Those pages draw no controls. The bundle reads the saved choice and does nothing without a grant.
- Generated page footers link to "Analytics choices" on the homepage.

## What does not change
- Nothing loads from Google and no event is sent until the visitor allows it. Decline and revoke behave as before and clear the `ktbeta` cookies.
- `send_page_view` stays false in the tag config. The one page view is sent by hand with the reduced fields.
- `kt_` funnel events keep their homepage-only gate, their allowlisted parameters and an empty referrer.
- Google signals and ad personalization stay off. Cookie settings are unchanged.
- The Boondock or Bust existing-owner integration is untouched. `pageViews` is a new release switch that defaults off, so it sends nothing there.

## Consent
- The disclosure grew, so the saved-choice key moved from `kt_optional_analytics_choice_v2` to `kt_optional_analytics_choice_v3`. A choice saved under the older text is deleted and not reused. Analytics stays off for those visitors until they save a new choice. Nothing prompts them.
- The choice text on the homepage and privacy.html (version 2026-12-12) now name page views and the referring website.

## Tests
- tests/consent-analytics.test.js: allowed page paths and referrer reduction.
- tests/analytics-bootstrap.test.js: switch off by default, one page view sent first, other pages send a page view only from a saved grant, revocation stops the tag.
- tests/release-package.test.js: each other public page carries the bundle exactly once and no Google address.
- Local browser check against the built package with Google's loader replaced by an inert stub: no request and no queue without a choice or after revoke, `page_view` then `kt_measurement_started` on the homepage after a grant, a state page reached from a search results page sent `page_referrer` `https://www.google.com/` with no query, no page errors.

## Property settings checked (2026-12-12)
- GA4 admin, web stream 16278940566 (G-VQE0H1DNKL): the Enhanced measurement switch is off. The tag therefore sends no automatic outbound-click, scroll, download, form or history-change events. Recheck this switch before any later release that widens where the tag loads.

## Independent review
A reviewer that did not write the change read the diff against nine requirements (no Google request before a grant, no query, fragment, credential or third-party path in any call, revocation, funnel gating, one page view per load, Boondock or Bust unchanged, headless mount and build injection, disclosure accuracy, regressions). No blockers. Its findings on the "asks again" wording, private referrer hosts and two test gaps are fixed in this release.

## Live acceptance (2026-12-12)
- Merge SHA 4caafc7132b5f09bcec80650531cf152a3ecde6e (PR #231, squash of head a9ec419). https://kamptrail.com/release.json showed it after the Publish Hostinger run succeeded.
- CI on the PR head a9ec419: all jobs passed. The first Test KampTrail run failed one unrelated browser test (trails.spec.js:69 desktop, layer checkbox click timeout). The rerun passed. The first publish run failed one unrelated browser test (community.spec.js:25, "Reviews and photos" click timeout). The rerun passed and deployed.
- Live 200 with the bundle tag exactly once at v=2.58.0 and no Google address in the HTML: /, /tools.html, /about.html, /privacy.html, /free-camping/, /free-camping/colorado.html, /rest-areas/, /rv-dump-stations/texas.html, /rv-water-fill/.
- Live privacy.html shows Version 2026-12-12 and the page-view wording. The live bundle carries the v3 key and the pageViews switch.
- Headless Chromium against the live site at 1440 px and 390 px, with Google's loader replaced by an inert stub so no hit was sent:
  - State page with no saved choice: no Google request, no queue, no controls drawn, no horizontal overflow.
  - Homepage after "Allow optional analytics": one loader request, then `page_view` followed by `kt_measurement_started`, both for https://kamptrail.com/.
  - /rest-areas/?q=private with the saved grant: one `page_view` for https://kamptrail.com/rest-areas/ with no query, no funnel event, no horizontal overflow.
  - After "Revoke and clear choice": /tools.html made no Google request and created no queue.
  - No page errors at either width.
- Real-hit test in desktop Chrome with the real Google loader, owner approved (2026-12-12):
  - The first load was served 2.57.0 by the installed service worker. The next load ran 2.58.0 without clearing caches.
  - "Allow optional analytics" on the homepage: gtag.js loaded (200) and one collect request returned 204 with `en=page_view`, `dl=https://kamptrail.com/`, an empty `dr` and `dt=KampTrail`.
  - Arriving at /free-camping/colorado.html?utm_test=private#top from www.google.com: the collect request carried `dl=https://kamptrail.com/free-camping/colorado.html` and `dr=https://www.google.com/`. The query and fragment were not sent.
  - GA4 Realtime for property 562540990 showed 1 active user, 2 page_view events and 1 kt_measurement_started. This was the property's first data.
  - "Revoke and clear choice": /tools.html then made no Google request, created no queue and held no saved choice or analytics cookie.
  - The property now holds one test visit attributed to google, made by this test.
- Not tested: a real phone, and a click from a real search result (the Google arrival above was a scripted navigation from www.google.com).

## Not verified
- That gtag.js sends no referrer when `page_referrer` is empty and the browser has one (for example an Android app link). Same dependency as 2.56.0.

## Known limits
- Only visitors who allow analytics are counted, so page and channel totals undercount real traffic.
- A choice can be made or changed only on the homepage panel.
- A page restored from the back/forward cache sends no new page view.
- The Content-Security-Policy header is report-only and does not list googletagmanager.com. Enforcing it as written would stop analytics on every page.
- GA4 reports show the title "KampTrail" for every page. Use the page path.
