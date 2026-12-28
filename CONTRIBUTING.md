# Contributing

Run `node --check statistics-table-card.js` and `node tests/card.test.cjs` for
syntax and regression checks (Node.js is required; no packages are needed).

For browser checks, serve the repository with `python3 -m http.server 8765`:

- Open `http://localhost:8765/tests/statistics-table-card.html` for the
  automated date, selector, manual-reading, statistics-request, export, and
  latest-reading regression checks. The page reports `PASS` and the check count
  or a failure.
- Open `http://localhost:8765/tests/browser.html` for the existing hidden-column,
  formula, formatting, and label checks. Use its scenario selector to inspect
  the card and test its export menu.

Both use simulated Home Assistant data; they do not replace testing against a
running Home Assistant instance.

Open `http://localhost:8765/tests/visual.html` for a wide table with light/dark
theme and width controls. Scroll sideways and use **Check frozen column** to
verify the month column, row backgrounds, and left edge at both widths.
