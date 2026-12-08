# Direct browser and physical-phone verification, December 8, 2026

**Direct browser access: verified. Physical-phone performance and touch acceptance: pending.**

Tested commit: `a4747a8c1be426c9bca1308281206b5be6c884bc`. Native source checks completed at 8:25:27 AM Eastern on December 8. [Passing verification run](https://github.com/prowebpromo/kamptrail/actions/runs/48069767718). [Full artifact](https://github.com/prowebpromo/kamptrail/actions/runs/48069767718/artifacts/16172585252).

## What was verified

The full unmerged app ran at `http://127.0.0.1:8871` in native Linux Chrome `158.0.8127.88`. Real campground catalogue records supplied the coordinates. Browser fetch used normal web security and the app's native USGS loader, with no source interception, mock, replay, relay, alternative fetcher or disabled CORS checks. Actual request Origin and response access-control headers, bytes, hashes, source counts and rendered Leaflet counts are retained in [results.json](evidence/direct-browser-2026-12-08/results.json).

| Campground | Radius, miles | Source segments | Drawn segments | Body bytes, count plus geometry | Desktop UI-ready ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Upper Pines | 5 | 671 | 671 | 468,576 | 5,334 |
| Upper Pines | 2 | 499 | 499 | 284,565 | 553 |
| Wildwood | 5 | 5 | 5 | 3,889 | 672 |
| Wildwood | 2 | 0 | 0 | 11 | 256 |
| Sand Flats Group Campsites | 5 | 50 | 50 | 30,180 | 1,862 |
| Sand Flats Group Campsites | 2 | 14 | 14 | 11,561 | 471 |

These timings include browser automation, polling and two animation-frame opportunities. They are desktop-runner observations, not physical-phone measurements or pure rendering benchmarks. Zero eligible source records correctly produced the coverage-incomplete empty state. Trails off produced no source requests. Hiding removed the layer without another source request.

A separate read-only check fetched the native count and geometry from the existing `https://kamptrail.com` page origin. Both browser Responses had type `cors` and HTTP 200. Count was 671; geometry contained 671 segments and 468,563 bytes. This exercised the live origin's browser security policy without publishing PR assets or deploying the prototype. It does not establish a deployed version of the new feature, service uptime, all browser families or all user networks.

## Interaction boundary

Two earlier live automation attempts failed before source access while manipulating Leaflet's layer selector. One pointer check reported no checked-state change. A later keyboard activation timed out with the selector still unchecked. The cause is unresolved. Another live run completed all six cases using the keyboard selector.

The final connectivity check activates the existing public Leaflet layer API, then verifies selector state, normal source loading and actual rendered counts. It does not assert reliable pointer/keyboard activation. The original seven fixture-based hiking browser tests and the prior 301-case browser regression passed, but physical-device layer-toggle and touch acceptance remain open. No product runtime change was made to conceal or claim resolution of this observation.

## Physical-phone status

No physical phone was connected to this session. A desktop at phone dimensions, a mobile user agent or CPU throttling was not counted as a real-phone result. The local phone test is prepared in [phone-test-2026-12-08.md](phone-test-2026-12-08.md).

The phone helper's desktop smoke passed the built-package identity check, Upper Pines placement twice, Wildwood, Sand Flats, closed-popup checks and zero USGS calls while trails were off. Its exported hardware status remains `unverified`, independent hardware verification is false, and every manual touch check remains `unrun`. See [phone-harness-smoke.json](evidence/direct-browser-2026-12-08/phone-harness-smoke.json). This confirms the helper works on desktop, not that phone performance passed.

The remaining step requires an actual phone on the same trusted private LAN as the Windows checkout. The tester must record device/browser/network, enable trails by touch, exercise both radii at all three locations, test pan/zoom, popup/panel access, cancellation, hiding and the existing Offline control, then return the locally saved JSON. Source-load and UI/frame observations must be assessed for that device. No universal device-performance SLA has been invented.

## Release state

PR #210 remains a draft to leave unmerged and undeployed. Verification additions are workflow, acceptance helpers and evidence only. Application runtime and campground data are unchanged from `39bcd11e4a9f4bd3d3a3acc557bfe545b0eaa378`, whose full regression/build and Lighthouse checks passed. Any newer full-regression checks are separate from this source-access result. No account, API key, paid provider, public test deployment or Boondock or Bust change was introduced.
