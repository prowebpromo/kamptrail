# Physical-phone acceptance for the hiking prototype

This procedure is prepared, not executed. A desktop browser at phone dimensions, CPU throttling or a mobile user agent does not establish physical-phone performance. PR #210 stays unmerged and undeployed.

The helper serves only the built `dist/kamptrail` static package, the dedicated QA page/script and a small package-identity response. It does not serve arbitrary checkout files, execute PHP, proxy USGS, upload results, change firewall/router settings, publish hosting files, merge or deploy. Run it only on a trusted private LAN. It rejects public/all-interface bind addresses, nonlocal hostnames, nonprivate clients, unexpected Host headers, traversal paths, hidden files, API paths and symlinks.

## Start from the existing Windows checkout

In a terminal already opened in the KampTrail repository, run:

```powershell
git switch feature/hiking-trails-near-campgrounds-2026-12-07
git pull --ff-only
npm ci
npm run build
node scripts/acceptance/hiking-phone-server.js
```

Run the existing-checkout commands one at a time and stop if any command fails.

## Or create a fresh temporary Windows checkout

Requires Git and Node.js with npm available in PowerShell. This block uses a new timestamped directory under Windows TEMP. Git will stop rather than overwrite an existing directory. It does not modify another checkout. `npm.cmd` avoids PowerShell's optional script-execution-policy restriction on `npm.ps1`.

```powershell
Get-Command git, node, npm.cmd -ErrorAction Stop | Out-Null
$phoneTestRoot = Join-Path $env:TEMP ("KampTrail-phone-test-" + (Get-Date -Format "yyyyMMdd-HHmmssfff"))
git clone --depth 1 --branch feature/hiking-trails-near-campgrounds-2026-12-07 https://github.com/prowebpromo/kamptrail.git $phoneTestRoot
if ($LASTEXITCODE -ne 0) { throw "Clone failed. Stop here." }
Set-Location -LiteralPath $phoneTestRoot -ErrorAction Stop
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed. Stop here." }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "Package build failed. Stop here." }
node scripts/acceptance/hiking-phone-server.js
```

Use the exact URL the server prints on the physical phone connected to the same private Wi-Fi/LAN. No placeholder IP is needed. The server chooses the sole RFC1918 IPv4 address assigned to the computer. If several are present, it prints their actual addresses and stops. Restart with `--host` followed by the address on the phone's network. A port can be selected with `--port`; the default is 8827. Stop with Ctrl+C.

If the existing network or firewall blocks the URL, report that limitation. Do not disable a firewall, open router ports, create a public tunnel or publish a preview as a workaround. A desktop-only smoke check can use:

```powershell
node scripts/acceptance/hiking-phone-server.js --host 127.0.0.1 --check
```

`--check` validates the built assets and prints package identity without listening. `127.0.0.1` is not a phone-accessible LAN address. The server compares the built map bundle with a fresh in-memory compilation of the checkout and checks the copied hiking assets. The result includes the checkout SHA, dirty tracked-tree flag and built bundle/index SHA-256 values. Rebuild after source changes. A modified tracked checkout is labeled and cannot be called exact-head acceptance.

## Perform the phone check

1. Record the actual phone model, operating-system/browser versions, network and power mode. Confirm the physical-phone checkbox only on a real phone. The page records browser-reported UA/platform/touch/network fields where exposed. The checkbox is tester attestation, not independent hardware detection.
2. Load the built app. The app appears in a same-origin iframe with unmodified package bytes. Keep the browser foregrounded during timings. Initial trail state must be off. Observation begins when the fetch instrumentation is installed; any earlier resource entries are reported separately.
3. Choose Upper Pines Campground and use **Prepare selected campground**. The helper loads the real catalogue record and opens its real popup, then closes it. This placement is synthetic. It does not mark a manual touch test passed.
4. In the app, use your finger to open Map layers and enable **Hiking trails near campground**. Observe the five-mile result, pan/zoom, open and close a trail popup, scroll the trail panel and change to two miles. Use Hide trails before preparing the next campground. Repeat for Wildwood and Sand Flats Group Campsites. Counts may differ from the December 7 source snapshots because this uses live data.
5. Perform each manual check listed below the iframe. Leave a check **unrun** until performed. Record a failure before retrying. Confirm the existing Offline control still opens/closes. This is not an offline-trails acceptance test.
6. Repeat the three locations/radii when practical, labeling first/repeat visits honestly. The harness does not alter the app's fetch cache policy, clear phone data or substitute source responses. Source HTTP caching can affect repeat timings.
7. Download the JSON locally or choose **Show JSON to copy**. The harness has no report-upload endpoint. Return the JSON for review before the physical-phone gate is changed from pending to verified.

## Evidence and limits

The instrumented fetch calls the browser's original fetch with unchanged arguments and returns its original Response. It records the actual USGS query/response URL, HTTP status, response type, headers-available time and fetch rejection where applicable. Successful cross-origin `cors` responses plus app-validated data establish direct browser fetch for this origin/device/network. Merely opening a USGS JSON URL as a top-level page does not prove application CORS access.

The loader wrapper records normal validated result counts and decompressed body bytes including the count response. It does not clone or re-read response bodies. State observations and two subsequent animation frames show when the loaded result became observable and had an opportunity to paint, not an instrumented physical-display timestamp. Frame gaps are sampled only with both documents foregrounded and at least half the app iframe visible. The largest gap records its time and current trail state. Gaps include the enclosing page, app rendering, browser scheduling and instrumentation. Cross-origin resource sizes/timing details can be withheld without Timing-Allow-Origin and remain unknown when unavailable. Browser/OS memory and thermal measurements are not supplied by this helper.

Existing source bounds remain 15 seconds for count plus geometry, 1,000 source segments, 1 MiB geometry and 60,000 vertices. They are guardrails, not a newly invented device-performance SLA. Report measured times, any freezes and the manual outcomes. One tested phone/network does not establish performance on all phones or service uptime under production traffic.

This uses HTTP on a private LAN. The report records the actual iframe and enclosing viewport dimensions and device-pixel ratio. Page padding makes the app viewport narrower than standalone phone Safari/Chrome. Installed-PWA behavior, service workers on nonsecure origins, production HTTPS policy and offline trail packages are outside this check. Optional PHP-backed features are unavailable on the static-only server. No paid service, API key, new account, merge, deployment or Boondock or Bust change is required.
