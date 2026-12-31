# 2.74.3 • A renamed scenic road keeps its warning

Cache kt-v159. Codex review of PR 332, December 31, 2026, priority 2.

## The problem
2.74.1 kept five BLM scenic roads, with a warning and an unknown fee. The rule looked for "Back Country Byway" in the name first. If BLM renamed Big Sheep Creek (`blm-area:624`) to "Big Sheep Creek Scenic Byway", the rule no longer saw a road. The warning went away and "No fees" for driving the road was shown as free camping again. No record had been renamed. The five roads were correct on the live site.

## What changes
In `data-quality.js`:
- The five reviewed roads are matched by BLM record id. Any new name keeps the warning and the unknown fee.
- A hyphen or dash in "Back-Country Byway" no longer lets an unreviewed road in.
- South Fork Walla Walla River ACEC (`blm-area:15155`, camping prohibited) is also matched by id.

This replaces one part of the 2.74.1 rule. A kept road that BLM renamed used to match neither name nor review and could leave the site for good. It now stays. A day-use stay limit still removes it.

No listing, id, fee or count changes with the current data.

## Limits
- A road BLM has never listed before, named "Scenic Byway" without "Back Country", is still published as an ordinary area. There is none in the current data. The owner decision covered Back Country Byways.
- The 20 removed roads stay out by their archived ids in `withdrawn.json`, whatever their new name.
