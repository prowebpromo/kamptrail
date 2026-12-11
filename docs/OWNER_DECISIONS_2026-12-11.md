# Handoff section 3.3 and 3.2 resolution, 2026-12-11

Owner instruction (Chuck Price, 2026-12-11 15:29 ET): "use your judgement & proceed: Still waiting on your three owner decisions from the handoff (the OSM website identity rule, the tourism candidate, and storing the raw Recreation.gov type)."

The handoff (`docs/HANDOFF_CODEX_2026-11-01.md`) is dated Nov 1. Two of its three items were already settled. One was decided today under the delegation above.

| Handoff item | Outcome | Evidence |
| --- | --- | --- |
| 3.3.3 Store raw `FacilityTypeDescription` and `LastUpdatedDate` | Already in place. No work needed | `scripts/fetch_recreation_gov_data.py` copies both fields onto each feature when the source has them. All 4,505 `ridb:` records in `data/campsites/??.geojson` carry both. Tests: `scripts/tests/test_data_pipeline.py` |
| 3.2 and 3.3.2 Tourism type and admission candidate (branch `candidate/tourism-type-admission`, head c109f339) | Superseded. Do not merge that branch | Chuck decided on Nov 1 and Nov 15 (`docs/TOURISM_INTEGRATION_2026-11-15.md`: "Apply the 24 supported classifications; retain 12 under review"). That work was integrated and is live. The live search index holds 8 `lodging` listings, 819 `dispersed`, 73 `other`. The older candidate proposed 10 lodging and the 51 description-only upgrades, which that decision did not adopt |
| 3.3.1 Count an absorbed OSM element's website link to the same Recreation.gov facility id as exact identity | Decided: no. Keep the 2.34.0 behavior | See below |

## Website identity rule

Decision: a website link inside an absorbed OSM element does not make that element the Recreation.gov facility. The 18 listings keep their current rig tags from the Recreation.gov record's own evidence only.

Reasons:
- An OSM `website` value is an editor's own entry. It is not an agency identifier and it can name a parent area, a reservation page or a neighbouring site.
- The standing owner rule, stated on Nov 15 for tourism, is that a name and point match cannot transfer an agency's classification. Counting a link as identity would transfer evidence the same way.
- The cost of being conservative is small and visible: 18 listings show no Tents, Trailers or RV tag from OSM. A wrong transfer would show a camper a rig type that no agency published.
- Nothing ships. No data or code changes.

Reverse this by an explicit owner instruction. A safer route to the same result is a rule that accepts only a link whose URL carries the host's own facility id, checked listing by listing.

Not verified here: the exact 18 listing ids. Section 2.34.0 of `docs/RIG_TAG_OWNERSHIP_2.34.0.md` is the source of that count.
