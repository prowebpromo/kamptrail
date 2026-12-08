/* Bounded, static route and whole-hike evidence for the Yosemite review pilot. */
(function (global) {
  'use strict';
  const defaultDriveMinutes = 30;
  const reviewed = '2026-12-08';
  const conditionsByCampground = {
    'osm:way:227298735': 'https://www.nps.gov/yose/planyourvisit/conditions.htm',
    'osm:relation:17579544': 'https://www.nps.gov/cany/planyourvisit/road-conditions.htm'
  };
  const yosemiteFallsParking = {
    accessId: 'yosemite-falls-day-use-parking',
    parking: 'Yosemite Falls day-use parking',
    seconds: 543.7,
    roadMeters: 4616.9,
    parkingPoint: [-119.601767, 37.740662],
    roadAccess: 'public',
    note: 'Use the day-use lot and cross Northside Drive to the Camp 4 trailhead. The walk from parking is extra. Check parking hours and trail conditions.',
    source: 'https://www.nps.gov/yose/planyourvisit/yosemitefallstrail.htm'
  };
  const sites = {
    'osm:way:227298735': [
      {
        ...yosemiteFallsParking,
        id: 'columbia-rock',
        name: 'Columbia Rock',
        hikeMiles: 2,
        elevationGainFeet: 1000,
        difficulty: 'Moderate'
      },
      {
        ...yosemiteFallsParking,
        id: 'top-of-yosemite-falls',
        name: 'Top of Yosemite Falls',
        hikeMiles: 7.2,
        elevationGainFeet: 2700,
        difficulty: 'Strenuous'
      },
      {
        id: 'bridalveil-fall-main-parking',
        name: 'Bridalveil Fall Trail',
        parking: 'Bridalveil Fall main parking lot',
        seconds: 1210.7,
        roadMeters: 13124.3,
        parkingPoint: [-119.6518455, 37.7167485],
        roadAccess: 'public',
        hikeMiles: 0.5,
        elevationGainFeet: 80,
        approximateElevation: true,
        difficulty: 'Easy',
        note: 'A paved trail starts at the lot. Gate hours and parking availability need confirmation.',
        source: 'https://www.nps.gov/yose/planyourvisit/bridalveilfalltrail.htm'
      },
      {
        id: 'chilnualna-falls-parking',
        name: 'Chilnualna Falls',
        parking: 'Chilnualna Falls trailhead parking',
        seconds: 3749.2,
        roadMeters: 50137.3,
        parkingPoint: [-119.6347466, 37.5481341],
        roadAccess: 'public',
        hikeMiles: 8.2,
        elevationGainFeet: 2400,
        difficulty: 'Very challenging',
        note: 'Parking is near the trailhead. Check for road delays and available parking.',
        source: 'https://www.nps.gov/yose/planyourvisit/wawonahikes.htm'
      }
    ],
    'osm:relation:17579544': [
      {
        id: 'syncline-loop',
        accessId: 'upheaval-dome-parking',
        name: 'Syncline Loop',
        parking: 'Upheaval Dome parking',
        seconds: 2508.3,
        roadMeters: 34024.1,
        parkingPoint: [-109.9260332, 38.4263041],
        roadAccess: 'public',
        hikeMiles: 8.1,
        distanceLabel: 'mi loop',
        difficulty: 'Strenuous',
        note: 'Canyonlands entrance pass required. Check Island in the Sky road conditions and parking.',
        agency: 'National Park Service',
        source: 'https://www.nps.gov/places/syncline-loop-trail.htm'
      },
      {
        id: 'corona-arch-parking',
        name: 'Corona Arch',
        parking: 'Corona Arch trailhead parking',
        seconds: 3317.8,
        roadMeters: 47145.4,
        parkingPoint: [-109.6325598, 38.5743137],
        roadAccess: 'public',
        hikeMiles: 3,
        difficulty: 'Moderately strenuous',
        note: 'The estimate uses paved highways to the gravel lot. Check access and parking before leaving camp.',
        agency: 'Bureau of Land Management',
        source: 'https://www.blm.gov/visit/corona-arch-trail'
      }
    ]
  };

  function withinDriveTime(record, maximumMinutes) {
    return record.roadAccess === 'public' && Number.isFinite(record.seconds)
      && record.seconds > 0 && record.seconds <= maximumMinutes * 60;
  }
  const withinThirtyMinutes = record => withinDriveTime(record, defaultDriveMinutes);

  function select(campgroundId, {maximumDriveMinutes = defaultDriveMinutes, difficulty = ''} = {}) {
    if (!Object.hasOwn(sites, campgroundId)) return null;
    const records = sites[campgroundId];
    return records.filter(record =>
      (maximumDriveMinutes === null || withinDriveTime(record, maximumDriveMinutes)) &&
      (!difficulty || record.difficulty === difficulty)
    ).map(record => ({...record, parkingPoint: [...record.parkingPoint]}));
  }

  function parkingStop(record) {
    const [lng, lat] = record.parkingPoint;
    const id = `spot:${lat.toFixed(5)},${lng.toFixed(5)}`;
    return {
      type: 'Feature',
      geometry: {type: 'Point', coordinates: [lng, lat]},
      properties: {id, name: record.parking, type: 'spot', fee_status: 'unknown', amenities: [], rig_friendly: []}
    };
  }

  function createPanel() {
    const t = key => global.KampTrailI18n?.t(key) ?? key;
    const element = (tag, text) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      return node;
    };
    const section = element('section');
    section.className = 'kt-trail-drive-pilot';
    const heading = element('h3', t('Trailhead drive times (pilot)'));
    const limit = element('select');
    for (const minutes of [30, 60, 90, null]) {
      const option = element('option', minutes === null ? t('Any drive time') : minutes + ' ' + t('minutes or less'));
      option.value = minutes ?? '';
      limit.append(option);
    }
    const limitLabel = element('label', t('Maximum drive time'));
    limitLabel.append(limit);
    const difficultyLabel = element('label', t('Hike difficulty'));
    const difficulty = element('select');
    for (const value of ['', ...new Set(Object.values(sites).flat().map(record => record.difficulty))]) {
      const option = element('option', t(value || 'All difficulty levels'));
      option.value = value;
      difficulty.append(option);
    }
    difficultyLabel.append(difficulty);
    const controls = element('div');
    controls.append(limitLabel, difficultyLabel);
    const status = element('p');
    status.setAttribute('role', 'status');
    const results = element('ul');
    const conditionsLink = element('a', t('Check park road and trail conditions'));
    const note = element('p', t('Estimated one-way pickup drive to parking when access is open. Estimates exclude traffic, parking delays and the hike. Campground fit is checked separately.'));
    const date = element('p', t('Route estimate date') + ' ' + reviewed);
    section.append(heading, controls, status, results, note, date, conditionsLink);
    const number = value => global.KampTrailI18n?.number(value, {maximumFractionDigits: 1}) ?? value.toLocaleString();
    let campgroundId;
    function update(id = campgroundId) {
      campgroundId = id;
      const maximumDriveMinutes = limit.value ? Number(limit.value) : null;
      const records = select(id, {maximumDriveMinutes, difficulty: difficulty.value});
      controls.hidden = records === null;
      results.replaceChildren();
      status.textContent = records === null
        ? t('No reviewed drive-time estimates for this campground.')
        : records.length ? '' : t('No reviewed trailheads match these filters.');
      note.hidden = date.hidden = records === null;
      const conditions = conditionsByCampground[id];
      conditionsLink.hidden = !conditions;
      if (conditions) conditionsLink.href = conditions;
      else conditionsLink.removeAttribute('href');
      for (const record of records ?? []) {
        const item = element('li');
        const details = element('details');
        details.append(element('summary', record.name));
        const agency = record.agency || 'National Park Service';
        const link = element('a', t('Official hike details'));
        link.href = record.source;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        const minutes = Math.round(record.seconds / 60);
        const duration = '≈' + minutes;
        const timing = element('p', duration + ' ' + t('min by road to') + ' ' + record.parking);
        const hike = element('p', t(record.difficulty) + ' · ' + number(record.hikeMiles) + ' ' + t(record.distanceLabel || 'mi round trip') + ' · ' + t(agency));
        if (Number.isFinite(record.elevationGainFeet)) {
          const gain = (record.approximateElevation ? '≈' : '') + number(record.elevationGainFeet);
          details.append(element('p', gain + ' ' + t('ft elevation gain')));
        }
        const save = element('button', t('Save parking to trip'));
        save.type = 'button';
        save.addEventListener('click', () => {
          const stop = parkingStop(record);
          global.KampTrailTrip?.addStop(stop.properties.id, stop);
        });
        const action = element('p');
        action.append(save);
        details.append(element('p', t(record.note)), link, action);
        item.append(timing, hike, details);
        results.append(item);
      }
    }
    limit.addEventListener('change', () => update());
    difficulty.addEventListener('change', () => update());
    return {element: section, update};
  }

  const api = {select, withinThirtyMinutes, parkingStop, createPanel};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (new URLSearchParams(global.location.search).get('trail-drive-time') === 'pilot') {
    global.KampTrailTrailDriveTimes = api;
  }
})(globalThis);
