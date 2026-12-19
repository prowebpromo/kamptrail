# Region candidate intake

Run from the repository root in a shell with input redirection.

```sh
node scripts/stage-region-candidates.js < candidates.json
node --test tests/region-candidates.test.js
```

PowerShell users can pipe `Get-Content -Raw -Encoding utf8 candidates.json` into the same Node command. Review JSON appears on stdout only after the entire batch passes. A failed batch exits 1 and emits no queue. Save successful output separately from the reviewed ledger and release files.

## Input contract

Supply one JSON object with `candidate_version` equal to 1 and a nonempty `candidates` array. Unknown fields are rejected. Each candidate needs the following fields.

| Field | Accepted input |
| --- | --- |
| region | zion, moab, gunnison |
| kind | campground, arrival, hike |
| key | Lowercase letters and digits with optional single internal hyphens. Unique within region and kind. |
| name | Nonempty single-line label |
| candidate_point | Optional. Null or [latitude, longitude] in decimal degrees, retained for research only |
| evidence | Nonempty array of source records |

Each source needs a credential-free HTTPS `url`, a single-line `quote`, the retrieval date `retrieved` (YYYY-MM-DD, no later than today UTC), a `scope` and a `field`.

- Scope options are campground, campground_approach, road_segment, trailhead_parking and hiking_access.
- Field options are identity, arrival, access, vehicle_fit, fees, season, road_status, parking, permits and distance.

## Review boundary

This offline tool validates structure only. It never visits URLs, verifies claims or checks regional geography. All findings remain UNKNOWN. Every routing point is null. Original source excerpts and candidate coordinates stay under `unreviewed`. Check agency authority, identity, scope, dates and conflicts independently before any separate ledger change. Never substitute a campground approach or lot centroid for a verified arrival. This queue cannot update Tahoe, enter a build as a reviewed ledger or publish pages.
