# Release 2.57.0: rest-area state pages, brand schema, guide links

## What ships
- /rest-areas/ hub and 13 state pages (587 official locations) from data/rest-areas. Generated at build time into dist only.
- Each page states what the operator's own sources say about overnight parking, sleeping in a vehicle and camping. "The sources do not state" is used wherever the data is unknown. Facility rows show a rule only where the state-policies exceptions file has one (Indiana, 16 facilities).
- Free-camping state pages link to the rest-area page for the same state.
- Homepage WebSite and Organization JSON-LD (name KampTrail, alternateName KampTrail.com, logo icon-512.png, founder Chuck Price, sameAs the GitHub repo and boondockorbust.com). Planning control for brand-query confusion in Search Console. No ranking effect is claimed.
- guides.html section "State-by-state lists" links the free-camping, rest-areas and rv-dump-stations hubs.
- sitemap.xml adds the rest-area hub and 13 pages.

## Limits
- Oregon and Virginia have policy records but no location files, so they have no page.
- Rest-area data covers 13 states only. No national coverage is claimed.
- Permission wording comes from the policy records. States whose record says the rules were not reviewed (CA, IA, IN, KS, MI) show "Not reviewed", not "Not stated". Internal data notes are not printed. Indiana shows the facility-level rule from its exceptions.

## Live acceptance
Recorded after deploy.
