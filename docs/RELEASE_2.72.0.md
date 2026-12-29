# 2.72.0 • Directory identity and source evidence

Based on 8b7c1605. Cache kt-v146. Changes apply to presentation, links and lookup. No catalogue, review, policy, saved-ID or routing migrations.

## Entity audit and decisions

- The WebSite and WebApplication are KampTrail. Chuck Price created the project. Adirondack Mfg Corp owns and operates it according to the terms and privacy pages. The GitHub repository is not the legal entity. About explains the relationship to the separate Boondock or Bust review source.
- The 583 official rest entries include three pairs that collide at five decimal places. Remove the stale 587 count from the localized source explanation. Preserve 16 Indiana facility exceptions. Distinguish unreviewed, silent and explicit policies. Label Florida Turnpike coverage and the Washington paraphrase accurately.
- Of 3,783 state-table dump rows, 749 have their own attached review. Another 17 are unreviewed pins near a flagged record. The original quality audit miscounted these as reviews. Keep them separate and link only each attached review to its own source. 3,034 are unreviewed in total. An attached source is not a fresh verification of its contents.
- All four water state lists and their hub put limitations first. The directory identifies explicit negative drinking-water tags. The map retains source tags and cautions. Do not infer public access from a point or assume a tap is potable.
- Preserve existing #spot and #site links. New links add a typed facility key. Require ID, category and five-decimal coordinates to agree with the validated catalogue. A failed lookup cannot yield another facility or a Directions link. Use existing service and rest save handlers. The legacy rest stop storage key still uses coordinates, so co-located directions are distinguishable in links but do not gain separate stored IDs.
- Fix metadata and comparison links across four hike groups. Cross-link only published state directories. Leave data dates distinct from later evidence dates.

## Verification

Run npm test and the release build. In map-usability.spec.js exercise Apache Junction, a closed dump, opposite directions at Alpowa Summit, a mismatched key, a legacy point and localized coverage. After publication check release.json, directory markup and actual popups on desktop and mobile. Live results belong in the release record after deployment.
