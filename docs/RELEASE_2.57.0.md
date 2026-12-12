# Release 2.57.0: consented page views

Owner decision, December 12, 2026: keep optional analytics opt-in and, after a visitor allows it, record standard page views with a reduced referrer on every public page. Reason: the beta property (G-VQE0H1DNKL) received funnel events for the homepage only and no referrer, so it could not report landing pages or the Organic Search channel.

## What changes
- After a saved "allow" choice, each public KampTrail page sends one `page_view` per page load. Before, only `kt_` funnel events were sent, and only from the homepage.
- The page view carries the page address without query or fragment, a reduced referrer and the fixed title "KampTrail".
- Referrer reduction (`safeReferrer` in consent-analytics.js): a KampTrail page keeps its path, a recognized Boondock or Bust article keeps its path, every other site is cut to its origin. Non-http schemes and addresses with credentials send nothing.
- The nine other base pages and every generated state and service page load `analytics.bundle.js`. Those pages draw no controls. The bundle reads the saved choice and does nothing without a grant.
- Generated page footers link to "Analytics choices" on the homepage.

## What does not change
- Nothing loads from Google and no event is sent until the visitor allows it. Decline and revoke behave as before and clear the `ktbeta` cookies.
- `send_page_view` stays false in the tag config. The one page view is sent by hand with the reduced fields.
- `kt_` funnel events keep their homepage-only gate, their allowlisted parameters and an empty referrer.
- Google signals and ad personalization stay off. Cookie settings are unchanged.
- The Boondock or Bust existing-owner integration is untouched. `pageViews` is a new release switch that defaults off, so it sends nothing there.

## Consent
- The disclosure grew, so the saved-choice key moved from `kt_optional_analytics_choice_v2` to `kt_optional_analytics_choice_v3`. A choice saved under the older text is deleted and not reused. Those visitors are asked again.
- The choice text on the homepage and privacy.html (version 2026-12-12) now name page views and the referring website.

## Tests
- tests/consent-analytics.test.js: allowed page paths and referrer reduction.
- tests/analytics-bootstrap.test.js: switch off by default, one page view sent first, other pages send a page view only from a saved grant, revocation stops the tag.
- tests/release-package.test.js: each other public page carries the bundle exactly once and no Google address.
- Local browser check against the built package with Google's loader replaced by an inert stub: no request and no queue without a choice or after revoke, `page_view` then `kt_measurement_started` on the homepage after a grant, a state page reached from a search results page sent `page_referrer` `https://www.google.com/` with no query, no page errors.

## Not verified
- A real hit arriving in the GA4 property. The local check used a stub loader.
- The property's Enhanced Measurement settings in the GA4 admin screen.

## Known limits
- Only visitors who allow analytics are counted, so page and channel totals undercount real traffic.
- A choice can be made or changed only on the homepage panel.
- GA4 reports show the title "KampTrail" for every page. Use the page path.
