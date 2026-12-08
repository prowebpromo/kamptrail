/* Bounded, static route and whole-hike evidence for the trailhead planning pilot. */
(function (global) {
  'use strict';
  const defaultDriveMinutes = 30;
  const reviewed = '2026-12-08';
  const conditionsByCampground = {
    'osm:way:227298735': 'https://www.nps.gov/yose/planyourvisit/conditions.htm',
    'osm:relation:17579544': 'https://www.nps.gov/cany/planyourvisit/road-conditions.htm',
    'osm:way:174308605': 'https://www.fs.usda.gov/r04/dixie/recreation/red-canyon-campground',
    'ridb:233251': 'https://www.fs.usda.gov/r02/sanjuan/conditions'
  };
  const campgroundContext = {
    'osm:relation:17579544': {
      text: 'BLM reports RV-capable loops at Horsethief. An individual campsite length or fifth-wheel fit is unverified.',
      source: 'https://www.blm.gov/visit/horsethief-campground'
    },
    'osm:way:174308605': {
      text: 'The Forest Service listed Red Canyon Campground seasonally closed on December 8, 2026.',
      source: 'https://www.fs.usda.gov/r04/dixie/recreation/red-canyon-campground'
    },
    'ridb:233251': {
      text: 'The Forest Service listed both West Dolores Campground and West Dolores Road (FR 535) closed on December 8, 2026.',
      source: 'https://www.fs.usda.gov/r02/sanjuan/recreation/west-dolores-campground'
    }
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
      },
      {
        id: 'grandstaff-canyon',
        accessId: 'grandstaff-canyon-trailhead-parking',
        name: 'Grandstaff Canyon',
        parking: 'Grandstaff Canyon Trailhead parking',
        seconds: 2360.5,
        roadMeters: 38883.1,
        parkingPoint: [-109.5336838, 38.6098075],
        roadAccess: 'public',
        hikeMiles: 2,
        distanceLabel: 'mi one way',
        note: 'BLM lists a stream-crossing hike to Morning Glory Bridge. The estimate excludes potential SR-128 construction delays.',
        agency: 'Bureau of Land Management',
        source: 'https://www.blm.gov/visit/grandstaff-canyon-trailhead'
      },
      {
        id: 'mill-creek-north-fork',
        accessId: 'mill-creek-north-fork-trailhead-parking',
        name: 'Mill Creek North Fork',
        parking: 'Mill Creek Powerhouse Lane parking',
        seconds: 2843.7,
        roadMeters: 41766.5,
        parkingPoint: [-109.5174801, 38.5618477],
        roadAccess: 'public',
        note: 'The BLM trailhead has limited parking. Whole-hike distance, difficulty and elevation gain remain unverified.',
        agency: 'Bureau of Land Management',
        source: 'https://www.blm.gov/programs/national-conservation-lands/utah/mill-creek-canyon-wsa'
      }
    ],
    'osm:way:174308605': [
      {
        id: 'birdseye',
        accessId: 'red-canyon-visitor-center-parking',
        name: 'Birdseye',
        seconds: 73.2,
        roadMeters: 900.6,
        parkingPoint: [-112.3192148, 37.7458408],
        roadAccess: 'closed',
        note: 'The campground and visitor center were listed closed. The route is a seasonal estimate from the highway side of the campground gate.'
      },
      {
        id: 'losee-canyon',
        accessId: 'losee-canyon-trailhead-parking',
        name: 'Losee Canyon',
        seconds: 680,
        roadMeters: 6418.6,
        parkingPoint: [-112.3337044, 37.7697098],
        roadAccess: 'closed',
        note: 'The campground was listed closed. The seasonal model starts outside the gate and includes the unpaved Losee access road.'
      },
      {
        id: 'golden-wall-buckhorn-from-camp',
        name: 'Golden Wall via Buckhorn',
        roadAccess: 'closed',
        note: 'The campground was listed closed. When camp is open, this five-mile round trip starts at its own Buckhorn trailhead.'
      }
    ],
    'ridb:233251': [
      {
        id: 'geyser-spring',
        accessId: 'geyser-spring-trailhead-parking',
        name: 'Geyser Spring',
        seconds: 2715.6,
        roadMeters: 19615.1,
        roadAccess: 'closed',
        note: 'Public route access was listed closed at West Dolores Road (FR 535).'
      },
      {
        id: 'lower-stoner-mesa',
        name: 'Lower Stoner Mesa',
        roadAccess: 'closed',
        note: 'The campground and West Dolores Road were listed closed. The trailhead approach is via FR 688 off FR 535.'
      },
      {
        id: 'priest-gulch',
        name: 'Priest Gulch',
        roadAccess: 'closed',
        note: 'The campground was listed closed. The trailhead shares access off CO 145 via FR 548 with Calico South.'
      },
      {
        id: 'calico',
        name: 'Calico',
        roadAccess: 'closed',
        note: 'The campground was listed closed. Calico North and Calico South have separate public approaches. The intended trail section needs confirmation.'
      }
    ]
  };

  function withinDriveTime(record, maximumMinutes) {
    return record.roadAccess === 'public' && Number.isFinite(record.seconds)
      && record.seconds > 0 && record.seconds <= maximumMinutes * 60;
  }
  const withinThirtyMinutes = record => withinDriveTime(record, defaultDriveMinutes);

  function select(campgroundId, {maximumDriveMinutes = defaultDriveMinutes, difficulty = '', includeUnrated = false} = {}) {
    if (!Object.hasOwn(sites, campgroundId)) return null;
    const records = sites[campgroundId];
    return records.filter(record =>
      withinDriveTime(record, maximumDriveMinutes ?? Infinity) &&
      (!difficulty || (record.difficulty || 'Not rated') === difficulty || (includeUnrated && !record.difficulty))
    ).sort((a, b) => a.seconds - b.seconds).map(record => ({...record, parkingPoint: [...record.parkingPoint]}));
  }

  function heldRoutes(campgroundId) {
    const records = Object.hasOwn(sites, campgroundId) ? sites[campgroundId] : [];
    return records.filter(record => record.roadAccess === 'closed')
      .map(({id, accessId, name, seconds, roadMeters, note}) => ({id, accessId, name, seconds, roadMeters, note}));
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
    for (const value of ['', ...new Set(Object.values(sites).flat().map(record => record.difficulty || 'Not rated'))]) {
      const option = element('option', t(value || 'All difficulty levels'));
      option.value = value;
      difficulty.append(option);
    }
    difficultyLabel.append(difficulty);
    const controls = element('div');
    const unrated = element('input');
    unrated.type = 'checkbox';
    unrated.checked = true;
    const unratedLabel = element('label');
    unratedLabel.append(unrated, ' ', t('Include unrated hikes'));
    controls.append(limitLabel, difficultyLabel, unratedLabel);
    const status = element('p');
    status.setAttribute('role', 'status');
    const results = element('ul');
    const unavailable = element('details');
    const unavailableList = element('ul');
    unavailable.append(element('summary', t('Routes held for access checks')), unavailableList);
    const campgroundNote = element('p');
    const campgroundSource = element('a', t('Official campground details'));
    campgroundSource.target = '_blank';
    campgroundSource.rel = 'noopener noreferrer';
    const campgroundInfo = element('div');
    campgroundInfo.append(campgroundNote, campgroundSource);
    const conditionsLink = element('a', t('Check park road and trail conditions'));
    const note = element('p', t('Estimated one-way pickup drive to parking when access is open. Estimates exclude traffic, parking delays and the hike. Campground fit is checked separately.'));
    const date = element('p', t('Route estimate date') + ' ' + reviewed);
    section.append(heading, campgroundInfo, controls, status, results, unavailable, note, date, conditionsLink);
    const number = value => global.KampTrailI18n?.number(value, {maximumFractionDigits: 1}) ?? value.toLocaleString();
    let campgroundId;
    function update(id = campgroundId) {
      campgroundId = id;
      const maximumDriveMinutes = limit.value ? Number(limit.value) : null;
      const records = select(id, {maximumDriveMinutes, difficulty: difficulty.value, includeUnrated: unrated.checked});
      const held = heldRoutes(id);
      controls.hidden = records === null || (held.length > 0 && held.length === sites[id].length);
      unavailable.hidden = held.length === 0;
      unavailableList.replaceChildren(...held.map(route => {
        const item = element('li');
        item.append(element('strong', route.name), element('p', t(route.note)));
        if (Number.isFinite(route.seconds)) {
          item.append(element('p', t('Modeled drive when access is open') + ' · ≈' + Math.round(route.seconds / 60) + ' ' + t('min')));
        }
        return item;
      }));
      const context = Object.hasOwn(campgroundContext, id) ? campgroundContext[id] : null;
      campgroundInfo.hidden = !context;
      campgroundNote.textContent = context ? t(context.text) : '';
      if (context) campgroundSource.href = context.source;
      else campgroundSource.removeAttribute('href');
      results.replaceChildren();
      status.textContent = records === null
        ? t('No reviewed drive-time estimates for this campground.')
        : records.length ? '' : controls.hidden ? t('No reviewed drives are eligible while access is held.') : t('No reviewed trailheads match these filters.');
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
        const hike = element('p', t(record.difficulty || 'Not rated') + ' · ' + (Number.isFinite(record.hikeMiles) ? number(record.hikeMiles) + ' ' + t(record.distanceLabel || 'mi round trip') : t('Hike distance not reported')) + ' · ' + t(agency));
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
    unrated.addEventListener('change', () => update());
    return {element: section, update};
  }

  const api = {select, withinThirtyMinutes, heldRoutes, parkingStop, createPanel};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (new URLSearchParams(global.location.search).get('trail-drive-time') === 'pilot') {
    global.KampTrailTrailDriveTimes = api;
  }
})(globalThis);
