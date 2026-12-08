# [Verified] Federal trail-source checks, December 7, 2026

- [Verified] Read at approximately 9:19–9:22 p.m. Eastern on December 7, 2026; source requests were made today, not inferred from remembered licenses.
- [Verified] Repository instructions and required handoff were read before research: `/workspace/scratch/5cfce7c6ba1e/kamptrail/AGENTS.md` and `docs/HANDOFF_CODEX_2026-11-01.md`; no repository files changed in this research task.
- [Verified] Supporting raw source responses are in the sibling scratch directory `federal-raw/`; these are research evidence, not a production dataset.

## [Verified] US Forest Service National Forest System Trails

- [Verified] Official service/layer opened: https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_TrailNFSPublishWithDataStatus_01/MapServer/0 ; machine-readable schema: https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_TrailNFSPublishWithDataStatus_01/MapServer/0?f=pjson .
- [Verified] Agency-owned ArcGIS item and terms opened: https://www.arcgis.com/sharing/rest/content/items/0969eb1cbb2f4a1d861ee58fff587cc2?f=pjson ; owner is `USFSEnterpriseContent`, `accessInformation` is `U.S. Forest Service`, and `licenseInfo` expressly states U.S. public domain plus worldwide CC0 1.0 Universal dedication at https://creativecommons.org/publicdomain/zero/1.0/ .
- [Verified] Attribution requirement: the item lists `U.S. Forest Service` as the source credit; the displayed terms impose no mandatory attribution condition and expressly use CC0; the layer's `copyrightText` is `USDA Forest Service`.
- [Inferred] Display `Trails: USDA Forest Service` linked to the layer anyway, retain a linked source/date in popups, and keep agency disclaimers available; this satisfies source transparency without claiming agency endorsement.
- [Verified] The terms disclaim data accuracy, legal boundaries/ownership determinations, and unshown hazards; this is planning context and cannot establish closures, legal access, or safe passage.
- [Verified] National XML metadata opened: https://data.fs.usda.gov/geodata/edw/edw_resources/meta/S_USA.TrailNFS_Publish.xml .
- [Verified] Formats: service supports JSON, GeoJSON, PBF; geometry is polyline, source spatial reference NAD83 EPSG:4269; query can return EPSG:4326 for web maps.
- [Verified] Coverage is National Forest System trail geometry approved for public publication; agency layer description explicitly says a forest may publish no information or centerline/basic/management subsets, so coverage and attribute completeness vary by forest.
- [Verified] Service extent is longitude −149.9974 to −65.7439 and latitude 18.2718 to 61.1314; geographic breadth does not establish complete coverage.
- [Verified] Live layer count is **86,082 segments**, from `.../MapServer/0/query?where=1%3D1&returnCountOnly=true&f=json`, saved in `federal-raw/usfs-count.txt`.
- [Verified] Update cadence: service description at https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_TrailNFSPublishWithDataStatus_01/MapServer?f=pjson states daily EDW updates from forest geodatabases and next-day service publication; the XML metadata separately labels source maintenance `Irregular`.
- [Inferred] Treat daily as the publication pipeline cadence, not evidence every trail is field-checked daily; preserve retrieval date and any available record date separately.
- [Verified] Download catalogue at https://data.fs.usda.gov/geodata/edw/datasets.php and its transportation filter returned HTTP 500 during direct requests today; a current national downloadable archive size could not be verified.
- [Verified] ArcGIS item `size:82` describes the service item, not the trail geometry; do not use it as national data weight.
- [Verified] A query of 100 records using only object ID, name, trail class, EPSG:4326, precision 5 and `maxAllowableOffset=0.00005` produced **62,142 bytes raw / 14,181 bytes gzip**; saved in `federal-raw/usfs-minimal-sample.txt`.
- [Inferred] Simple sample extrapolation yields about **53.5 MB raw / 12.2 MB gzip** nationally at that simplification and field selection; formula is sample bytes × 86,082 ÷ 100. This is a biased first-100-record estimate, not an archive measurement or a phone benchmark.
- [Verified] Difficulty rating field: **none in the checked national schema**; values: none; source-provided hiking difficulty availability is **0/86,082 (0%) in this layer's schema**. Free text may mention conditions but is not a structured rating.
- [Verified] The similarly named `trail_class` is explicitly defined by XML metadata as the prescribed scale of trail development/design/management standards, with values `1` minimally developed, `2` moderately developed, `3` developed, `4` highly developed, `5` fully developed, `N` not populated in subset, blank not recorded.
- [Verified] Live grouped `trail_class` counts: `1` 4,343; `2` 26,240; `3` 42,485; `4` 6,527; `5` 593; `N` 5,500; null 394. Valid development class is 80,188/86,082 (93.15%), **not hiking difficulty**.
- [Inferred] Never remap development class to Easy/Moderate/Hard. Show `Not rated` unless another source carries an explicit rating, with that source identified.
- [Verified] Source has `trail_type` (`TERRA`, `SNOW`, `WATER`), `hiker_pedestrian_managed`, accepted/discouraged/restricted date ranges and `trail_name`; it includes more than hiking trails.
- [Inferred] For an agency-backed hiking prototype, filter to terra trails with explicit hiking evidence and retain restriction/date details; do not turn missing use data into permission.

