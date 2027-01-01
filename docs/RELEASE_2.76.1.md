# 2.76.1 • Forest Service day-use sites

Cache kt-v162. Built on 2.76.0 and the free label corrections of January 1, 2027.

## The problem
The Forest Service feed files some places under camping that are not places to camp. Five of the nine below were shown as free camping.

## What changes
Nine listings leave. Each one's own feed text says so:

| Listing | Forest Service wording | Shown as |
|---|---|---|
| Harrington Fork Picnic Area, ID (usfs:5780) | No overnight camping is allowed. | Unknown |
| Big Hole, ID (usfs:5990) | Big Hole is a day use site | Free |
| Elam Creek Picnic Area, CA (usfs:11303) | There is no overnight camping. | Free |
| Bowery Creek Group Rec Site, UT (usfs:12130) | Day use only. | Unknown |
| Scott Reservoir, AZ (usfs:44713) | Day-use only, no camping. | Free |
| Kinnikinick Lake Picnic Area, AZ (usfs:55000) | converted to a DAY-USE only site | Unknown |
| Galena Creek Visitor Center, NV (usfs:65312) | No overnight camping | Unknown |
| Triangle Pond, MT (usfs:66083) | This location is a day use site only. | Free |
| Wolf Junction (GTT Stop 7), MO (usfs:84207) | No overnight camping at Wolf Junction | Free |

Spruce Grove Campground, WA (usfs:58073) stays and now says "temporarily closed". Its text opens "DAY USE ONLY -- NO CAMPING -- Due to hazard trees" and its status field is blank.

The catalogue goes from 33,761 to 33,752. No listing is added and no id changes. Removed ids are in `withdrawn.json`, so saved stops and shared links open the historical notice.

## The rule
`USFS_NO_CAMPING` in `data-quality.js` names the nine record ids. Text alone decides nothing, because most "no camping" wording in this feed is about one trail, meadow or parking lot. Every published Forest Service record was searched for day-use and no-camping wording, except paid campgrounds, and each match was read.

## Limits
- An archived id does not come back by itself, even if the Forest Service changes its text.
- Domke Lake, WA (usfs:57187) stays. The feed already marks it closed, after a 2015 fire.
- Paid campgrounds with such wording were not reviewed.
