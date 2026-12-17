# KampTrail on Hostinger

Target: `https://kamptrail.com/`, PHP/HTML website on the existing Cloud Startup plan.
This document records the deployment design. Confirm the live state in hPanel before treating the Hostinger connection as complete.

## Build the custom-domain package

Use Node.js 22 or newer. Install dependencies, run the tests and build:

```sh
npm ci
npm test
KAMPTRAIL_PUBLIC_URL=https://kamptrail.com/ npm run build
```

Upload only the contents of `dist/kamptrail/`, with `index.html` at the website root. Do not upload repository sources, credentials, `.git`, or `node_modules`.

The release includes `data/campsites/agency/index.json` and every agency state file referenced by that index. These are required for the separate Forest Service and BLM listings; merged state files alone are insufficient.

`KAMPTRAIL_PUBLIC_URL` changes the built canonical URL and Open Graph page/image URLs. It does not change the repository's GitHub Pages defaults. Relative app assets, the manifest and service-worker scope work at either the domain root or the existing project subpath. The release's `.htaccess` gives `index.html` priority over a provider's default landing page.

Before changing Boondock or Bust embeds, verify the live version, national state totals, city and campsite searches, a shared link, fee evidence from an agency listing, saved stops, and offline reload. Check an agency JSON URL directly as well as the page HTML; an HTTP 200 placeholder is not a successful app deployment.

## Refresh and deployment are separate

`Publish Hostinger release` runs after code pushes to main and successful data-refresh runs. The workflow-run triggers cover bot data commits, which do not trigger normal push workflows. It pins one commit (the pushed commit, or main's head after a refresh), runs the full `Test KampTrail` suite for it once, builds the production package from the same commit beside the tests, and publishes that package to the `hostinger` branch only after every check passes. It never downloads or executes an upstream run's artifacts: the package comes from the same run's build job and must name the validated commit. Only the publish job can write, and it installs nothing. It refuses a commit older than the live release. A push that changes only allowlisted documentation (`scripts/ci/classify-change.js`) runs the documentation checks and does not deploy. A failed test leaves the previous release in place. Any run not on main is a dry run that stops before the push. Details: `docs/CI_PIPELINE.md`.

Connect the Hostinger Git integration to `prowebpromo/kamptrail`, branch `hostinger`, in the domain's document root and enable automatic deployment. Do not deploy `main`, which contains source scripts and raw source snapshots. The release branch retains each previous release as its parent. `release.json` identifies the exact source commit. A one-time archive upload remains a snapshot until this Git connection is enabled and tested.

The Sunday 03:00 UTC schedule covers all 50 states. Manual refreshes retain their explicit selection and the eight-state default in the manual dispatch form. Failed sources keep their previously saved data, and the refresh summary reports failures. This retries previously failing states without deleting the expanded catalogue.

Verify one automatic deployment by matching the live `release.json` to the release branch after a new tested publication. Then switch public links. If publication or deployment fails, inspect the GitHub Actions run and hPanel deployment status. To roll back, deploy the previous release commit. The Git metadata and other dotfiles are denied HTTP access by the packaged `.htaccess`.

## Route terrain runtime (2.17.0)

The release includes `api/route-elevation.php` and its private helper. PHP needs cURL and PDO SQLite. The helper creates `route-elevation-cache/` beside the existing private configuration location; it must be outside the public webroot and writable by PHP with private permissions. This cache does not use the MySQL routing tables and needs no migration or provider key. API responses must remain outside generic browser/service-worker caching.

After the required PHP/browser/package checks pass, verify an explicitly requested profile with public test coordinates from the host: fixed USGS responses, original retrieval dates, unknown gaps, private directory/file permissions, bounded cache growth and unavailable behavior when storage/provider access fails. Do not use a user's saved trip for an unrequested probe. The [2.17 contract](RIG_TERRAIN_CONTRACT_2.17.md) records the limits and local data behavior.

## Saved data during a domain move

Browser storage and offline maps are specific to the origin. Existing saved stops on the GitHub Pages origin do not automatically appear on kamptrail.com. Preserve access to the old app, provide an export/import path and have users download needed offline maps at the new origin before retiring the old location.

Rig profiles have a separate local JSON export/import path. Export from the old origin, inspect the import preview at the new one, then choose Replace. Exact-route terrain caches do not transfer automatically; load terrain explicitly at the new origin before offline travel. Browser storage remains optional and can be evicted.
