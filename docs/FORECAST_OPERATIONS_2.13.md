# Forecast operations — 2.13

This is the operational companion to `FORECAST_CONTRACT_2.13.md`. It documents implementation and remaining release checks; it is not evidence that forecast publication or a production deployment has occurred.

## Separate data publication

`.github/workflows/publish-forecasts.yml` has four schedule slots an hour and also runs by manual dispatch on trusted `main`. A scheduled run stops early when the live forecast matches the current catalogue and has more than 75 minutes left. Its production job builds the current coordinate catalogue, installs the hash-locked native decoder environment, runs decoder checks, and produces/validates one bounded package. That job has read-only repository access. A dependent publication job downloads only the artifact from that same workflow run, rebuilds the coordinate catalogue, revalidates the package and uses the ephemeral workflow token with `contents: write`. No persistent secret or application deployment is involved. Actions are pinned to reviewed commits; checkout does not persist credentials. Workflow concurrency queues publishers rather than cancelling an in-progress transaction.

The publisher only targets public repository `prowebpromo/kamptrail` (repository ID `967717280`), release tag `forecast-data-v1`, and a non-latest prerelease. It checks these identities at runtime and refuses an immutable release. It never changes repository policy. Initial creation stages and verifies every generation asset plus both pointers in a draft before publishing; if publication activates immutability, it halts and makes no further writes.

Each generation has 50 immutable state gzip assets and an immutable manifest copy. Both `current-a.json` and `current-b.json` are complete manifests. Publication uploads and downloads every new asset for byte verification before replacing the older pointer. Immediately before replacement it rereads release identity, both pointer bodies and asset IDs to detect a concurrent change. The other valid pointer survives a failed deletion/upload/verification. Expired unreferenced generations are removable only after expiry plus 30 minutes. Incomplete abandoned uploads use upload time plus three hours plus the same grace. Both pointer targets are always protected.

The October 30 scheduled run `41102987726` and later manual runs `41115309459` and `41120479484` uploaded valid generations but failed fixed-filename pointer confirmation. Four reads with 2/4/8-second waits and then `Cache-Control: no-cache` were insufficient to produce a successful workflow result. After the last run failed, the live PHP reader served its new snapshot `f9937e1b04a6b1ea1e448789`. Independent anonymous downloads of pointer asset ID `693279277` and its ordinary filename both later matched SHA-256 `b887bd82d1f75e541b1ce515636958b145e7d71bf13b13791e8037604b79a6ff`. These observations establish later availability, not what every CDN location returned during the failed job.

