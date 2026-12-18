# KampTrail branch preview

Target: `https://preview.kamptrail.com/`. One reviewed pull request head at a time, behind a password, never indexed, never touching production data.

## Architecture

| Piece | What it is |
|---|---|
| Hostinger website | `preview.kamptrail.com`, its own website with its own folder: `/home/<account>/domains/preview.kamptrail.com/public_html`. Not a folder inside the production site. |
| Deployment repository | Private `prowebpromo/kamptrail-preview`, branch `hostinger-preview`. Hostinger pulls it through its GitHub App, limited to this one repository. |
| Preview build | `.github/workflows/preview-build.yml`. Runs on every pull request to main. Checks out the exact PR head, runs `npm run build` for the preview origin, then `scripts/preview/build-preview.js`. Uploads `kamptrail-preview-<sha>` with a SHA-256 manifest. Read-only token, no secrets, no cache. |
| Publish preview | `.github/workflows/publish-preview.yml`. Manual dispatch on main only, in the `preview` environment (main only, owner approval). Checks out main, runs only `scripts/preview/*.js` from main, downloads the artifact as data, verifies it, writes the site root, and pushes to `hostinger-preview` with the `PREVIEW_DEPLOY_KEY` secret. |

What the preview package changes from the production package:

- A password block at the top of `.htaccess`: HTTP basic auth with `AuthUserFile <site root>/private/.htpasswd`, `X-Robots-Tag: noindex, nofollow` on every response, and PHP `open_basedir` limited to the preview website folder. `.user.ini` sets the same `open_basedir`.
- `robots.txt` disallows everything. `sitemap.xml` and the Google verification file are removed.
- Every page gets `<meta name="robots" content="noindex, nofollow">` and a fixed banner: version, short commit and PR number.
- Analytics are off. `analytics.bundle.js` is a one-line stub and the four analytics modules are removed. No file contains the measurement ID or a Google tag.
- Cache Storage uses the `kamptrail-preview:` prefix in the service worker and in every client cache name.
- `release.json` records `preview: true`, the source commit, the PR, the version and the build time.
- PHP: read endpoints keep their production code (`environment.php`, `forecast.php`, `route-elevation.php`). `route.php` and `drive-times.php` forward to production (below). `health.php` reports preview isolation. Every write, moderation, credential or database endpoint (`submit`, `status`, `admin`, `fcc-setup`, `community`, `community-discovery`, `photo`, `permissions`, `clearance-reports`) is a fixed stub that answers 404 `preview_disabled`. `routing.php`, `migrations.php`, the community, permission, notification and mail libraries, and the permission data are not shipped.
- `api/_lib/bootstrap.php`: `kt_config_path()` returns only `<site root>/private/kamptrail-preview-config.php` with no environment override, and `kt_db()` returns null.

## Routing budget

Separate rate limiters on separate databases cannot keep the combined load on the FOSSGIS router inside its limits. So the preview never calls FOSSGIS.

The preview's `route.php` and `drive-times.php` check the method and the browser Origin like production, read the JSON body with the same 5,000 byte limit, keep only the fields production reads (`points`, or `origin`, `destinations` and `direction`), and POST them server to server to `https://kamptrail.com/api/route.php` or `/api/drive-times.php`. Production's one limiter (1.1 seconds between provider calls, shared by everyone) and its hourly budget then cover preview and production together.

- Origin: production rejects only a non-empty Origin from another host. A server-to-server request sends none, so it is allowed. The preview proxy does its own Origin check against the preview host, so other sites cannot use it as a relay.
- Per-IP limit: production counts 60 routing requests per hour per client address. Every preview request comes from the preview server's address, so all preview users together get 60 per hour. That cap is acceptable for review.
- Production load: preview requests count toward the same spacing as production users. A preview request a moment after a production request gets production's 429 "busy" answer, exactly as a second production user would.
- Timeouts: production waits up to 15 seconds for FOSSGIS. The proxy waits 25 seconds for production. The browser waits 20 seconds.
- Errors: the proxy returns production's status (200, 400, 403, 405, 413, 422, 429, 501, 502, 503), its JSON body byte for byte, and its `Retry-After`. Anything else (a redirect, which is never followed, HTML, a 500, a body that is not a KampTrail JSON answer, a timeout) becomes 502 with production's own "Road routing is unavailable right now" message.
- Never forwarded: the browser's `Authorization` (the preview password), cookies, Origin, Referer and any other request field.
- No straight-line fallback exists anywhere.

