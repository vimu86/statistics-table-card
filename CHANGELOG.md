# Changelog

## Unreleased (fork)

- Added table-wide monthly change, month-start reading, and daily change views,
  with a configurable `display_mode`. Daily values count the current calendar
  day and use matching day weights in the footer.
- Replaced year navigation with a dropdown, optional `start_year`, automatic
  earliest-year discovery, and an **All** view with year-labelled months.
- Added time-zone-aware month-start readings, earlier-reading timestamps, and a
  latest-reading footer using live current states or historical statistics.
- Added per-entity `manual_readings` and endpoint-based recalculation of
  affected monthly changes. See the README for missing-data and reset limitations.
- Reduced unnecessary statistics requests for manually covered boundaries and
  changes; queries remain necessary where recorded data is needed.
- Made the table fill available card width while preserving horizontal scrolling
  for wide tables, and extended localized labels and exports for the new views.
- Added browser regression checks for manual readings, comparisons, dates,
  selector modes, selective requests, latest values, exports, and errors.

## v0.4.0 - 2026-12-06

- Missing sensor inputs count as zero in formulas by default. Set `missing: strict`
  on the card or a derived column to keep the previous behavior. Entirely empty
  months stay blank. Fixes #2 and #3 through #5.
- Fixed the frozen month column showing scrolled content through it, and softened
  row stripes and highlights in light and dark mode. (#6)
- Simplified entity setup, locale lookups, and export formatting. (#7)