Pointer reads now use GitHub's documented unique release-asset ID endpoint without authentication. [GitHub's release-assets documentation](https://docs.github.com/en/rest/releases/assets#get-a-release-asset) permits public resources without authentication and specifies binary downloads as either a direct 200 response or a 302 redirect. The publisher constructs the fixed repository/API path itself and accepts only the existing HTTPS release-assets redirect host. Public requests carry no authorization at either hop; authenticated draft reads remain separate. The documentation does not promise immediate invalidation of a reused filename throughout GitHub's CDN.

After replacing a slot, the publisher verifies the exact new bytes through that public asset ID, then reads the ordinary filename at most four times. Matching new bytes produce `pointer_url_status: current`. If all reads contain only that slot's exact previously validated bytes, the result reports `pointer_url_status: previous`; it does not claim filename propagation. Unexpected bytes produce `pointer_unexpected_bytes`, and transport, forbidden, size and expiry failures still stop. Final metadata must retain the newly uploaded target ID and the other slot's unchanged ID, and final public ID downloads must contain the expected manifest. Source freshness is rechecked before and after final cleanup. No retry repeats the pointer mutation, extends meteorological expiry or removes the surviving slot.

Successful existing-generation checks report `pointer_verification: public_asset_id` and `pointer_url_status: not_checked`. Slot replacements report the verified public pointer asset ID and distinguish fixed-filename observations from public asset-ID proof. This correction changes publication confirmation, not the application bundle, forecast schema or reader cache contract. A successful live corrected publication and actual scheduled success remain separate operational verification gates.

The producer exports the immutable artifact ID returned by its successful upload. The publisher downloads that exact ID from the same workflow run, including when only a failed publication job is rerun. Recomputing an artifact name from the publisher's new `run_attempt` would request a package the successful producer never created.

Each public download retries a 404 with up to four reads and bounded backoff, honoring bounded Retry-After values. If an immutable state file or generation manifest still returns 404 while staging a public generation, the publisher finishes staging the remaining files, waits 30 seconds once for the batch, and requests each missing file again through its ordinary public URL. It must read the exact expected bytes before reporting success or switching a pointer. A persistent 404, incorrect bytes, or forecast expiry stops publication. This second pass makes no uploads or deletions. Error-page bodies are discarded after a bounded read. Missing authenticated draft assets and forbidden responses stop immediately. No pointer advances before all exact bytes pass verification, and response status is retained in failure codes. This does not establish that GitHub's hourly scheduler has executed; production run history must show that separately.

### December 31 pointer 404 and schedule gaps

Scheduled run `52950806425` uploaded `current-a.json` at 10:51:22 UTC and stopped eight seconds later with `public_asset_unavailable_404`. The same file was public when checked later that day, with the new forecast in it. The publisher now waits 30 and then 60 seconds when a replaced pointer answers 404, and reads it again. It repeats no upload or deletion. Wrong bytes, other errors, expiry and a lasting 404 still stop it.

GitHub starts only part of the scheduled runs. Between December 14 and December 31, 58 gaps between successful runs had a median of 6.3 hours, and 57 were longer than 3 hours. A forecast expires at most three hours after its NOAA files change, about two hours after publication, so visitors had no forecast for most of that time. The schedule now has four slots an hour instead of one. How many of them GitHub starts is not known yet. Compare the gaps in the run history after a few days. If they stay longer than about two hours, the workflow needs a trigger from outside GitHub's scheduler.

### December 31 server error while removing old files

Run `53000778694` published its forecast at 16:39 UTC. The site served it at 16:41 UTC. The run then failed with `github_service_unavailable` while it was deleting expired files. A GitHub server error, network failure or rate limit during that removal no longer fails the run. The publisher stops removing files, prints a line in the log and leaves the rest for the next run. It does not repeat the failed deletion. Any other error still stops the run, and the size and generation limits still apply.

### Rate limits while confirming a new pointer

Run `53016011078` uploaded its new pointer at 18:24:15 UTC on December 31 and stopped 14 seconds later with `rate_limited`. The runner's anonymous GitHub quota was used up, so only the public filename could confirm the upload, and it still returned the previous forecast after waits of 2, 4 and 8 seconds. The same file was public when checked ten minutes later. Runs on December 13, 20, 21 and 27 stopped with the same code after a similar time. In this case the publisher now also waits 30, 60 and 90 seconds. It repeats no upload or deletion. The digest and exact bytes must still match, and expiry still stops it.

### November 22 release-pointer rate limits

The November 21 01:29 and 17:29 UTC and November 22 11:17 UTC scheduled NOAA producer jobs succeeded. Their publishers stopped with `rate_limited`. The November 22 publisher uploaded a new pointer before public verification stopped. Inspect publication metadata alongside the workflow conclusion to distinguish an upload from confirmed public availability.

For an existing pointer, the publisher reads the ordinary public filename and matches its SHA-256 against the digest for the listed GitHub asset ID. A missing digest, delayed filename, or mismatched digest requires an ID read. A network failure when reading a listed pointer stops the transaction before its generation can be swept. After uploading a replacement, an anonymous rate limit on the ID is recoverable only when both the uploaded ID's GitHub digest and the exact bytes at the ordinary public filename match the new validated manifest. The result then records `public_filename_and_asset_digest`. A stale filename alone cannot confirm a rate-limited upload. Source expiry, protected generations, mutation pacing, and authorization-free redirects still apply.

Local validation performs no network mutation:

```sh
python3 scripts/publish_forecasts.py --input /path/to/forecast-output
```

The `--publish` switch additionally requires trusted GitHub Actions context and its workflow token. It must not be used from a local developer environment to bypass workflow authorization.

### Each publication starts the next one

GitHub's schedule leaves gaps that are longer than a forecast lasts. After every publication attempt, `publish-forecasts.yml` starts `start-next-forecast.yml`. That workflow waits 60 minutes and then starts the next publication. A failed publication also starts the wait. A schedule slot that stops early does not. A newer publication restarts the wait, so only one chain exists. The schedule stays on and restarts the chain if it breaks. Both steps use the run's own token with `actions: write`. No stored secret is needed.

The wait is a timer on the `forecast-refresh` environment in the repository settings: Settings, Environments, `forecast-refresh`, Wait timer, 60 minutes. Waiting uses no runner. If the timer is missing, the workflow fails and does not start a publication, so the chain cannot run nonstop.

To stop the chain, open Actions, choose Start next forecast, and disable the workflow. A wait that is already running can start one more publication. Cancel that run to prevent it. To start the chain again, enable the workflow and run Publish forecast data by hand.

## PHP reader and private cache

The application endpoint is `api/forecast.php`. Its cache path is the domain's `private/kamptrail-weather` directory, a sibling of `public_html`, never inside the application release tree. If the web root is `/domains/kamptrail.com/public_html`, the path is `/domains/kamptrail.com/private/kamptrail-weather`. The PHP process needs permission to create/read/write that directory. Directories require owner-only permissions (`0700`); cache/lock files are written with `0600`. No moderator, database, service token or other private configuration is used by forecast requests.

The deployed PHP runtime requires PHP 8.3 and the cURL/zlib extensions. It must trust the operating system CA store and permit outbound HTTPS to `github.com` and `release-assets.githubusercontent.com`. Certificate verification remains enabled. Each redirect is separately validated; no caller URL, credential or authentication header is forwarded upstream.

An index request downloads at most the two fixed pointers, never state assets. A global metadata reservation limits attempts to once per 15 minutes and honors longer upstream retry delays. An accepted fresh cached manifest survives upstream failures; absolute expiry always stops matching and serving. State requests only accept a locally retained snapshot and a known state code, then validate compressed/raw hashes, bytes, schema, dates and catalogue identity before atomically caching exact raw JSON. Only two state downloads may run concurrently, with per-state locks and failure backoff. Cache data is bounded at 300 MiB and four retained generation directories; current, previous and incoming snapshots remain protected during expiry-aware cleanup. Manifestless directories left by interrupted writes are removed only after their directory modification time plus the three-hour source lifetime and 30-minute reader grace; cleanup rejects symlinks and unrelated files before deleting any directory contents.

The endpoint returns explicit unavailable/stale responses when evidence cannot be validated. `server_now` anchors the client clock. State ETags identify exact raw bytes; their HTTP freshness never extends past the forecast expiry. Source file digests identify downloaded GRIB input bytes, and model reference times remain separate from NOAA object modification timestamps.

## Verification before enabling live operations

These checks require the real hosting environment and GitHub channel. Offline tests do not prove them:

- Run PHP 8.3 tests with `KT_REQUIRE_PHP=1` so a missing runtime cannot silently skip API checks.
- Verify private-cache ownership, restrictive permissions, TLS trust and outbound access on Hostinger without exposing private files or signed redirect URLs.
- Confirm an application deploy and rollback preserve the sibling weather cache; demonstrate expired evidence remains unavailable after rollback.
- Verify an authorized first publication is public, non-latest, prerelease and mutable under the actual repository policy. Do not disable immutable-release policy to force publication.
- Exercise interrupted pointer replacement and confirm readers can still use the other unexpired pointer; verify expired retired assets are deleted only after reader grace.
- Confirm actual national package size, memory, coverage and provenance against the producer benchmark, then run browser/mobile/accessibility checks and live index/state checks.

A production enablement failure should leave filters selected but evidence unknown. Packaging time, retries, cache fallback and rollback must never renew meteorological freshness.
