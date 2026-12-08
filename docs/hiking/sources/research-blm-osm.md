# [Verified] BLM and OpenStreetMap trail-source research

[Verified] Source pages and service responses were opened during this run, recorded at 2026-12-07 21:22:56 EST. KampTrail AGENTS.md and its required handoff were read first. No repository files were modified.

## [Verified] BLM public managed trails

[Verified] Discovery: https://www.blm.gov/services/geospatial/GISData and https://www.blm.gov/services/geospatial . BLM announces national GIS endpoint migration before February 1, 2027.

[Verified] Dataset metadata: https://www.arcgis.com/sharing/rest/content/items/974363b4f22244d49350753f8fb5af32/info/metadata/metadata.xml?format=default&output=html . It explicitly identifies this dataset as public domain, gives monthly maintenance, and credits BLM Admin State.

[Verified] Attribution/terms: Cite Bureau of Land Management; describe modifications; do not imply BLM endorsement. Suggested visible text: “Trail data: Bureau of Land Management”. Retain a metadata note for geometry simplification/filtering. This is a public-domain source with use constraints, not CC BY or MIT. Data are provided as-is.

[Verified] Working no-key data service: https://services1.arcgis.com/KbxwQRRfWyEYLgp4/ArcGIS/rest/services/BLM_Natl_GTLF_Public_Managed_Trails/FeatureServer/2 . Supported query formats: JSON, GeoJSON, PBF. Geometries are polylines. Query limit 2,000 per response; pagination/statistics supported.

[Verified] API count: 19,521 records. Item API https://www.arcgis.com/sharing/rest/content/items/974363b4f22244d49350753f8fb5af32?f=pjson reports 49,061,888 bytes (hosted-service storage, NOT GeoJSON download weight). Layer has 37 fields. Ten-record GeoJSON sample is 54,453 bytes.

[Verified] Coverage metadata names all or some state offices: AK, AZ, CA, CO, Eastern States, ID, MT, NV, NM, OR/WA, UT, WY. Actual service extent is approximately lon -152.97 to -104.55, lat 31.68 to 67.25, so national naming does not establish complete national trail coverage.

[Verified] Current metadata publication date is November 6, 2026. ArcGIS item modified/last edit timestamps are November 12, 2026. Declared monthly maintenance does not prove every trail is inspected monthly.

[Verified] Difficulty: this layer has NO hiking-difficulty field. Consequently 0 of 19,521 records can supply a rating from this schema; field and coded values are not applicable. PLAN_MODE_TRNSPRT and OBSRVE_ROUTE_USE_CLASS describe use/designation or physical use class, not hiking difficulty. Do not relabel those as easy/moderate/hard.

[Inferred] A BLM-only prototype would need hiker-use admission rules, safe handling of unknown restrictions, bounded extraction, and source-specific provenance; it would not cover NP/NF trails. A single public-domain USGS aggregate is simpler if its acceptance areas and hiker flag pass independent review.

## [Verified] OpenStreetMap

[Verified] License opened: https://www.openstreetmap.org/copyright . Database license is ODbL 1.0, https://opendatacommons.org/licenses/odbl/1-0/ . Commercial reuse is explicitly allowed in section 3.1, subject to notice/share-alike conditions.

[Verified] Attribution opened: https://osmfoundation.org/wiki/Licence/Attribution_Guidelines . Visible map credit may be “© OpenStreetMap contributors” linked to https://www.openstreetmap.org/copyright . Distributed derived data must carry ODbL attribution/license notices. Keep OSM-derived trails separately licensed from application code and federal trail data.

[Verified] Coverage is worldwide and community contributed. Formats include OSM XML and PBF. https://planet.openstreetmap.org/ currently shows weekly planet XML 168 GB and PBF 90 GB. These are full-planet compressed snapshots, not US hiking-only data. US hiking-only download bytes were not measured.

[Verified] Download guidance opened: https://wiki.openstreetmap.org/wiki/Downloading_data . It recommends regional extracts for large downloads and warns the main editing API is not for bulk retrieval. Weekly planet cadence is verified; local trail edits have no fixed inspection/review cadence.

[Verified] Difficulty documentation opened: https://wiki.openstreetmap.org/wiki/Key:sac_scale . Source field sac_scale has seven documented values: strolling, hiking, mountain_hiking, demanding_mountain_hiking, alpine_hiking, demanding_alpine_hiking, difficult_alpine_hiking. It measures technical hiking difficulty, not effort inferred from length/elevation. Values can be absent or invalid and ratings are subjective.

[Verified] Bounded sample downloaded today: https://www.openstreetmap.org/api/0.6/map?bbox=-113.02,37.18,-112.97,37.23 . Among 380 returned ways whose own highway is path, footway, or track, 5 have sac_scale, all hiking: 5/380 = 1.32% filled. This is a Zion-area selection including ordinary paths/tracks, irrespective of access; it is NOT a national hiking-trail coverage estimate. Raw XML is 6,865,668 bytes. Adjacent ways can extend beyond the query box.

[Verified] Smaller Moab sample https://www.openstreetmap.org/api/0.6/map?bbox=-109.58,38.63,-109.56,38.65 contains one candidate way, Courthouse Wash Trail, with no sac_scale: 0/1. National US filled share remains unmeasured. Do not represent this sample as national evidence.

[Verified] Global Taginfo snapshot https://taginfo.openstreetmap.org/api/4/key/stats?key=sac_scale reports 933,270 ways with sac_scale as of December 7, 2026 00:58:53 UTC. This numerator has no matching US-hiking denominator, so it does not establish usable US percentage. https://taginfo.openstreetmap.org/api/4/key/values?key=sac_scale&page=1&rp=20&sortname=count&sortorder=desc also shows invalid/unknown values.

[Verified] Public Overpass guidance opened: https://wiki.openstreetmap.org/wiki/Overpass_API . Current main-server policy discourages interactive app use and says commercial apps are generally against its usage policy, except one-off queries. A single research-only bounded query attempt returned HTTP 406 and downloaded no data.

[Inferred] Do not build a runtime public-Overpass dependency. An OSM prototype can use checked-in bounded extracts with explicit ODbL notices and local viewport/campground loading. A national version should use reproducible regional-extract processing and self-hosted tiles, with source freshness and attribution retained. No account or paid API is needed for that extraction route, but processing/storage work is material.

[Inferred] OSM source ratings are legally and technically usable where present, but local fill evidence is too sparse to promise useful difficulty filtering. If selected, expose exact source categories and always retain “not rated”; do not synthesize ratings from elevation, surface, use class, or distance.

## [Verified] Evidence files

[Verified] Scratch evidence directory: /workspace/scratch/5cfce7c6ba1e/source-evidence/ . BLM files: blm-managed-hosted.json, blm-managed-item.json, blm-managed-meta.xml, blm-count.json, blm-sample.json. OSM files: osm-zion-sample.xml, osm-zion-difficulty-summary.json, osm-api-map.xml, osm-moab-difficulty-summary.json, osm-sac.json, osm-stats.json.

[Verified] Additional USGS responses discovered during initial research are usgs-trails-service.json, usgs-trails-layer.json, usgs-count.json, usgs-zion.json, usgs-davidson.json, and usgs-moab.json. A separate agent owns USGS analysis. The Moab response was intentionally capped at 200 and must not be treated as a complete extract.
