# 2.70.0: access warning on Scout and retreat camps

Version 2.70.0, service worker cache `kt-v143`. Built on 2.69.0. Approved by Chuck on December 27, 2026: keep uncertain camps listed with a warning, and hide only camps confirmed private.

## What changes
- 648 listings now say "Scout or group camp. Public access not confirmed." in the popup, the campsite list, route results and the state pages.
- No listing is added or removed. No id, name, fee or filter changes.
- Camps whose own OpenStreetMap record says private, no access or military were already left out. That rule is unchanged, and a test covers it.

## The sample test, done before the code
Every published OpenStreetMap listing with a Scout, church, YMCA, 4-H, retreat or conference word in its name or operator was read by name: 750 in all.
- A plain word match would have been wrong. It would label Scout Mountain Campground (Forest Service), Scout Lake, Church Creek Shelter and Long's Retreat.
- The first strict rule matched 657. Three were places and not owners: Methodist Cove Campground, Moravian Falls Family Campground and Old Church Campground. The rule now skips them.
- Before that, three changes came from the review. County 4-H fairgrounds are skipped. Tri-County Baptist counts as a church. "Girls Scouts" counts as Girl Scouts.
- The full list, labeled and not labeled, is in `docs/audit/2.70.0-group-camps.csv`.

## Second review, after the independent check
The first version labeled 654. The independent review found public campgrounds among them. All 654 were read again, with the operator-only matches first, and six lost the warning.

| Listing | Why |
|---|---|
| Eagle Nest Lake State Park Campground, NM | A state park. OpenStreetMap names Philmont Scout Ranch as operator |
| NFS Cimarron Campground, NM | A Forest Service campground. Same operator tag |
| Somerset Beach Campground, MI | The operator takes nightly RV and tent reservations |
| Covenant Hills Campground, MI | The operator lists RV and tent sites with nightly rates and online reservations |
| Anderson Cabins & Camping, WI | Green Lake Conference Center lists it for individual camping |
| Tower View Circle, WI | Green Lake Conference Center lists it for individual camping |

- The first two are a rule fix: a public name now comes before the operator and the `scout` tag.
- The other four are exact records in `PUBLIC_REVIEWED`. The id and the name must both match. A private mark on the record still hides it.
- Nine others were looked up and keep the warning. Cedar Grove and Shady Oak at Green Lake are group circles. Samish Island rents to non-profit groups. Camp Sloggett no longer offers tent camping.
- Sources are in the audit file. A word such as "Campground" in the name is not proof of public access, so it is not a rule.

This checks the names against the rule, and 15 camps against a web source. For the other labeled camps, nothing here checks whether they take the public. Nobody contacted the camps.

## The rule
`groupCamp` in `data-quality.js`. It reads only the OpenStreetMap element's own name, operator and tags.

| Basis | Listings |
|---|---|
| Scout group named as operator | 298 (162 are Philmont Scout Ranch) |
| Church, YMCA, 4-H or retreat group as operator | 119 |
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
