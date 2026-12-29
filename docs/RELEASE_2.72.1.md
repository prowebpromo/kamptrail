# 2.72.1 • Entity facts

Based on 27354006 (2.72.0). Cache kt-v147. No data, routing, saved-ID or policy changes.

## Changes

- Owner name: Adirondack Mfg Corp is now Adirondack Manufacturing Corporation on the homepage, About, Terms, Privacy, Safety, in the English, Spanish and French catalogues, and in the JSON-LD. Chuck Price chose the full name on 2026-12-29. It matches the Boondock or Bust fact ledger. Terms and Privacy keep their versions and effective dates, because only the spelling of the same owner changed.
- how-to.html: the three VideoObject blocks named a separate Organization called KampTrail as publisher. They now use the sitewide organization, `https://kamptrail.com/#organization`. 2.72.0 made this change on the homepage and About page only.
- locale-fr.js: "lifelong camper" was translated as "campeur de longue date" (longtime camper). It is now "campeur depuis toujours". English and Spanish already agreed.
- SECURITY.md: replaced the placeholder address security@kamptrail.example with the contact published in the Terms and Privacy pages.
- README.md: removed the stale 2.17.0 version, named the creator and the owner, and corrected service coverage (50 states) and FCC coverage (48 contiguous states).

## Verification

Run npm test and the release build. After publication check release.json and the how-to.html JSON-LD. Live results belong here after deployment.

Live on 2026-12-29: release.json showed 33004be0, version 2.72.1, cache kt-v147. The About, Terms, Privacy and Safety pages name Adirondack Manufacturing Corporation.
