# 2.70.0: access warning on Scout and retreat camps

Version 2.70.0, service worker cache `kt-v143`. Built on 2.69.0. Approved by Chuck on December 27, 2026: keep uncertain camps listed with a warning, and hide only camps confirmed private.

## What changes
- 654 listings now say "Scout or group camp. Public access not confirmed." in the popup, the campsite list, route results and the state pages.
- No listing is added or removed. No id, name, fee or filter changes.
- Camps whose own OpenStreetMap record says private, no access or military were already left out. That rule is unchanged, and a test covers it.

## The sample test, done before the code
Every published OpenStreetMap listing with a Scout, church, YMCA, 4-H, retreat or conference word in its name or operator was read by name: 750 in all.
- A plain word match would have been wrong. It would label Scout Mountain Campground (Forest Service), Scout Lake, Church Creek Shelter and Long's Retreat.
- The first strict rule matched 657. Three were places and not owners: Methodist Cove Campground, Moravian Falls Family Campground and Old Church Campground. The rule now skips them.
- Before that, three changes came from the review. County 4-H fairgrounds are skipped. Tri-County Baptist counts as a church. "Girls Scouts" counts as Girl Scouts.
- The full list, labeled and not labeled, is in `docs/audit/2.70.0-group-camps.csv`.

This checks the names against the rule. It does not check whether any camp takes the public. Nobody contacted the camps.

## The rule
`groupCamp` in `data-quality.js`. It reads only the OpenStreetMap element's own name, operator and tags.

| Basis | Listings |
|---|---|
| Scout group named as operator | 300 (164 are Philmont Scout Ranch) |
| Church, YMCA, 4-H or retreat group as operator | 123 |
| Church, YMCA, 4-H or retreat camp by name | 130 |
| Scout camp by name | 69 |
| OpenStreetMap `scout` tag | 32 |

Not labeled:
- A record that says access is yes, public or permissive.
- A public operator, such as the Forest Service, a state park or a county.
- RV parks, resorts, fairgrounds, and state, county or city parks by name.
- Recreation.gov, Forest Service and BLM records.

Access is stored as `group_camp: {kind, basis, public_access: 'unconfirmed'}` on the listing and as `h` in the index row. Older pages ignore both.

## Limits
- Youth and summer camps with no Scout or faith word are not labeled. About 30 were seen in the review.
- Some labeled camps do take the public. Snow Mountain Ranch says so in its record and is not labeled. Others may not have said so.
- Camp Geiger and the S-F Scout Ranch have no special rule.
- Saved stops keep their old snapshot. The warning shows when the listing is opened.
