# Investigation: Wood Camp, Preston Valley and Recreation.gov 10049551

Opened 2026-12-17 at Codex's request (review relayed 08:52 ET). Status: open. No identity, merge or coordinate change is authorized. Current ids and coordinates are preserved until this review closes.

## Question

Which published point is Wood Camp, and was the 2.60.4 merge of usfs:9835 (Wood Camp) into ridb:247012 correct given that ridb:247012 sits on Preston Valley's point?

## Listings involved

| Listing | Name | Published point | Notes |
|---|---|---|---|
| ridb:247012 (legacy usfs:9835) | Wood Camp Campground | 41.773639, -111.654881 | Host since 2.60.4. Verified ledger entry: disputed, location under review. |
| ridb:247316 (legacy usfs:9598) | Preston Valley Campground | 41.773639, -111.654881 | Same exact point as Wood Camp's host. No ledger entry. |
| osm:way:1073135441 | Wood Camp | 41.797364, -111.6447227 | Separate listing. Proposed ledger entry: disputed (unverified, not published). |

## Evidence

1. Recreation.gov bulk export, 2026-12-16 (Facilities_API_v1.csv). All four facilities publish the same point, 41.773639, -111.654881:
   - 247012 Wood Camp Campground. Not reservable. Last updated 2026-02-25.
   - 247316 Preston Valley Campground. Not reservable. Last updated 2026-02-25.
   - 10049551 Wood Camp Campground (UT). Reservable. Last updated 2026-08-11.
   - 10048073 Preston Valley Campground. Reservable. Last updated 2026-08-11.
   None of the four has directions text.
2. Forest Service recreation-area records. Wood Camp usfs:9835 and Preston Valley usfs:9598 both give 41.773645, -111.654893 (about 1 m from the shared point). Source: claude/kamptrail-post247-usfs-crosswalk-2026-12-16.csv.
3. Forest Service INFRA site records:
   - Preston Valley, site cn 5325.003441, rec1stop 10048073. The reference agrees with the shared point (0 m). Source: shared-pins table PIN-04.
   - Wood Camp, site cn 5149.003441, rec1stop 10049551, at 41.7968, -111.6447. That is 2,710 m from the shared point.
4. Codex, 2026-12-17: Wood Camp's current host coordinates exactly match the Forest Service Preston Valley site coordinates.
5. OpenStreetMap way 1073135441: name Wood Camp, operator US Forest Service, fee yes, website https://www.recreation.gov/camping/campgrounds/10049551. Its point is about 60 m from the INFRA Wood Camp site. Its own record links the same Recreation.gov id the INFRA site names.
6. Campendium lists Wood Camp at about 41.797, -111.644. This is third-party evidence only.

## What the evidence shows so far

- Every Recreation.gov facility, old and new, and both Forest Service recreation-area records carry one point for both campgrounds. That point agrees with Preston Valley's site record.
- Two independent records place Wood Camp about 2.7 km north-east: the INFRA site record and the OpenStreetMap way. Both name Recreation.gov 10049551.
- The 2.60.4 merge joined usfs:9835 to ridb:247012 by exact identity, which is unaffected. The location the host carries is what is in question.

These are findings, not decisions. Directions or an on-the-ground arrival check would settle which point a driver reaches.

## Questions for review

1. Is 41.773639, -111.654881 Wood Camp's arrival point, or a copy of Preston Valley's?
2. Should Recreation.gov 10049551 be recorded as an identity of ridb:247012, of osm:way:1073135441, or both (same campground, two records)?
3. Does osm:way:1073135441 duplicate ridb:247012? If so, which listing keeps the published identity, and how does the other keep resolving?
4. Until that is settled, should routing to osm:way:1073135441 be withheld? A disputed entry is proposed in docs/destinations/ledger.json and is not published until verified.

## Guard added

scripts/build-destinations.js now stops the build when a listing with the same name sits within 10 km of a restricted destination without a reviewed disposition. It also stops for any listing on the same exact pin or within the one-mile withholding distance. That check found osm:way:1073135441, which is outside one mile.