## [Verified] National Park Service Public Trails

- [Verified] Official public layer opened: https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_Trails_Geographic/FeatureServer/0 ; machine-readable schema at the same URL with `?f=pjson`.
- [Verified] Dataset metadata opened directly as XML: https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_Trails_Geographic/FeatureServer/0/metadata?f=xml .
- [Verified] NPS ownership/terms opened: https://www.nps.gov/aboutus/disclaimer.htm . It says NPS-created material is generally U.S. public domain unless otherwise indicated, acknowledges possible third-party rights, and allows copying/distribution under applicable law.
- [Verified] Dataset credits name individual NPS park units, regional GIS programs and the NPS National Geospatial Program; the metadata permits general information/mapping use and explicitly excludes navigation/emergency/resource-protection decision use.
- [Verified] Attribution requirement: NPS says citation or acknowledgement is appreciated; commercial republication's copyright notice must reference the original U.S. Government work, for example `No claim to original U.S. Government works.`
- [Inferred] Display `Trails: National Park Service` linked to this layer and include `No claim to original U.S. Government works.` in the data credits/copyright notice if this source is used.
- [Verified] No blanket CC0 or CC BY identifier is present in this checked layer metadata; public-domain basis comes from the agency ownership terms, with the stated third-party caveat.
- [Verified] Formats: JSON/GeoJSON/PBF queries; service advertises SQLite, file geodatabase, shapefile, CSV, GeoJSON, KML, Excel and feature-collection exports; source polyline coordinates are NAD83 EPSG:4269 and can be requested as EPSG:4326.
- [Verified] Coverage: official visitor-use routes across NPS units, including hiking/walking/nature/multi-use routes; sensitive/non-public/admin routes removed; nationwide representation does not establish every park or trail is included.
- [Verified] Live layer count is **31,389 segments**, from `.../FeatureServer/0/query?where=1%3D1&returnCountOnly=true&f=json`, saved in `federal-raw/nps-count.txt`.
- [Verified] Update cadence is **not published in the checked metadata or service description**; source supplies `EDITDATE`, `SOURCEDATE` and `CREATEDATE` fields but the layer has `hasLastEditTime:false`.
- [Inferred] Use a retrieval timestamp and available record dates; do not promise daily or real-time updates.
- [Verified] Current full national download size was not published in the checked service/metadata; no full national archive was downloaded.
- [Verified] A query of 100 records using only object ID, name, trail class, EPSG:4326, precision 5 and `maxAllowableOffset=0.00005` produced **125,624 bytes raw / 30,705 bytes gzip**, saved in `federal-raw/nps-minimal-sample.txt`.
- [Inferred] Simple sample extrapolation yields about **39.4 MB raw / 9.6 MB gzip** nationally; formula is sample bytes × 31,389 ÷ 100. This is a biased first-100-record estimate, not a measured national archive or phone benchmark.
- [Verified] Difficulty rating field: **none in checked public schema**; values none; source-provided hiking difficulty availability is **0/31,389 (0%) in this layer's schema**.
- [Verified] `TRLCLASS` contains trail development classes such as `Class 1: Minimally Developed` through `Class 5: Fully Developed`, mixed raw numeric codes including `6`, `Unknown`, `Not Applicable` and whitespace; these are not usable as a consistent Easy/Moderate/Hard rating.
- [Verified] Grouped `TRLCLASS` counts saved in `federal-raw/nps-class-counts.txt`: `Unknown` 14,898, `Not Applicable` 151, whitespace 73; remaining labels/codes 16,267, still not difficulty.
- [Verified] Other useful fields include `TRLUSE`, `TRLTYPE`, `TRLSTATUS`, `OPENTOPUBLIC`, `SEASONAL`, `SEASDESC`, `UNITCODE`, `UNITNAME`; some values are missing or unknown, and a trail geometry can be a non-hiking use such as pack/saddle.
- [Verified] Some sampled `NOTES` contain OSM-style tags rather than clear original surveying provenance; NPS general terms warn that third-party rights can apply.
- [Inferred] For a conservative implementation, use explicit agency-owned/public-domain source excerpts only after source terms review; if using OSM-derived fields or geometry, retain OSM attribution/license rather than assuming republication erased those rights.

