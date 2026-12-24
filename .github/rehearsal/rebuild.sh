set -euo pipefail
git show HEAD:data/campsites/search-index.json > /tmp/prev-index.json
git show HEAD:data/campsites/withdrawn.json > data/campsites/withdrawn.json
cp /tmp/prev-index.json data/campsites/search-index.json
node scripts/record_health.js start
for s in usfs blm blm_sites; do node scripts/record_health.js record $s US fresh; done
for s in AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY; do
  node scripts/record_health.js record osm $s fresh; node scripts/record_health.js record ridb $s fresh; done
node scripts/build-search-index.js
node scripts/build-listing-history.js --base-ref HEAD --previous-index /tmp/prev-index.json
node scripts/build-search-index.js
node scripts/build-destinations.js
node scripts/build-services.js