`tests/preview-proxy.test.js` runs the real production PHP as the upstream and asserts that the preview returns the same status, headers and body as production for every case: success, method, origin, invalid JSON, validation, no route, bad provider answer, no table service, tables not migrated, and the shared 429.

## Database and migrations

None. With routing forwarded and every database endpoint disabled, the preview needs no MySQL database, no `003_routing`, and no other migration. Do not create a preview database. Do not run `admin.php` migrations (the preview does not ship it).

The private folder `/home/<account>/domains/preview.kamptrail.com/private` holds only `.htpasswd` and the caches that the environment, forecast and route-terrain endpoints create on first use. A configuration file is optional and holds nothing secret: `docs/preview/kamptrail-preview-config.example.php`.

## Threat model summary

| Threat | Control |
|---|---|
| PR code reads deployment credentials | The PR build runs in a `pull_request` workflow with a read-only token, no environment and no secrets. The deploy key exists only in the `preview` environment, which only main's publish job can use. |
| PR code poisons a cache that main reads | The PR build uses no cache. Its cache scope is the PR ref, never main. |
| The trusted job runs PR code | It checks out main by commit, installs nothing, and runs only `node scripts/preview/*.js` from main. The artifact is read as files and never executed. A test enforces this. |
| A tampered package weakens protection | Main's `verify-artifact.js` checks the manifest and then the policy: the exact password and PHP block at the top of `.htaccess`, the exact `.user.ini`, no `Require` other than `Require all denied`, no `Auth`, `Satisfy`, `Allow`, handler, PHP setting or proxy directive in any `.htaccess`, the exact set of PHP files, the proxy and stub files identical to main's templates, the preview bootstrap, no shell, database, eval or production-path code in PHP, no analytics code, the preview cache prefix, a banner and noindex on every page, and `robots.txt`. |
| Preview PHP reads production configuration | Both websites run as the same hosting account, so isolation comes from PHP `open_basedir` set to the preview folder in `.user.ini` and `.htaccess`, plus the bootstrap that names only the preview path. `api/health.php` reports `open_basedir` and whether the production folder is visible. |
| A stale or substituted build is published | Revalidation against GitHub runs twice, the second time right before the push: open PR, head equals the requested commit, same repository, base main, the latest Test KampTrail and Preview build runs for that commit passed, no check failed or still running, the `regression` check passed, exactly one unexpired artifact named for the commit from that build run, and the same artifact id both times. The manifest and `release.json` must name the requested commit and PR. |
| Two publications race | One publish job at a time. The push is never forced, so a moved branch fails the push. |
| Search engines index the preview | Password on everything, `X-Robots-Tag` header, robots meta tags, `robots.txt`. |
| Preview data reaches production | No database, write endpoints disabled, analytics removed. Browser storage belongs to the preview origin. |

Residual risks:

- `open_basedir` depends on Hostinger honoring `.user.ini` or `php_value`. Verify it with `api/health.php` after the first deploy (checklist step 15). If `ok` is false, do not use the preview.
- Static checks cannot catch every way to obfuscate PHP. The owner's approval of the exact diff in the `preview` environment remains the final gate for PHP changes.
- Branch protection on main is off and no checks are required. Revalidation enforces its own check list, but the checks themselves run the PR's own workflow files, so a PR could weaken its own tests. Review workflow changes in the diff.
- FCC mobile coverage is not packaged in preview. The coverage layer reports it as unavailable.

## Stale-build rejection

`scripts/preview/revalidate.js` (`evaluate()` is a pure function, tested with fixtures in `tests/preview.test.js`) refuses when:

- the PR is closed, merged, from a fork, or not based on main
- the PR head is not exactly the requested commit (the reason names both commits)
- the newest Test KampTrail or Preview build run for that commit is missing, running or not successful (a newer failed rerun overrides an older pass)
- any check run on the commit is still running or failed, or `regression` has not passed
- the artifact is missing, expired, duplicated, from another run or another commit, or not the artifact validated in the first pass

