# 2.68.1: unreviewed dump station pins next to a closed one say so

Version 2.68.1, service worker cache `kt-v141`. Follow-up to 2.68.0, requested December 26, 2026.

## Why
OpenStreetMap sometimes maps several dump pins at one campground. A review attaches to one exact pin, so the others beside a closed station looked fine. The nearby list even offered one 10 m from a closed station at Skillet Creek, Wisconsin. In the current data, 17 unreviewed pins stand within 100 m of a closed station. They point at 14 different ones.

## What changes
- The popup, nearby list, route results and newly saved stops say: "This pin is not reviewed. Another dump station about 35 ft away was marked closed for the season. Boondock or Bust review, 2026-12-26." The wording follows the closed station's own record.
- The pin stays unreviewed. It keeps its normal marker, name, access and tags. It takes no price, hours, note or source from the closed station.
- Nearby order for dump stations: first a station with nothing against it, then an unreviewed pin next to a closed station, then a closed station. Distance decides within each step. Order for other services does not change.
- State pages: the Review column reads "Not reviewed. Another about 35 ft away: closed for the season, December 26, 2026". These rows do not count as reviewed.

## Where the pairs come from
`scripts/build-dump-reviews.js` works out the pairs each week and stores them in `dump-reviews.json` as `beside`: pin id, closed station id and whole meters. No coordinates are added.

The review suggested working this out in the browser from loaded stations. The importer does it instead, because it sees every station. A closed station just outside the map view or the 30-mile search would otherwise make the note come and go. The cost is that the pairs change only when the weekly file does, the same as the reviews.

The schema refuses a note on a pin that has its own review, a target that is missing or not closed, a distance over 100 m, and any extra field. A saved file from 2.68.0 has no `beside` and still loads.

## Standing rule
This does not classify a listing from another element. The pin gets no status. The note reports a dated fact about a separate station and how far away it is. It does not say the two are the same facility. Some pairs have no shared name to prove that.

## Not verified
A physical phone. Distances are in feet in all languages, as in the rest of these notes.
