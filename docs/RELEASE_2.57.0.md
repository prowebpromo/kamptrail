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

## Live acceptance (2026-12-12)
- Merge SHA 3e6b4ddde051bcd050b661ca97563df5172b8606. https://kamptrail.com/release.json showed it after the Publish Hostinger run succeeded.
- Live 200: /rest-areas/, /rest-areas/montana.html, /rest-areas/indiana.html, /rest-areas/california.html, /free-camping/texas.html, /guides.html, /sitemap.xml (110 URLs).
- Content: Indiana shows "has not reviewed INDOT's statewide overnight rules" and 16 of 17 facilities prohibited per their own pages. Montana shows allowed, camping prohibited, 12 hours. Free-camping Texas links the Texas rest-area page.
- Homepage serves WebSite, Organization and WebApplication JSON-LD. Guides links the three state hubs.
- Desktop: Montana page rendered with summary, rules and as-of line.
- Mobile (390 px frame): no horizontal overflow and one h1 on /rest-areas/, Montana, Indiana, guides and home. JSON-LD parses on each.
- Not tested: a real phone, and external operator links (several operator sites block automated requests).
- CI history: 6a28e4a and 6efc5b1 failed the guides card count test (9 expected, 12 present after the three new cards). The expected count was updated and 829ef9a passed all checks.
