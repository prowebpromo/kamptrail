# Geographic anomaly report

Read-only. Regenerate with `node scripts/geo-anomaly-report.js`. It writes `report.json` and `candidates.csv` here and changes nothing else.

Every row is a candidate for review. The report never merges records, replaces coordinates or publishes an access classification. A restriction reaches the app only through `docs/destinations/ledger.json`, after Codex verification.

| Check | What it flags |
|---|---|
| access_language | A listing's own agency text says boat-only, boat-or-trail, hike or walk-in, river-only, no vehicle access, or a seasonal road closure. `name_only` means only the name says so (weaker evidence). The restriction column shows any ledger entry already covering it. |
| shared_pin | Distinct named facilities on one exact published point. |
| same_name_far | Same name and state 10 to 60 km apart, beyond the build guard's 10 km, or a record whose website tag names a Forest Service record more than 500 m away. |
| area_vs_site | A Forest Service recreation-area point more than 500 m from the INFRA physical-site point it is keyed to (data/sources/usfs-infra-keys.json). |
| restricted_twin | An unrestricted listing with the same name within 60 km of a restricted destination, or whose website tag names it. |

Not covered: Recreation.gov directions text, which the published state files do not carry (Upper Onion Creek was found from the bulk export). Very common names (more than six listings with one name in a state) are skipped in same_name_far.
