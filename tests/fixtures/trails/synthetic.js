// Invented segments around catalogue campground pins for offline UI and loader tests.
const cases = [
  {key: 'upper-pines', maintainer: 'NPS', count: 36},
  {key: 'wildwood', maintainer: 'FS', count: 5},
  {key: 'sand-flats-group', maintainer: 'BLM', count: 8}
].map(({key, maintainer, count}) => {
  const campground = require('./' + key + '-campground.json');
  const features = Array.from({length: count}, (_, i) => {
    const id = i + 1;
    // Wildwood's invented lines fall between the two tested radii. Other cases
    // include lines on both sides of two miles, with more than 30 in the park case.
    const offset = key === 'wildwood' ? 0.05 + i * 0.001 : (i % 2 ? 0.04 : 0.01) + i * 0.0001;
    const latitude = campground.lat + offset;
    return {
      type: 'Feature', id,
      geometry: {type: 'LineString', coordinates: [[campground.lng - 0.001, latitude], [campground.lng + 0.001, latitude]]},
      properties: {
        objectid: id, permanentidentifier: `test-${key}-${id}`,
        name: `Test trail ${id}`, primarytrailmaintainer: maintainer,
        sourceoriginator: 'Synthetic test provider', sourcedatadecscription: null,
        trailtype: 'Terra Trail', hikerpedestrian: i % 2 ? 'Y' : 'Yes',
        sourceeditdate: null, publisheddate: null
      }
    };
  });
  return {key, maintainer, meta: {campground}, data: {type: 'FeatureCollection', features}};
});

module.exports = cases;