## [Inferred] Integration guidance from these two sources

- [Inferred] Both sources can support account-free geographic trail lines near selected campgrounds; neither supports a uniform national difficulty filter on its own.
- [Inferred] Fetch a bounded radius/viewport on demand, select only useful attributes, simplify geometry, cap returned features and clearly label a capped/partial result; do not send all national lines to every phone.
- [Inferred] A campground-to-line distance is proximity to mapped geometry, not distance to a trailhead or an accessible connection. Label straight-line proximity explicitly and avoid claims of walkability.
- [Inferred] A source-specific saved extract with dates is easier to make reproducible and fast for the three-area prototype than relying on live cross-origin agency services for every user click; national refresh/tiling is later work.
- [Verified] No API keys, paid account, new account or money was required for the source metadata, count and sample requests made in this check.

## [Verified] Pinecrest / Stanislaus hiking-use check

- [Verified] A USFS query of `trail_type='TERRA'` within 16,093 meters of longitude −119.99, latitude 38.19 returned 261 segments; raw response is `federal-raw/usfs-pinecrest-hiker.txt`.
- [Verified] Of those 261, 45 have `hiker_pedestrian_managed='01/01-12/31'`; 216 instead have `hiker_pedestrian_accpt_disc='01/01-12/31'`; none have explicit accepted, discouraged or restricted fields populated in this sampled area.
- [Verified] Explicit managed rows include `PINECREST PEAK/CATFISH LAKE`, objectid 13140118, trail number 18E09; `CRABTREE`, 13139278, 20E16; `WATERHOUSE LAKE`, 13139332, 19E31; `TRAIL OF THE GARGOYLES INTERPE`, 13140397, 18E84.
- [Verified] Official XML field definitions distinguish managed hiking, accepted hiking, discouraged hiking, accepted-or-discouraged hiking, and restricted hiking; the accepted-or-discouraged field is ambiguous for an affirmative hiking-use filter.
- [Verified] National non-null/non-`N/A`/non-whitespace counts over 86,082 total segments: `hiker_pedestrian_managed` 32,379; `hiker_pedestrian_accpt` 9,567; `hiker_pedestrian_disc` 234; `hiker_pedestrian_accpt_disc` 48,251; `hiker_pedestrian_restricted` 1,498. These categories may overlap and must not be added as a unique-record total.
- [Inferred] If a unified secondary dataset drops USFS hiking-use evidence, the original USFS dataset can provide explicit hiking evidence for the Stanislaus acceptance case; prefer explicit managed/accepted terra segments with source fields preserved and current-conditions caveats.