## Password protection

1. In hPanel, open the preview website's File Manager. Create the folder `private` beside `public_html` (not inside it), permissions 711.
2. On your Mac, run `htpasswd -nB preview` and type the new preview password twice. It prints one line starting `preview:$2y$` (bcrypt). LiteSpeed documents bcrypt support. APR1 (`openssl passwd -apr1`) is reported to work but is not documented by Hostinger or LiteSpeed (Gemini task 8a, 2026-12-17).
3. Create `private/.htpasswd` containing that line. Permissions 644. LiteSpeed reads the file as the web server user, and 600 can make every request fail (Gemini task 8a).
4. Do not use hPanel's "Password protect directories". It edits `public_html/.htaccess`, which the Git deployment replaces.

Verify after each deployment:

- `curl -sI https://preview.kamptrail.com/` returns `401` and `X-Robots-Tag: noindex, nofollow`.
- `curl -sI https://preview.kamptrail.com/api/health.php` returns `401`.
- `curl -s -u preview https://preview.kamptrail.com/release.json` names the commit you approved.
- `curl -sI https://preview.kamptrail.com/.user.ini` returns `401` or `403`, never `200`.

## Production-storage isolation

Browser storage is per origin. Cache Storage, localStorage, IndexedDB, cookies and the service worker on `preview.kamptrail.com` are separate from `kamptrail.com`, and no page on one origin can write the other's storage. The preview also renames every cache from `kamptrail:<scope>:` to `kamptrail-preview:<scope>:`, so even a shared scope could never collide. Tests check that no shipped script builds a production cache name and that no script names `kamptrail.com` inside a storage or cache write. Saved stops made in the preview stay in the preview.

## Proof that preview PHP cannot read production configuration

`tests/preview-proxy.test.js` builds the Hostinger layout (`domains/kamptrail.com/private/kamptrail-config.php` beside `domains/preview.kamptrail.com/public_html`) and shows:

- The preview bootstrap returns `<preview folder>/private/kamptrail-preview-config.php` even with `KAMPTRAIL_CONFIG` pointing at the production file. `kt_config()` and `kt_db()` return null.
- With the preview `open_basedir`, `file_get_contents()` of the production file by full path returns false and the production folder is invisible. Without it, the same call reads the file (the control).
- `api/health.php` answers 503 with `production_site_visible: true` without the setting, and 200 with `ok: true` with it.

On the live server, the same `api/health.php` is the proof (checklist step 15).

## Rollback

Each publication adds one commit to `hostinger-preview` with the previous release as its parent. To restore an earlier preview, run Publish preview with `mode: rollback` and `rollback_to: <earlier release commit>`. It adds a new commit on top with that release's exact files, so history is kept and the rollback can itself be rolled forward. It refuses a commit that is not an earlier release on the branch. Publish and rollback refuse missing paths except for superseded root-level JS and CSS with ten lowercase hexadecimal hash digits. The replacement must have the same base name and extension, appear in both index.html and the worker, and match its plain file byte for byte. Neither entry point may still reference the retired name. Publishing carries the outgoing page’s fingerprinted assets from the trusted preview branch for one generation. Rollback restores the exact target tree. Pruning removes obsolete paths from Git and does not guarantee deletion on the host. Additions are allowed. To revert after adding files, prepare a new reviewed release retaining those paths with safe replacement content. Do not bypass this check by redeploying directly in hPanel.

## Publishing a PR

1. Wait for Test KampTrail and Preview build to pass on the PR head.
2. Actions, Publish preview, Run workflow on main: `mode: publish`, `pr`, and the full head `sha`.
3. Approve the `preview` environment after reading the diff.
4. Open `https://preview.kamptrail.com/` and check the banner commit.

## Owner setup checklist

Do these in order. The private repository and its `hostinger-preview` branch exist before Hostinger Git is connected.

Needs Chuck's account access:

