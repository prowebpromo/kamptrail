'use strict';
const {helpers: {esc}} = require('./build-state-pages.js');

// Plain-language text for the Zion, Moab and Gunnison guides. Every fact restates that region's reviewed
// catalog. The copy is tied to one catalog revision: change the catalog and the build stops until this
// file has been reread against it. Nothing here is a new claim about fit, access or permission.
const COPY = {
  zion: {
    revision: 'zion-20261220-r2',
    sections: [
      ['RV size limits on the Zion-Mt. Carmel Highway',
        'These limits cover the highway and tunnel from Canyon Junction to the East Entrance. Include mirrors, racks and other attachments when you measure.',
        ['Single vehicle: up to 35 ft 9 in long', 'Combined vehicles: up to 50 ft long, and 26 ft from hitch to rear axle', 'Width: up to 7 ft 10 in', 'Height: up to 11 ft 4 in', 'Weight: up to 50,000 lb'],
        'You can reach the campgrounds from the South Entrance through Springdale. That does not allow an oversized rig to continue over the highway.'],
      ['Shuttle dates',
        'From December 26, 2026 to January 2, 2027, the first canyon shuttle leaves the Visitor Center at 8:00 a.m. and the last leaves at 4:30 p.m. The last return from Temple of Sinawava is at 5:45 p.m. local time. No shuttle runs from January 3, 2027 until spring. KampTrail has not confirmed the spring restart date.'],
      ['What KampTrail has not confirmed',
        'KampTrail has not confirmed whether your rig fits a site, current road status, a driving route for RVs, or the entrance to the oversized lot at the Visitor Center. Campsites need a reservation. Confirm fees and permits with NPS.']
    ],
    camps: {
      watchman: 'Open year-round. Loops C, D and F exclude rigs 19 ft or longer, and loop E is for tents only. Recreation.gov lists 184 public site labels. In a first screening for fifth wheels, 93 site records gave a length and 76 passed at 35 ft. That does not confirm fit or availability.',
      south: 'Closed October 23, 2026 to March 14, 2027. Closure dates change each year, so check the NPS page before you plan around the reopening. No hookups. Recreation.gov lists 124 public site labels. In a first screening for fifth wheels, 104 site records gave a length and 83 passed at 35 ft. That does not confirm fit or availability.'
    }
  },
  moab: {
    revision: 'moab-20261220-r3',
    sections: [
      ['Oversized parking at the Arches trailheads',
        'NPS recommends leaving oversized vehicles in town or at the visitor center. Oversized spaces at the trailhead lots are limited. A space count does not confirm that your rig fits or that a space is open.',
        ['Devils Garden: 10 oversized spaces', 'Wolfe Ranch: 28 oversized spaces, across the street from the main lot', 'The Windows: 4 oversized spaces, in the lower lot near Double Arch']],
      ['Drive times from the Arches entrance station or visitor center',
        'These are NPS estimates. They do not start from a campground.',
        ['Balanced Rock: 15 to 20 minutes', 'The Windows: 25 to 30 minutes', 'Wolfe Ranch: 30 to 35 minutes', 'Devils Garden: 40 to 45 minutes']],
      ['Shuttle and timed entry in 2027',
        'On December 16, 2026, NPS announced plans with Grand County for a shuttle season from March to June 2027. KampTrail has not confirmed the dates, hours, stops or availability. The timed-entry exemption for 2026 does not settle what applies in 2027.'],
      ['What KampTrail has not confirmed',
        'KampTrail has not confirmed fifth-wheel fit, current road and trailhead access, or a driving route. Confirm fees and permits with NPS.']
    ],
    camps: {
      'devils-garden': 'Keep vehicles and trailers inside the campsite stripes, on pavement or gravel and clear of the road. Recreation.gov has 51 public listings here. None says that a fifth wheel fits.',
      'goose-island-individual': 'BLM’s page lists 20 individual sites and its visitor guide lists 19. The guide’s 40 ft entry does not confirm that your rig fits. The map data shows the south junction as the way in and the north junction as exit only. UDOT recorded One Way, Stop and Do Not Enter signs at the north junction in August 2025. Follow the signs you see there today.'
    }
  },
  gunnison: {
    revision: 'gunnison-20261220-r2',
    sections: [
      ['Roads and trailer limits',
        'US 50 at Lake Fork Bridge reopened to two-way travel on December 6, 2024. CO 92 normally stays open all year, with snow and ice in winter. NPS does not allow vehicles over 22 ft, trailers included, on East Portal Road. That limit does not tell you whether a trailer clears US 50 or CO 92. Check COtrip before you leave.'],
      ['What KampTrail has not confirmed',
        'KampTrail has not confirmed fifth-wheel fit, trailer clearance on the approaches, trailhead access, drive times from the campgrounds, or the 2027 season dates. Confirm fees and permits with NPS.']
    ],
    camps: {
      'elk-creek': 'On US 50 at Elk Creek Main Road. On December 20, 2026, loops A and D were open. Seasonal water, the dump station and flush toilets were off. NPS counts 155 sites and Recreation.gov has 150 public listings. None says that a fifth wheel fits.',
      'lake-fork': 'On CO 92 at Lake Fork. On December 20, 2026, the campground and boat ramp were closed. NPS counts 90 sites and Recreation.gov has 83 public listings. None says that a fifth wheel fits.'
    }
  }
};

function hikeCopy(region, catalog) {
  const copy = COPY[region];
  if (!copy || copy.revision !== catalog.revision) throw new Error('Reread the ' + region + ' guide copy against catalog ' + catalog.revision);
  if (catalog.records.some(r => !copy.camps[r.key])) throw new Error('Missing campground copy for ' + region);
  return copy;
}
const sectionsHtml = copy => copy.sections.map(([title, text, items, after]) =>
  '<h2>' + esc(title) + '</h2><p>' + esc(text) + '</p>' +
  (items ? '<ul>' + items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>' : '') +
  (after ? '<p>' + esc(after) + '</p>' : '')).join('');
// One section per trail on the region guide. The id is the anchor that the retired single-trail address redirects to.
const trailsHtml = rows => '<h2 id="trails">Trails</h2>' + rows.map(r =>
  '<section id="' + esc(r.key) + '"><h3>' + esc(r.name) + '</h3>' + r.text.filter(Boolean).map(t => '<p>' + esc(t) + '</p>').join('') +
  '<p><a href="/#' + r.hash + '">Plan a stay for ' + esc(r.name) + '</a> · <a href="' + esc(r.url) + '">Agency page</a></p></section>').join('');
const trailList = (canonical, rows) => ({'@type':'ItemList', numberOfItems:rows.length,
  itemListElement:rows.map((r, i) => ({'@type':'ListItem', position:i + 1, name:r.name, url:canonical + '#' + r.key}))});
const campsHtml = (copy, catalog) => '<h2 id="campgrounds">Campgrounds</h2>' +
  catalog.records.map(r => '<h3>' + esc(r.name) + '</h3><p>' + esc(copy.camps[r.key]) + '</p>').join('');
// The reviewed record stays on the page word for word, folded, so the plain text above can be checked against it.
const recordHtml = catalog => '<details><summary>Review record behind this page</summary><p>UNKNOWN means KampTrail has not confirmed it. It does not mean unrestricted.</p><p>' +
  esc(catalog.warning) + '</p><p>' + esc(catalog.reference) + '</p>' +
  catalog.records.map(r => '<p>' + esc(r.name) + '. ' + esc(r.description) + '</p>').join('') + '</details>';

module.exports = {hikeCopy, sectionsHtml, trailsHtml, trailList, campsHtml, recordHtml};