1. GitHub: create the private repository `prowebpromo/kamptrail-preview`. Leave it empty: no README, no license.
2. Hostinger hPanel: add `preview.kamptrail.com` as its own website (not a subdomain folder of kamptrail.com). Confirm in File Manager that its folder is `/home/<account>/domains/preview.kamptrail.com/public_html`. Send Claude the `/home/<account>/domains/preview.kamptrail.com` part.
3. Hostinger DNS: confirm `preview.kamptrail.com` points to the preview website.
4. Hostinger: issue the SSL certificate for `preview.kamptrail.com` and turn on force HTTPS.
5. Hostinger PHP configuration for the preview website: PHP 8.3 with curl, openssl, pdo_sqlite, mbstring.
6. Hostinger File Manager: create `private` beside `public_html` with permissions 711, then `private/.htpasswd` with permissions 644, as described under Password protection. Keep the password in your password manager.
7. Your Mac: create the publishing key with `ssh-keygen -t ed25519 -N '' -C kamptrail-preview-publish -f kamptrail-preview-publish`. Use it for nothing else.
8. GitHub, `kamptrail-preview`, Settings, Deploy keys: add `kamptrail-preview-publish.pub` with "Allow write access" checked.
9. GitHub, `kamptrail`, Settings, Environments: create `preview`. Deployment branches: selected branches, `main` only. Required reviewers: you. Add the secret `PREVIEW_DEPLOY_KEY` with the full contents of the private key file `kamptrail-preview-publish`. Add the variable `PREVIEW_SITE_ROOT` with the folder from step 2. Then delete both key files from your Mac.
10. Merge this pull request after its checks pass. (Claude reports what the merge does to production first.)
11. Approve the bootstrap run from step B.
12. Hostinger, preview website, Advanced, GIT: choose Connect with GitHub. In the GitHub App prompt, grant access to `prowebpromo/kamptrail-preview` only, never `kamptrail`. Branch `hostinger-preview`, deploy directory `public_html` (empty). Since Hostinger's December 2026 Git update, new connections use its GitHub App with automatic deployments. The SSH deploy-key flow is kept only for websites that already use it (Gemini task 9a).
13. GitHub, Settings, Applications, Hostinger: confirm the app's repository access lists `kamptrail-preview` only.
14. Hostinger: run the first deployment. The GitHub App manages the push webhook, so add no webhook by hand (Gemini task 9b).
15. Approve the first preview run from step C. Hostinger documents that a deployment replaces files. It does not promise to delete files that a later release removed (Gemini task 9c), so each release must retain every previous path except superseded fingerprinted shell assets as described below, with disabled endpoints as 404 stubs. Then sign in at `https://preview.kamptrail.com/api/health.php` and confirm `"ok": true`, `"open_basedir": "set"` and `"production_site_visible": false`. If not, stop and tell Claude.

Claude can do without account access:

- A. Before step 10: report whether merging triggers a production release and what it pushes (done in the pull request report).
- B. After step 10: dispatch Publish preview with `mode: bootstrap`. It pushes a password-protected placeholder as the first commit of `hostinger-preview`. Needs your approval (step 11).
- C. After step 14: dispatch Publish preview with `mode: publish` for the chosen PR head. Needs your approval (step 15).
- D. After each publication: run the checks under Password protection that need no password (401, `X-Robots-Tag`, `.user.ini` not served) and confirm the published commit on `hostinger-preview`.
- E. Any time: roll back with `mode: rollback`, after your approval.

Never reuse production credentials. The production `hostinger` branch, Hostinger's production Git key and the production `private/kamptrail-config.php` stay untouched.

## Hosting findings applied (Gemini tasks 7 to 9, 2026-12-17, proposed)

- open_basedir is set by `php_value` in `.htaccess`, which LiteSpeed honors. LiteSpeed says `.user.ini` is not intended for it, so the `.user.ini` copy is a fallback only. The health check proves the setting on the live server.
- open_basedir scopes PHP to the preview folder. PHP's maintainers say it is not a hard security boundary against hostile PHP, so the owner's review of each PR diff before approving a publish stays the real gate.
- The web app manifest link carries `crossorigin="use-credentials"`, so it loads behind basic auth. Service worker fetches are same-origin, so credentials go with them.
